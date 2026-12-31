import { chromium } from "playwright-core";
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
    viewport: { width: 1366, height: 940 },
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const box = page.getByLabel("Your question", { exact: true });
  const calls = [],
    errors = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) calls.push(r);
  });
  page.on("pageerror", (e) => errors.push(e.message));
  const snap = async (name) => {
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    if (process.env.NBBH_TUTOR_PREVIEW === "1" && existsSync(".local"))
      await page.screenshot({
        path: ".local/guide-" + name + ".png",
        fullPage: true,
      });
  };
  const ask = async (q) => {
    await box.fill(q);
    await button("Ask").click();
  };
  const maths = page.getByRole("region", { name: "Guided maths" });
  const step = async (value) => {
    await maths.getByRole("textbox").fill(value);
    await button("Check step").click();
  };
  await page.goto(origin + "/teacher?class=7&lang=en", {
    waitUntil: "networkidle",
    timeout: 90000,
  });
  await button("Guide me").click();
  await ask("1/2 + 1/4");
  await maths.waitFor();
  assert.equal(await page.getByText(/= 3\/4/).count(), 0);
  await step("6");
  await maths.getByText(/Adding denominators/).waitFor();
  await snap("fractions");
  await step("4");
  await step("2");
  await step("०.७५");
  await maths.getByText("Problem solved").waitFor();
  await maths.getByText(/Solved without help · 0/).waitFor();
  await button("Practise again").click();
  await maths.getByText("3/4 + 1/4", { exact: true }).waitFor();
  await step("1");
  await button("Next challenge").click();
  await button("Get a clue").click();
  await button("Show this step").click();
  await step("2");
  await step("3/10");
  await maths.getByText("Practice complete").waitFor();
  await maths.getByText(/Solved without help · 1/).waitFor();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].postDataJSON().mode, "coach");
  await button("New question").click();
  assert.equal(await maths.count(), 0);
  await page.setViewportSize({ width: 320, height: 760 });
  await ask("What is gravity?");
  await button("Friction").click();
  await page.getByText(/Try once more/).waitFor();
  await button("Gravity").click();
  await button("Apply this idea").click();
  await button("Downwards").click();
  await page.getByText(/That’s right/).waitFor();
  await snap("apply");
  assert.equal(calls[1].postDataJSON().previous, undefined);
  await button("New question").click();
  await page.getByLabel("Language / भाषा").selectOption("hi");
  await button("साथ सीखें").click();
  await page.getByLabel("तुम्हारा सवाल", { exact: true }).fill("३x + ५ = २०");
  await button("पूछो").click();
  const hi = page.getByRole("region", { name: "गणित का मार्गदर्शन" });
  await hi.getByRole("textbox").fill("१५");
  await button("कदम जाँचो").click();
  await snap("hindi");
  await hi.getByRole("textbox").fill("x=५");
  await button("कदम जाँचो").click();
  await hi.getByText("सवाल हल हुआ").waitFor();
  await button("नया सवाल").click();
  assert.equal(await hi.count(), 0);
  assert.equal(calls.length, 3);
  assert.ok(
    calls.every(
      (r) => r.url() === origin + "/api/teacher" && !r.headers().cookie,
    ),
  );
  assert.equal(
    await page.evaluate(() =>
      JSON.stringify([localStorage, sessionStorage]).includes("०.७५"),
    ),
    false,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Study Room guided practice passed on desktop and mobile in English and Hindi.",
  );
} finally {
  await browser.close();
}
