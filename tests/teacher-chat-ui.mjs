// Real, loopback-only browser checks. No intercepted API calls or supplied answers.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { curious, level } from "../apps/customer/study/types.ts";
const port = Number(process.env.NBBH_TEST_WEB_PORT ?? 4167);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
const origin = "http://127.0.0.1:" + port;
// Questions outside the starter suggestions demonstrate free-form generation.
const typed = {
  "1:en:typed": ["How many legs does an ant have?", "How many pairs is that?"],
  "7:hi:typed": ["नेपाल की राजधानी क्या है?", "उस देश की मुद्रा का नाम क्या है?"],
  "12:en:typed": [
    "How do scalar and vector quantities differ?",
    "Which one is velocity, and why?",
  ],
  "12:hi:typed": [
    "अदिश और सदिश राशियों में क्या अंतर है?",
    "वेग इनमें से कौन सी राशि है और क्यों?",
  ],
};
const checkedFollowUps = [
  [
    "What if it sank in a lake in winter?",
    "अगर बर्फ डूब जाती तो सर्दियों में झील पर क्या असर पड़ता?",
  ],
  [
    "How do they know how far away an insect is?",
    "उन्हें कैसे पता चलता है कि कीड़ा कितनी दूर है?",
  ],
  [
    "Would it move faster in a lower circular orbit?",
    "अगर कक्षा की त्रिज्या कम हो जाए तो चाल कैसे बदलेगी?",
  ],
];
// Check content as well as delivery. Keep these expectations out of the app and
// model prompt. A correct-looking page alone is not evidence of a correct answer.
const facts = {
  "1:en:typed": [/\b(?:six|6)\b/i, /\b(?:three|3)\b/i],
  "7:hi:typed": [
    /काठमा[ंणन]?[डद]ू|काठमांडू|काठमाण्डौ|काठमाड[ौू]|काठमांडौ|काठमाडौँ|kathmandu/i,
    /रुप|रूप|rupee/i,
  ],
  "12:en:typed": [/direction/i, /(?=.*\bvector\b)(?=.*direction)/is],
  "12:hi:typed": [/दिशा/, /सदिश/],
  "5:en": [/dens|light(er)? than water/i, /freez|insulat|aquatic/i],
  "8:hi": [/ध्वनि|गूँज|गूंज|आवाज|आवाज़|इकोलोकेशन/, /समय|देर|तेज़ी|जल्दी|वक़्त|वेग|देरी/],
};
const failures = [];
const list = process.argv.slice(2);
const cases = list.length ? list : ["5:en", "8:hi"];
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: process.platform === "linux" ? ["--no-sandbox"] : [],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 980 },
  });
  page.setDefaultTimeout(265000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const snap = async (name) => {
    if (process.env.NBBH_TUTOR_PREVIEW === "1" && existsSync(".local"))
      await page.screenshot({
        path: ".local/tutor-" + name + ".png",
        fullPage: true,
      });
  };
  const box = page.getByRole("textbox");
  for (const id of cases) {
    const [n, lang] = id.split(":");
    try {
      const grade = Number(n),
        hi = lang === "hi";
      assert.ok(Number.isInteger(grade) && grade >= 1 && grade <= 12);
      assert.ok(hi || lang === "en");
      await page.setViewportSize(
        grade === 1
          ? { width: 390, height: 850 }
          : { width: 1280, height: 980 },
      );
      await page.goto(origin + "/teacher?class=" + grade + "&lang=" + lang, {
        timeout: 110000,
      });
      await page.waitForLoadState("networkidle");
      assert.equal(await page.locator("select").first().inputValue(), lang);
      assert.equal(await page.locator("select").last().inputValue(), n);
      await page
        .getByText(/Qwen3\.5|Gemma 4 E2B/)
        .first()
        .waitFor();
      assert.equal(
        await page.locator("select").last().locator("option").count(),
        12,
      );
      const pair = typed[id];
      const checked = !pair && level(grade) > 0;
      const start = pair?.[0] ?? curious[level(grade)][hi ? 1 : 0];
      const suffix = grade + "-" + lang + (pair ? "-typed" : "");
      await snap(suffix + "-home");
      async function observe(trigger) {
        const response = page.waitForResponse(
          (r) => r.url() === origin + "/api/teacher",
        );
        const begin = Date.now();
        await trigger();
        const r = await response;
        const req = r.request();
        assert.equal(r.status(), 200);
        assert.equal((await req.allHeaders()).cookie, undefined);
        const body = req.postDataJSON();
        const data = await r.json();
        console.log(
          grade,
          lang,
          body.question,
          "=>",
          data.source,
          Math.round((Date.now() - begin) / 1000) + "s",
          data.lesson?.explanation,
        );
        if (checked) {
          assert.equal(data.source, "reference");
          assert.equal(data.verification.status, "supported");
          assert.equal(data.proof, undefined);
        } else if (data.source === "live") {
          assert.equal(id, "7:hi:typed");
          assert.equal(body.question, start);
          assert.equal(
            data.citation.url,
            "https://api.worldbank.org/v2/country/NPL?format=json",
          );
          assert.equal(data.proof, undefined);
        } else {
          assert.equal(data.source, "generated");
          assert.equal(data.mode, "explain");
          assert.match(data.proof, /^[a-f0-9]{64}$/);
        }
        assert.equal(body.grade, grade);
        assert.equal(body.lang, lang);
        const text = data.lesson.explanation;
        if (hi)
          assert.doesNotMatch(
            text,
            /(?:की\s+(?:सबसे\s+)?ब(?:ड़|ड़)[ाी]|ब(?:ड़|ड़)ी)(?:\s+और\s+(?:सबसे\s+)?(?:महत्वपूर्ण|महत्त्वपूर्ण))?\s+(?:शहर|नगर)\s+है/u,
          );
        assert.match(text, hi ? /[\u0900-\u097f]{2}/ : /[a-z]{2}/i);
        await page
          .getByRole("heading", { name: body.question, exact: true })
          .waitFor();
        if (checked) {
          for (const claim of data.verification.claims)
            await page
              .getByRole("article")
              .getByText(claim.text, { exact: false })
              .first()
              .waitFor();
        } else {
          await page.getByText(text, { exact: true }).last().waitFor();
          if (
            data.source === "live" ||
            data.verification.status === "passage"
          ) {
            const citation = data.citation ?? data.verification.source;
            const article = page.getByRole("article");
            assert.equal(
              await article.getByRole("link").getAttribute("href"),
              citation.url,
            );
            assert.equal(
              await article.locator("time").getAttribute("datetime"),
              citation.retrievedAt,
            );
            if (data.source === "generated") {
              assert.equal(new URL(citation.url).hostname, "openstax.org");
              assert.equal(
                await article.locator("blockquote").innerText(),
                data.verification.excerpt,
              );
            }
          } else if (data.verification.status === "unverified") {
            const card = page.getByRole("article");
            assert.equal(await card.getByRole("link").count(), 0);
            assert.match(
              await card.innerText(),
              hi
                ? /पुष्टि हमारे स्रोतों से नहीं हुई/
                : /couldn’t confirm this AI answer/,
            );
          }
        }
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        );
        return { body, data, text };
      }
      if (pair) await box.fill(start);
      const a = await observe(() =>
        pair
          ? box.press("Enter")
          : page.getByRole("button", { name: start, exact: true }).click(),
      );
      assert.equal(a.body.previous, undefined);
      await snap(suffix + "-answer");
      assert.equal(await page.getByRole("checkbox").isChecked(), true);
      const more = page.getByRole("article").getByRole("button").first();
      const follow =
        pair?.[1] ??
        (checked
          ? checkedFollowUps[level(grade) - 1][hi ? 1 : 0]
          : (await more.innerText()).trim());
      await box.fill(follow);
      const b = await observe(() => box.press("Enter"));
      assert.equal(b.body.previous, a.data.about ?? start);
      if (checked || a.data.source === "live")
        assert.equal(b.body.context, undefined);
      else {
        assert.equal(b.body.context.text, a.text);
        assert.equal(b.body.context.proof, a.data.proof);
        await page.getByText(a.text, { exact: true }).first().waitFor();
      }
      assert.notEqual(a.text, b.text);
      await snap(suffix + "-follow");
      if (pair) {
        for (const turn of [a, b]) {
          if (turn.data.source === "generated")
            assert.ok(
              ["unverified", "passage"].includes(turn.data.verification.status),
            );
        }
      }
      if (facts[id]) {
        assert.match(a.text, facts[id][0], id + " first answer");
        assert.match(b.text, facts[id][1], id + " follow-up");
      }
      if (id === "7:hi:typed")
        assert.doesNotMatch(a.text + b.text, /स्त्रीलिंग|पुल्लिंग|संज्ञा/);
      if (id === "5:en")
        assert.doesNotMatch(b.text, /overflow|entire lake bottom/i);
      if (id === "8:hi")
        assert.doesNotMatch(
          a.text + b.text,
          /phototropin|प्रकाश संश्लेषण|(?:जितनी|उतनी) कम समय में/iu,
        );
      await page
        .getByRole("button", {
          name: hi ? "नया सवाल" : "New question",
          exact: true,
        })
        .click();
      await box.waitFor();
      assert.equal(await box.inputValue(), "");
      assert.equal(await page.getByRole("article").count(), 0);
      assert.deepEqual(errors, []);
      console.log("PASS follow-up, context, layout and clear", id);
    } catch (error) {
      failures.push(id);
      console.error("FAIL", id, error.message.slice(0, 300));
    }
  }
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
