import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const url = "http://127.0.0.1:4101";
const button = (p, name) => p.getByRole("button", { name, exact: true });
const checkout = "**/api/v1/sales/checkout";
const status = "**/api/v1/commands/*";
const storedKey = (page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((s) => s.startsWith("nbbh:pending:"));
  return key ? JSON.parse(localStorage.getItem(key)).key : null;
});
async function ready(page) {
  await page.getByLabel("Find a product").fill("BK6");
  await button(page, "Add BK6").click();
  // Scan in reverse stock order. The server locks and posts titles by SKU.
  await page.getByLabel("Find a product").fill("BK2");
  await button(page, "Add BK2").click();
  const [response] = await Promise.all([
    page.waitForResponse("**/api/v1/sales/quotes"),
    button(page, "Review sale").click(),
  ]);
  assert.equal(response.status(), 200);
  const quote = await response.json();
  await page.getByLabel("Cash received").fill(String(quote.totalPaise / 100 + 300));
  await page.getByLabel("I confirm cash and handover").check();
  await page.getByText(/Return ₹300.00 change/).waitFor();
}
try {
  const context = await browser.newContext();
  context.setDefaultTimeout(25000);
  const page = await context.newPage();
  await page.goto(url);
  await page.getByLabel("Staff ID").fill("staffA");
  await page.getByLabel("Password").fill(users.staffA);
  const [me] = await Promise.all([
    page.waitForResponse("**/api/v1/me"),
    button(page, "Sign in").click(),
  ]);
  if (!(await me.json()).activeShiftId) {
    await page.getByLabel("Opening cash").fill("0");
    await button(page, "Open shift").click();
  }
  await page.getByLabel("Find a product").waitFor();
  const other = await context.newPage();
  await other.goto(url);
  await ready(page);
  await ready(other);

  // One real synthetic checkout commits. The first browser loses its response.
  const submitted = [];
  let invoice;
  await page.route(checkout, async (route) => {
    const response = await route.fetch();
    assert.ok(response.ok());
    invoice = (await response.json()).invoiceNumber;
    submitted.push(route.request().headers()["idempotency-key"]);
    await route.abort();
  });
  await button(page, "Complete sale").click();
  await button(page, "Recover receipt").and(page.locator("button:enabled")).waitFor();
  const original = await storedKey(page);
  assert.ok(original);
  assert.deepEqual(submitted, [original]);

  // A second tab already had another basket priced. It must not take payment
  // while the first checkout still needs a receipt.
  let secondWrites = 0;
  await other.route(checkout, async (route) => {
    secondWrites++;
    await route.abort();
  });
  await button(other, "Complete sale").click();
  await other.getByText(/Another checkout|Verify checkout/).first().waitFor();
  assert.equal(secondWrites, 0, "another tab posted a checkout while a receipt was unresolved");
  assert.equal(await storedKey(other), original);
  // A status response may be incomplete or contain a different ticket. Neither
  // permits a replay or releasing the original payment from browser storage.
  for (const state of ["UNKNOWN", "SUCCEEDED", "REPRICED"]) {
    await page.route(status, async route => {
      const response = await route.fetch();
      const command = await response.json();
      assert.equal(command.result.commandId, original);
      if (state === "REPRICED") {
        const [first, second] = command.result.groups[0].items;
        first.pricePaise++;
        second.pricePaise--;
        first.netPaise = first.pricePaise - (first.discountPaise ?? 0);
        second.netPaise = second.pricePaise - (second.discountPaise ?? 0);
        await route.fulfill({ response, json: command });
        return;
      }
      await route.fulfill({ response, json: {
        ...command, state, result: state === "UNKNOWN" ? undefined :
          { ...command.result, changePaise: command.result.changePaise + 1 },
      } });
    }, { times: 1 });
    await Promise.all([page.waitForResponse(status), button(page, "Recover receipt").click()]);
    await button(page, "Recover receipt").and(page.locator("button:enabled")).waitFor();
    await page.getByText(state === "UNKNOWN" ? /Checkout status unclear/ : /Receipt does not match/).waitFor();
    assert.equal(await storedKey(page), original);
    assert.deepEqual(submitted, [original]);
  }
  const [result] = await Promise.all([
    page.waitForResponse(status),
    button(page, "Recover receipt").click(),
  ]);
  assert.equal(result.status(), 200);
  await page.getByText("Invoice " + invoice, { exact: true }).waitFor();
  await page.getByText("Change ₹300.00", { exact: true }).waitFor();
  assert.equal(await storedKey(page), null);
  assert.deepEqual(submitted, [original]);
  assert.equal(await button(other, "Complete sale").count(), 0);
  await button(other, "Review sale").waitFor();
  console.log("PASS shared counter preserves the first receipt, cash change and original command");
} finally {
  await browser.close();
}
