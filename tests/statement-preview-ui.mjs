import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(18000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const writes = [];
  await page.route("**/api/v1/admin/supplier-bank/**", (route) => {
    if (route.request().method() === "POST") {
      writes.push("supplier");
      return route.abort();
    }
    return route.continue();
  });
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill("admin");
  await page.getByLabel("Password").fill(users.admin);
  await button("Sign in").click();
  await button("Bank reconciliation").click();
  await page.getByText("Import statement debits", { exact: true }).click();
  const heading =
    "date_ist,reference,counterparty,direction,amount_paise,currency,invoice";
  const entry = "2024-01-01,ALPHA,P1,DEBIT,19000,INR,";
  const csv = heading + "\n" + entry;
  const statement = page.getByLabel("Statement CSV");
  const reference = page.getByLabel("Statement reference");
  const checked = page.getByLabel(/I checked this extract/);
  const submit = button("Import bank debits");
  await reference.fill("CHECK-ONE");
  await statement.fill(csv);
  await page.getByLabel("Import evidence").fill("Synthetic extract");
  await checked.check();
  await statement.fill(csv.replace("19000", "1900"));
  assert.equal(
    await checked.isChecked(),
    false,
    "Editing paise must invalidate the previous verification",
  );
  assert.ok(await submit.isDisabled());
  await page.getByText(/1 debit · ₹19\.00/).waitFor();
  await checked.check();
  assert.ok(await submit.isEnabled());
  await reference.fill("CHECK-TWO");
  assert.equal(await checked.isChecked(), false);
  await checked.check();
  await page.getByLabel("Choose a CSV file").setInputFiles({
    name: "test.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv + '\n2024-01-02,BETA,P2,DEBIT,25,INR,"ONE, TWO"'),
  });
  await page.getByText(/2 debits · ₹190\.25/).waitFor();
  assert.equal(await checked.isChecked(), false);
  await statement.fill(
    csv +
      "\n" +
      entry.toLowerCase().replace("debit", "DEBIT").replace("inr", "INR"),
  );
  await page.getByText(/Duplicate transaction reference/i).waitFor();
  assert.equal(await checked.isDisabled(), true);
  await statement.fill(csv.replace("2024-01-01", "2099-01-02"));
  await page.getByText(/Future debit date/i).waitFor();
  assert.ok(await submit.isDisabled());
  await statement.fill(csv.replace("DEBIT", "CREDIT"));
  await page.getByText(/Check debit row 2/i).waitFor();
  assert.equal(await checked.isDisabled(), true);
  assert.deepEqual(writes, []);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  console.log(
    "PASS supplier statement preflight, invalidation, paise totals, file changes and invalid rows without a write",
  );
} finally {
  await browser.close();
}
