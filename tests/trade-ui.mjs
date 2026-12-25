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
    .getByText(/Outstanding.*Custody.*Remitted/)
    .innerText();
  for (const v of ["1,75,000", "50,000", "1,50,000"])
    assert.ok(text.includes(v));
  console.log("PASS browser trade balances for V09");
} finally {
  await browser.close();
}
