import { chromium } from "playwright-core";
import fs from "node:fs";
import assert from "node:assert/strict";
if (process.env.APP_ENV !== "test") throw Error("isolated test only");
const users = JSON.parse(fs.readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill("admin");
  await page.getByLabel("Password").fill(users.admin);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Trade", exact: true }).click();
  const text = await page
    .locator("div.box.stack")
    .filter({ has: page.getByRole("heading", { name: "School-A · INV774", exact: true }) })
    .getByText(/Outstanding.*Custody.*Remitted/)
    .innerText();
  assert.equal(text.replace(/\s+/g, " ").trim(),
    "Outstanding ₹1,75,000.00 · Custody ₹50,000.00 · Remitted ₹1,50,000.00 · Publisher set-off ₹0.00");
  console.log("PASS browser trade balances for V09");
} finally {
  await browser.close();
}
