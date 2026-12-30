import { chromium } from "playwright-core";
import { testStudyRecovery } from "./study-recovery-ui.mjs";
import { testRecoveryTour } from "./study-tour-ui.mjs";
import { strict as assert } from "node:assert";
import { existsSync } from "node:fs";
const port = Number(process.env.NBBH_TEST_WEB_PORT ?? 4102);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
const origin = "http://127.0.0.1:" + port;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: process.platform === "linux" ? ["--no-sandbox"] : [],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 920 },
  });
  const url = origin + "/teacher",
    errors = [],
    requests = [];
  const button = (name) => page.getByRole("button", { name, exact: true });
  const box = page.getByRole("textbox");
  const width = async () =>
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
  const snap = async (name) => {
    if (process.env.NBBH_TUTOR_PREVIEW === "1" && existsSync(".local"))
      await page.screenshot({
        path: ".local/study-" + name + ".png",
        fullPage: true,
      });
  };
  page.setDefaultTimeout(45000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (r.url().includes("/api/")) requests.push(r);
  });
  await page
    .context()
    .addCookies([{ name: "family-test", value: "unrelated", url: origin }]);
  await page.goto(origin, { timeout: 90000 });
  const entry = page.getByRole("link", { name: "Study room", exact: true });
  await entry.waitFor();
  assert.equal(await entry.getAttribute("href"), "/teacher");
  await page.setViewportSize({ width: 390, height: 844 });
  await width();
  await entry.click();
  await page.waitForURL(url);
  await page.setViewportSize({ width: 1366, height: 920 });
  await page.waitForLoadState("networkidle");
  requests.length = 0; // Only the tutor's requests are in scope below.
  assert.equal(
    await page.locator("select").last().locator("option").count(),
    12,
  );
  await width();
  await snap("welcome");
  await button("Hint first").click();
  await box.fill("What is 1/2 + 1/4?");
  await button("Ask").click();
  await page.getByText("A small hint").waitFor();
  assert.equal(await page.getByText(/= 3\/4/).count(), 0);
  await button("Show explanation").click();
  await page.getByText(/= 3\/4/).waitFor();
  await button("Try a practice question").click();
  await button("2/9").click();
  await page.getByText(/Try once more/).waitFor();
  await button("1/2").click();
  await page.getByText(/That’s right/).waitFor();
  await width();
  await snap("answer");
  await button("New question").click();
  await button("Explain").click();
  await page.getByLabel("Your class").selectOption("12");
  await page.getByLabel(/Language/).selectOption("hi");
  await page.setViewportSize({ width: 390, height: 844 });
  await width();
  await snap("hindi");
  await page.getByRole("button", { name: /अवकलज/ }).click();
  await page.getByText(/f′/).waitFor();
  await width();
  await snap("hindi-answer");
  await button("आसान भाषा में समझाओ").click();
  await page.getByText(/f′/).waitFor({ state: "detached" });
  await button("विस्तार से समझाओ").click();
  await page.getByText(/f′/).waitFor();
  await page.getByRole("button", { name: "नया सवाल" }).click();
  await page.getByLabel(/Language/).selectOption("en");
  await page.setViewportSize({ width: 320, height: 720 });
  await width();
  await snap("small");
  const before = requests.length;
  await box.fill("My name is Riya");
  await button("Ask").click();
  await page
    .getByRole("alert")
    .filter({ hasText: "Take out names, contact details" })
    .waitFor();
  assert.equal(await box.inputValue(), "");
  assert.equal(requests.length, before);
  await button("Quiz me").click();
  await box.fill("12x + 5 = 65");
  await button("Ask").click();
  await button("4").click();
  await page.getByText(/That’s right/).waitFor();
  await width();
  assert.ok(requests.length >= 3);
  for (const req of requests) {
    assert.equal(req.url(), origin + "/api/teacher");
    assert.equal(req.method(), "POST");
    assert.equal((await req.allHeaders()).cookie, undefined);
  }
  const data = { question: "8+7", lang: "en", grade: 1 };
  const call = (body, from = origin) =>
    page.request.post(origin + "/api/teacher", {
      headers: { origin: from },
      data: body,
    });
  assert.equal((await call(data, "https://example.org")).status(), 403);
  assert.equal((await call({ ...data, orderId: "unrelated" })).status(), 400);
  assert.equal((await call({ ...data, grade: 13 })).status(), 400);
  const valid = await call(data);
  assert.equal(valid.status(), 200);
  assert.match(valid.headers()["cache-control"], /no-store/);
  assert.equal((await valid.json()).source, "math");
  await page.reload({ timeout: 90000 });
  await box.waitFor();
  assert.equal(await box.inputValue(), "");
  assert.equal(await page.getByText("12x + 5 = 65").count(), 0);
  assert.equal(await page.getByRole("article").count(), 0);
  // Run these regressions against both practice and model-enabled builds.
  const card = page.getByRole("article");
  async function askScience(text, lang, previous, reference = "pot") {
    await box.fill(text);
    const result = page.waitForResponse(
      (r) => r.url() === origin + "/api/teacher",
    );
    await button(lang === "hi" ? "पूछो" : "Ask").click();
    const response = await result;
    assert.equal(response.status(), 200);
    const payload = response.request().postDataJSON();
    assert.equal(payload.previous, previous);
    assert.equal(payload.context, undefined);
    assert.equal((await response.request().allHeaders()).cookie, undefined);
    const reply = await response.json();
    assert.equal(reply.source, "reference");
    assert.equal(reply.reference, reference);
    if (reference !== "pot") {
      assert.equal(reply.verification.status, "supported");
      assert.equal(
        reply.verification.claims.map((c) => c.text).join(" "),
        reply.lesson.explanation,
      );
      assert.equal(reply.proof, undefined);
    }
    await card.getByText(text, { exact: true }).waitFor();
  }
  const source = card.getByRole("link", { name: /Surat Science Centre/ });
  await page.goto(url + "?class=7&lang=en");
  await page.getByLabel("Your class").selectOption("7");
  await button("Hint first").click();
  const en = "Why does water stay cool in an earthen pot in summer?";
  await askScience(en, "en");
  await card.getByText("A small hint").waitFor();
  assert.doesNotMatch(await card.innerText(), /evaporates|absorbs heat/i);
  await card.getByRole("button", { name: "Show explanation" }).click();
  await card.getByText(/tiny pores in the clay wall/).waitFor();
  assert.match(
    await source.getAttribute("href"),
    /^https:\/\/www\.suratmunicipal\.gov\.in\//,
  );
  await width();
  await snap("matka-en");
  await askScience("Where does the heat come from?", "en", en);
  assert.match(
    await card.innerText(),
    /heat from the pot and the water inside/,
  );
  await button("New question").click();
  await page.getByLabel(/Language/).selectOption("hi");
  const hi = "गर्मियों में मिट्टी के घड़े का पानी अपने आप ठंडा कैसे हो जाता है?";
  await askScience(hi, "hi");
  await card.getByText(/दीवार में बारीक छिद्र/).waitFor();
  await askScience(
    "इसमें छोटे-छोटे छिद्रों और वाष्पीकरण की क्या भूमिका है? पानी भाप बनते समय ऊष्मा कहाँ से लेता है?",
    "hi",
    hi,
  );
  assert.match(
    await card.innerText(),
    /बाहरी सतह.*वाष्पीकरण.*घड़े और अंदर के पानी से ऊष्मा/,
  );
  assert.doesNotMatch(await card.innerText(), /पानी के अंदर छोटे-छोटे छिद्र/);
  await width();
  await snap("matka-hi");
  await button("नया सवाल").click();
  await button("अभ्यास").click();
  await askScience(hi, "hi");
  await button("केवल धूप से").click();
  await card.getByText(/फिर कोशिश करो/).waitFor();
  await button("घड़े और अंदर के पानी से").click();
  await card.getByText(/बिल्कुल सही/).waitFor();
  await source.waitFor();
  await width();
  await snap("matka-quiz");
  console.log(
    "PASS earthen-pot science in English and Hindi, hint, follow-up, citation, quiz and retry",
  );
  await button("नया सवाल").click();
  await button("पहले संकेत").click();
  const lake =
    "सर्दियों में झील के ऊपर बर्फ की परत तैरती है। यह परत नीचे के पानी को जमने से कैसे बचाती है?";
  await askScience(lake, "hi", undefined, "usgs");
  const links = card.getByRole("link");
  await card.getByText("छोटा संकेत").waitFor();
  assert.equal(await links.count(), 0);
  await card.getByRole("button", { name: "समझाओ", exact: true }).click();
  const checkIce = async () => {
    await card.getByRole("region", { name: "तथ्यों की जाँच" }).waitFor();
    assert.match(
      await card.innerText(),
      /सीधे संपर्क[\s\S]*ऊष्मा जाने की गति धीमी/u,
    );
    assert.doesNotMatch(await card.innerText(), /संपर्क में नहीं|नहीं छूती/u);
    assert.deepEqual(
      await links.evaluateAll((nodes) => nodes.map((n) => n.href)),
      [
        "https://www.usgs.gov/water-science-school/science/water-density",
        "https://iwrri.uidaho.edu/what-happens-beneath-the-ice/",
      ],
    );
    assert.ok(
      await links.evaluateAll((nodes) =>
        nodes.every(
          (n) => n.target === "_blank" && n.rel.includes("noreferrer"),
        ),
      ),
    );
    await width();
  };
  await checkIce();
  await askScience(
    "क्या झील में तैरती बर्फ नीचे के पानी को छूती है? पिछली बात जाँचो। क्या यह परत पानी से गर्मी निकलने की गति धीमी करती है?",
    "hi",
    lake,
    "usgs",
  );
  await checkIce();
  await snap("lake-hi");
  await button("नया सवाल").click();
  await page.getByLabel(/Language/).selectOption("en");
  const floating = "How can an ice cube float with most of it underwater?";
  await askScience(floating, "en", undefined, "usgs");
  await card.getByRole("region", { name: "Fact check" }).waitFor();
  assert.match(await card.innerText(), /below the waterline.*less dense/);
  assert.equal(await links.count(), 1);
  await askScience(
    "What if it sank in a lake in winter?",
    "en",
    floating,
    "usgs",
  );
  await card.getByText(/could freeze again/).waitFor();
  await width();
  await page.getByLabel(/Language/).selectOption("hi");
  await card.getByText(/अगर बर्फ डूब जाती/).waitFor();
  await width();
  await button("नया सवाल").click();
  await button("अभ्यास").click();
  await askScience(lake, "hi", undefined, "usgs");
  assert.equal(await links.count(), 0);
  await button("पानी से ऊष्मा धीरे निकलती है").click();
  await card.getByText(/बिल्कुल सही/).waitFor();
  assert.equal(await links.count(), 2);
  await width();
  console.log(
    "PASS ice contact, heat flow, source mapping, bilingual follow-ups and quiz",
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS study room hints, exact maths, retry, quiz, Hindi Class 12, narrow screens, privacy and endpoint boundaries",
  );
  await testStudyRecovery(browser, origin);
  await testRecoveryTour(browser, origin);
} finally {
  await browser.close();
}
