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
const storedKey = (page) =>
  page.evaluate(() => {
    const key = Object.keys(localStorage).find((s) =>
      s.startsWith("nbbh:pending:"),
    );
    return key ? JSON.parse(localStorage.getItem(key)).key : null;
  });
const slip = "QA-" + crypto.randomUUID();
async function review(page) {
  const [response] = await Promise.all([
    page.waitForResponse("**/api/v1/sales/quotes"),
    button(page, "Review sale").click(),
  ]);
  assert.equal(response.status(), 200);
  assert.equal((await response.json()).totalPaise, 10000);
  return response.request().postDataJSON();
}
async function payByCard(page, reference) {
  await page.getByLabel("Payment method").selectOption("CARD");
  await page.getByLabel("Card amount").fill("100");
  await page.getByLabel("Card reference").fill(reference);
  await page.getByLabel("I confirm payment and handover").check();
}
const submit = (p) => button(p, "Complete sale").click();
const checkoutResult = (p, act) =>
  Promise.all([p.waitForResponse(checkout), act()]).then(([r]) => r);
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
  const add = async () => {
    await page.getByLabel("Find a product").fill("BK6");
    await button(page, "Add BK6").click();
  };

  // Record an existing synthetic slip. No payment provider is involved.
  await add();
  await review(page);
  await payByCard(page, slip);
  const first = await checkoutResult(page, () => submit(page));
  assert.equal(first.status(), 200);
  await button(page, "Next sale").click();
  await add();
  const [held] = await Promise.all([
    page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/sales/held"),
    ),
    button(page, "Hold cart").click(),
  ]);
  assert.equal(held.status(), 200);
  const cartId = (await held.json()).id;
  await page
    .getByRole("button", { name: /^Resume / })
    .filter({ hasText: cartId.slice(0, 6) })
    .click();
  const original = await review(page);
  await payByCard(page, slip.toLowerCase());
  await page.route(checkout, (route) => route.abort(), { times: 1 });
  await submit(page);
  await button(page, "Recover receipt")
    .and(page.locator("button:enabled"))
    .waitFor();
  const pending = await storedKey(page);
  assert.ok(pending);
  await Promise.all([page.waitForResponse(status), page.reload()]);
  assert.equal(await storedKey(page), pending);
  const refused = await checkoutResult(page, () =>
    button(page, "Recover receipt").click(),
  );
  assert.equal(refused.status(), 409);
  assert.equal((await refused.json()).code, "CARD_SLIP_USED");
  assert.equal(refused.request().headers()["idempotency-key"], pending);
  await page
    .getByRole("alert")
    .filter({ hasText: /already recorded|already used/i })
    .first()
    .waitFor();
  assert.equal(
    await storedKey(page),
    null,
    "a rejected card slip must not trap the cashier in recovery",
  );
  assert.equal(await button(page, "Recover receipt").count(), 0);
  const restored = await review(page);
  assert.equal(restored.saleIntentId, original.saleIntentId);
  assert.equal(restored.cartRevision, original.cartRevision + 1);
  assert.deepEqual(restored.groups, original.groups);
  console.log(
    "PASS duplicate slip after interruption restores exactly the original held cart",
  );

  let writes = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/sales/checkout")) writes++;
  });
  await payByCard(page, "Invalid reference!");
  await submit(page);
  await page
    .getByRole("alert")
    .filter({ hasText: /card reference.*letters/i })
    .waitFor();
  assert.equal(await storedKey(page), null);
  assert.equal(writes, 0);
  await page.getByLabel("Payment method").selectOption("CASH");
  const confirmed = page.getByLabel("I confirm cash and handover");
  assert.equal(await confirmed.isChecked(), false);
  const amount = page.getByLabel("Cash received");
  await amount.fill("10000000000.01");
  await confirmed.check();
  await submit(page);
  await page.getByRole("alert").filter({ hasText: /limit/i }).waitFor();
  assert.equal(writes, 0);
  assert.equal(await storedKey(page), null);
  await amount.fill("400");
  assert.equal(await confirmed.isChecked(), false);
  await confirmed.check();
  const paid = await checkoutResult(page, () => submit(page));
  assert.equal(paid.status(), 200);
  assert.equal(writes, 1);
  assert.notEqual(paid.request().headers()["idempotency-key"], pending);
  assert.equal(
    paid.request().postDataJSON().saleIntentId,
    original.saleIntentId,
  );
  await page.getByText("Change ₹300.00", { exact: true }).waitFor();
  assert.equal(await storedKey(page), null);
  console.log(
    "PASS invalid tenders never submit and fresh confirmation records one sale with ₹300 change",
  );
} finally {
  await browser.close();
}
