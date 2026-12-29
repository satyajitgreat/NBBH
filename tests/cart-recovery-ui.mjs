import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import pg from "pg";
import { target } from "../database/target.mjs";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
const db = new pg.Client(target().config);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const url = "http://127.0.0.1:4101";
const page = await browser.newPage();
page.setDefaultTimeout(25000);
page.on("dialog", (d) => d.accept());
const button = (name) => page.getByRole("button", { name, exact: true });
const click = (name) => button(name).click();
async function interrupt(path, name) {
  const records = [];
  await page.route(path, async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const response = await route.fetch();
    const reply = await response.json();
    records.push({
      key: request.headers()["idempotency-key"],
      body: request.postDataJSON(),
      status: response.status(),
      id: reply.id ?? reply.quoteId,
    });
    if (records.length === 1) return route.abort();
    await route.fulfill({ response });
  });
  await Promise.all([
    page.waitForEvent("requestfailed", {
      predicate: (r) =>
        r.method() === "POST" && r.url().endsWith(path.split("*").at(-1)),
    }),
    click(name),
  ]);
  await page
    .locator('fieldset [role="alert"], .box [role="alert"]')
    .filter({ hasText: /\S/ })
    .first()
    .waitFor();
  assert.ok(records[0].key && records[0].id);
  assert.equal(records[0].status, 200);
  const retry = button("Retry cart action");
  const [repeated] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().endsWith(path.split("*").at(-1)),
    ),
    (await retry.count()) ? retry.click() : click(name),
  ]);
  assert.equal(
    repeated.status(),
    200,
    name + " must recover the committed action",
  );
  assert.deepEqual(
    records[1],
    records[0],
    name + " must use the original body and key",
  );
  await page.unroute(path);
  return records[0];
}
try {
  await db.connect();
  await page.goto(url);
  await page.getByLabel("Staff ID").fill("staffA");
  await page.getByLabel("Password").fill(users.staffA);
  const [me] = await Promise.all([
    page.waitForResponse("**/api/v1/me"),
    click("Sign in"),
  ]);
  if (!(await me.json()).activeShiftId) {
    await page.getByLabel("Opening cash").fill("0");
    await click("Open shift");
  }
  let payments = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/sales/checkout")) payments++;
  });
  await page.getByLabel("Find a product").fill("BK6");
  await click("Add BK6");
  const quote = await interrupt("**/api/v1/sales/quotes", "Review sale");
  await page.getByLabel("Cash received").waitFor();
  const held = await interrupt("**/api/v1/sales/held", "Hold cart");
  assert.equal(held.id, quote.body.saleIntentId);
  assert.equal(held.body.cartRevision, quote.body.cartRevision + 1);
  const resume = page
    .getByRole("button", { name: /^Resume / })
    .filter({ hasText: held.id.slice(0, 6) });
  await resume.click();
  assert.equal(await page.getByLabel("Quantity BK6").inputValue(), "1");
  const changed = await interrupt("**/api/v1/sales/quotes", "Review sale");
  assert.equal(changed.body.saleIntentId, held.id);
  assert.equal(changed.body.cartRevision, held.body.cartRevision + 1);
  await page.route("**/api/v1/sales/held", (route) => route.abort(), {
    times: 1,
  });
  await interrupt(
    "**/api/v1/sales/held/" + held.id + "/cancel",
    "Cancel draft",
  );
  await page
    .getByRole("alert")
    .filter({ hasText: /refresh held carts/i })
    .waitFor();
  assert.equal(await resume.count(), 0);
  await click("Refresh held carts");
  await page.getByLabel("Find a product").waitFor();
  const {
    rows: [state],
  } = await db.query(
    `select d.cancelled,d.revision,
    (select count(*)::int from quotes where intent=d.intent) quotes,
    (select count(*)::int from receipts where intent=d.intent) receipts
    from counter_drafts d where d.intent=$1`,
    [held.id],
  );
  assert.deepEqual(state, {
    cancelled: true,
    revision: 3,
    quotes: 2,
    receipts: 0,
  });
  assert.equal(payments, 0);
  console.log(
    "PASS lost quotes, hold and cancellation recover their original keys, with no payment",
  );
} finally {
  await page.unrouteAll({ behavior: "wait" });
  await browser.close();
  await db.end();
}
