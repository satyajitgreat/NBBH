// Run against a disposable local customer build with the actual E5 worker.
// No mocks, fixtures or external APIs. Each pair exercises the same app API as /teacher.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { teach } from "../apps/customer/study/teacher.ts";
import { aiExamples, level, localModel } from "../apps/customer/study/types.ts";
import { existsSync } from "node:fs";

const turns = [
  [
    ["Why does it follow me?", /moves with you/],
    ["ये मेरे साथ क्यों चलती है?", /साथ चलती/],
  ],
  [
    ["Why is it louder in an empty room?", /hard, bare/],
    ["खाली कमरे में यह ज़्यादा क्यों सुनाई देती है?", /फ़र्श/],
  ],
  [
    ["Why do the colours separate?", /dispersion/],
    ["इसमें अलग-अलग रंग क्यों दिखते हैं?", /वर्ण विक्षेपण/],
  ],
  [
    ["What if I double the resistance?", /I\/2/],
    ["अगर प्रतिरोध दोगुना हो जाए तो क्या होगा?", /I\/2/],
  ],
];
const status = async () => {
  const r = await fetch("http://127.0.0.1:4164/health", {
    headers: { "X-NBBH-Tutor": "1" },
  });
  assert.equal(r.status, 200);
  const health = await r.json();
  assert.equal(health.model, localModel);
  return health.inferences;
};
const before = await status();
if (process.argv.includes("--matrix")) {
  for (let grade = 1; grade <= 12; grade++) {
    for (const [i, lang] of ["en", "hi"].entries()) {
      const band = level(grade);
      const first = aiExamples[band][i];
      const start = await teach({ question: first, lang, grade }, localModel);
      assert.equal(
        start.source,
        "retrieval",
        first + " " + JSON.stringify(start),
      );
      assert.equal(start.topic, ["shadow", "echo", "rainbow", "ohm"][band]);
      const [question, expected] = turns[band][i];
      const next = await teach(
        { question, lang, grade, previous: first, topic: start.topic },
        localModel,
      );
      assert.equal(
        next.source,
        "retrieval",
        question + " " + JSON.stringify(next),
      );
      assert.match(next.lesson.explanation, expected);
      assert.notEqual(next.lesson.explanation, start.lesson.explanation);
    }
    console.log("PASS Class", grade, "English + हिन्दी");
  }
  for (const question of [
    "What is the capital of Nepal?",
    "ब्लैक होल कैसे बनता है?",
    "Why is ice cold?",
    "How do birds fly?",
  ]) {
    assert.equal(
      (await teach({ question, grade: 5, lang: "en" }, localModel)).source,
      "unknown",
      question,
    );
  }
  for (const [lang, question, expected] of [
    ["en", "What about doubling voltage?", /2I/],
    ["hi", "वोल्टेज दोगुना किया तो?", /2I/],
  ]) {
    const answer = await teach(
      {
        lang,
        question,
        grade: 12,
        previous: aiExamples[3][lang === "en" ? 0 : 1],
        topic: "ohm",
      },
      localModel,
    );
    assert.match(answer.lesson?.explanation, expected);
  }
  assert.ok((await status()) - before >= 54);
  console.log(
    "PASS 24 bilingual conversations, 4 unsupported questions, 2 voltage contrasts",
  );
} else {
  const port = Number(process.env.NBBH_TEST_WEB_PORT ?? 4165);
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  const url = "http://127.0.0.1:" + port + "/teacher";
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: process.platform === "linux" ? ["--no-sandbox"] : [],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 940 },
    });
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.setDefaultTimeout(60000);
    await page.goto(url, { timeout: 90000 });
    await page.waitForLoadState("networkidle");
    const box = page.getByRole("textbox");
    const ask = async (question) => {
      const wait = page.waitForResponse((r) =>
        r.url().endsWith("/api/teacher"),
      );
      await box.fill(question);
      await box.press("Enter");
      const response = await wait;
      assert.equal(response.status(), 200);
      assert.equal((await response.request().allHeaders()).cookie, undefined);
      const data = await response.json();
      assert.equal(
        data.source,
        "retrieval",
        question + " " + JSON.stringify(data),
      );
      await page
        .getByRole("heading", { name: question, exact: true })
        .waitFor();
      await page.getByText(data.lesson.explanation, { exact: true }).waitFor();
      return { data, body: response.request().postDataJSON() };
    };
    for (const [grade, i] of [
      [1, 0],
      [5, 0],
      [8, 1],
      [12, 1],
    ]) {
      const lang = i ? "hi" : "en";
      const band = level(grade);
      await page.setViewportSize(
        grade === 1
          ? { width: 390, height: 844 }
          : { width: 1280, height: 940 },
      );
      await page.locator("select").first().selectOption(lang);
      await page.locator("select").last().selectOption(String(grade));
      const first = aiExamples[band][i];
      const start = await ask(first);
      assert.equal(start.body.previous, undefined);
      const [follow, re] = turns[band][i];
      const second = await ask(follow);
      assert.equal(second.body.previous, first);
      assert.equal(second.body.topic, start.data.topic);
      assert.match(second.data.lesson.explanation, re);
      await page.getByText(first, { exact: true }).first().waitFor();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      console.log(
        "PASS browser Class",
        grade,
        first,
        follow,
        second.data.lesson.explanation,
      );
      if (process.env.NBBH_TUTOR_PREVIEW === "1" && existsSync(".local")) {
        await page.screenshot({
          path: ".local/study-live-" + grade + ".png",
          fullPage: true,
        });
      }
      if (grade === 5) {
        await page.getByRole("checkbox").uncheck();
        const independent = await ask("How does a rainbow form?");
        assert.equal(independent.body.previous, undefined);
        assert.equal(independent.body.topic, undefined);
      }
      await page
        .getByRole("button", {
          name: i ? "नया सवाल" : "New question",
          exact: true,
        })
        .click();
      assert.equal(await page.getByRole("article").count(), 0);
      assert.equal(await box.inputValue(), "");
    }
    assert.deepEqual(errors, []);
    assert.ok((await status()) - before >= 9);
  } finally {
    await browser.close();
  }
}
