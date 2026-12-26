// Runs immediately after family-report.mjs against the same disposable school.
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const download = async (name) => {
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      click(name),
    ]);
    return readFileSync(await file.path());
  };
  const fits = async () =>
    assert(
      await page
        .locator(".familyJourney")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill("admin");
  await page.getByLabel("Password").fill(users.admin);
  await click("Sign in");
  await button("Family bookshop").waitFor();
  const writes = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
  });
  await click("Family pickup replay");
  await page.getByText(/Required set ₹800/).waitFor();
  await click("Next");
  await page.locator(".familyScene h3").getByText("Quote").waitFor();
  await click("Play");
  await click("Pause");
  await page.getByLabel("Replay stage").selectOption("7");
  await page.getByText(/Received ₹1,500.00 · Change ₹300.00/).waitFor();
  await click("Final report");
  await page.getByText("Training reconciliation", { exact: true }).waitFor();
  await fits();
  assert.equal(await button("Download receipt PDF").count(), 0);
  assert.equal(JSON.parse(await download("Download report")).mode, "Training");
  await click("Family bookshop");
  await page.getByLabel("School for bookshop").selectOption("A");
  await click("Orders & reconciliation");
  await page.getByLabel("Class filter").fill("6");
  await page
    .getByRole("combobox", { name: "Order status" })
    .selectOption("collected");
  await click("Find orders");
  await click("View order");
  await page.getByText("Order reconciliation", { exact: true }).waitFor();
  await fits();
  const summary = JSON.parse(await download("Download report"));
  assert.equal(summary.mode, "ERP");
  assert.equal(summary.result, "Reconciled");
  assert.equal(summary.receipt.change, 30000);
  assert.equal(summary.history.filter((s) => s.op === "handover").length, 2);
  assert.equal(
    (await download("Download receipt PDF")).subarray(0, 5).toString(),
    "%PDF-",
  );
  await click("Replay from start");
  await click("Pause");
  await click("Final report");
  await click("Back to orders");
  await button("View order").waitFor();
  assert.deepEqual(writes, []);
  console.log(
    "PASS mobile family replay, live register, downloads and read-only navigation",
  );
} finally {
  await browser.close();
}
