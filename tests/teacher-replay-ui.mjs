import { chromium } from "playwright-core";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

const data = JSON.parse(
  readFileSync(
    new URL("../apps/customer/study/replay.json", import.meta.url),
    "utf8",
  ),
);
const port = Number(process.env.NBBH_TEST_WEB_PORT ?? 4102);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
const origin = "http://127.0.0.1:" + port;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: process.platform === "linux" ? ["--no-sandbox"] : [],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 940 },
  });
  const errors = [],
    api = [];
  page.setDefaultTimeout(45000);
  page.on("pageerror", (e) => errors.push(e.message));
  const button = (name) => page.getByRole("button", { name, exact: true });
  const link = (name) => page.getByRole("link", { name, exact: true });
  const heading = (q) => page.getByRole("heading", { name: q, exact: true });
  const width = async () =>
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
  const snap = async (key) => {
    if (process.env.NBBH_TUTOR_PREVIEW === "1")
      await page.screenshot({
        path: ".local/replay-" + key + ".png",
        fullPage: true,
      });
  };
  await page.goto(origin + "/", { timeout: 90000 });
  assert.equal(
    await link("Study Room replay · Classes 1–12").getAttribute("href"),
    "/teacher/replay",
  );
  await link("Study room").click();
  await page.waitForLoadState("networkidle");
  await page.setViewportSize({ width: 320, height: 765 });
  await width();
  await snap("entry");
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/")) api.push(r.url());
  });
  await link("Replay 16 answers").click();
  await page.waitForLoadState("networkidle");
  await heading("Study Room replay").waitFor();
  assert.equal(new URL(page.url()).pathname, "/teacher/replay");
  await width();
  assert.ok(await button("Previous").isDisabled());
  await page.setViewportSize({ width: 1366, height: 940 });
  await snap("start");
  const article = page.getByRole("article");
  let i = 0;
  for (const { grade, lang, turns } of data) {
    for (const [turn, item] of turns.entries()) {
      if (i > 0) await button("Next").click();
      i++;
      await heading(item.question).waitFor();
      await page.getByText("Answer " + i + " / 16", { exact: true }).waitFor();
      assert.equal(await article.getAttribute("lang"), lang);
      assert.equal(
        await article.locator("p").last().textContent(),
        item.answer,
      );
      if (turn) {
        assert.equal(
          await article.locator("strong").textContent(),
          turns[0].question,
        );
        assert.equal(
          await article.locator("p").first().textContent(),
          turns[0].answer,
        );
      } else assert.equal(await article.locator("p").count(), 1);
      assert.deepEqual(
        await article.locator("mark").allTextContents(),
        turns
          .slice(0, turn + 1)
          .flatMap((t) => (t.highlight ? [t.highlight] : [])),
      );
      const ask = link(
        lang === "hi"
          ? "कक्षा " + grade + " में नया सवाल पूछो →"
          : "Ask a new Class " + grade + " question →",
      );
      assert.equal(
        await ask.getAttribute("href"),
        "/teacher?class=" + grade + "&lang=" + lang,
      );
      if (grade === 7 && turn === 1) await snap("geography");
      if (grade === 8) {
        await page.setViewportSize({ width: 320, height: 830 });
        if (turn === 1) await snap("mobile");
      }
      await width();
    }
  }
  assert.equal(i, 16);
  assert.ok(await button("Next").isDisabled());
  await page.clock.install();
  await button("Play again").click();
  await heading(data[0].turns[0].question).waitFor();
  await button("Pause").waitFor();
  await page.clock.fastForward(12000);
  await heading(data[0].turns[1].question).waitFor();
  await button("Pause").click();
  await page.clock.fastForward(60000);
  await heading(data[0].turns[1].question).waitFor();
  await button("Previous").click();
  await heading(data[0].turns[0].question).waitFor();
  await button("Class 8 · हिन्दी").click();
  await heading(data[7].turns[0].question).waitFor();
  await button("Next").click();
  await heading(data[7].turns[1].question).waitFor();
  await page.getByLabel(/Menu language/).selectOption("hi");
  await heading("पढ़ाई कक्ष की झलक").waitFor();
  await page.reload();
  await heading(data[7].turns[1].question).waitFor();
  await button("पिछला").waitFor();
  await width();
  await snap("hindi");
  await link("कक्षा 8 में नया सवाल पूछो →").click();
  await page.getByLabel("तुम्हारी कक्षा").waitFor();
  assert.equal(await page.getByLabel("तुम्हारी कक्षा").inputValue(), "8");
  assert.equal(await page.getByRole("textbox").inputValue(), "");
  assert.equal(await page.getByRole("article").count(), 0);
  await link("16 जवाब फिर से देखो").waitFor();
  await width();
  assert.deepEqual(api, []);
  assert.deepEqual(errors, []);
  console.log(
    "PASS family Study Room replay: 12 classes, 16 original answers, 4 follow-ups, Hindi highlights, playback, bookmark, fresh question and no API requests",
  );
} finally {
  await browser.close();
}
