// Opt-in smoke test. No interception, fixtures or questions from children.
// The local server must be able to reach the trusted publishers.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const port = Number(process.env.NBBH_TEST_WEB_PORT ?? 4167);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
const origin = "http://127.0.0.1:" + port;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: process.platform === "linux" ? ["--no-sandbox"] : [],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const card = page.getByRole("article");
  const field = page.getByRole("textbox");
  for (const [lang, width, questions] of [
    [
      "en",
      1220,
      [
        ["What is the capital of Peru?", /Lima/, "api.worldbank.org"],
        [
          "What is its population?",
          /\d{4}.*population of [\d,]+/,
          "api.worldbank.org",
        ],
        ["What about Nepal?", /Nepal.*population/, "api.worldbank.org"],
      ],
    ],
    [
      "hi",
      360,
      [
        ["सोने का रासायनिक प्रतीक क्या है?", /Au/, "pubchem.ncbi.nlm.nih.gov"],
        ["उसका परमाणु क्रमांक क्या है?", /क्रमांक 79/, "pubchem.ncbi.nlm.nih.gov"],
        ["और चाँदी का?", /क्रमांक 47/, "pubchem.ncbi.nlm.nih.gov"],
        ["उसमें कितने प्रोटॉन होते हैं?", /47 प्रोटॉन/, "pubchem.ncbi.nlm.nih.gov"],
        [
          "ताँबे का रासायनिक प्रतीक क्या है?",
          /प्रतीक Cu/,
          "pubchem.ncbi.nlm.nih.gov",
        ],
        ["इसका परमाणु क्रमांक कितना है?", /क्रमांक 29/, "pubchem.ncbi.nlm.nih.gov"],
      ],
    ],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(origin + "/teacher?class=8&lang=" + lang, {
      waitUntil: "networkidle",
      timeout: 60000,
    });
    let prior;
    for (const [question, expected, host] of questions) {
      const response = page.waitForResponse(
        (r) => r.url() === origin + "/api/teacher",
      );
      await field.fill(question);
      await field.press("Enter");
      const r = await response;
      assert.equal(r.status(), 200);
      assert.equal((await r.request().allHeaders()).cookie, undefined);
      assert.equal(r.request().postDataJSON().previous, prior);
      const data = await r.json();
      assert.equal(data.source, "live", question + " → " + data.source);
      prior = data.about;
      assert.match(data.lesson.explanation, expected);
      await card
        .getByRole("heading", { name: question, exact: true })
        .waitFor();
      assert.match(await card.innerText(), expected);
      const link = card.getByRole("link");
      const href = await link.getAttribute("href");
      assert.equal(href, data.citation.url);
      if (host === "pubchem.ncbi.nlm.nih.gov" && data.citation.alternate) {
        assert.ok(
          [
            "https://ciaaw.org/atomic-weights.htm",
            "https://physics.nist.gov/PhysRefData/XrayMassCoef/tab1.html",
          ].includes(href),
        );
        assert.match(
          await card.innerText(),
          lang === "hi" ? /PubChem उपलब्ध नहीं था/ : /PubChem was unavailable/,
        );
        assert.match(
          await link.innerText(),
          href.includes("ciaaw") ? /CIAAW/ : /NIST/,
        );
      } else assert.equal(new URL(href).hostname, host);
      assert.equal(new URL(href).protocol, "https:");
      assert.match(await link.getAttribute("rel"), /noreferrer/);
      assert.equal(
        await card.locator("time").getAttribute("datetime"),
        data.citation.retrievedAt,
      );
      assert.ok(
        Math.abs(Date.now() - Date.parse(data.citation.retrievedAt)) < 310000,
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      console.log("PASS", question, data.lesson.explanation, href);
    }
    await page
      .getByRole("button", {
        name: lang === "en" ? "New question" : "नया सवाल",
        exact: true,
      })
      .click();
    assert.equal(await card.count(), 0);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
