import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { call } from "../packages/api-client/index.ts";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const base = "http://127.0.0.1:4100";
const users = JSON.parse(readFileSync(".local/test/users.json"));
const prefix = "Q-" + randomUUID().slice(0, 8).toUpperCase();
const { token } = await call("login", {
  base,
  body: { userId: "admin", password: users.admin },
});
const desk = (query) => call("stockDesk", { base, token, query });
const create = (tag) =>
  call("purchase", {
    base,
    token,
    body: {
      reference: prefix + tag,
      publisher: "P6",
      destination: "shop",
      expectedAt: new Date(Date.now() + 172800000).toISOString(),
      lines: [
        { skuId: "BK5", quantity: 2 },
        { skuId: "BK110", quantity: 3 },
      ],
    },
  });
const withdraw = (row) =>
  call("closePurchaseDraft", {
    base,
    token,
    id: row.id,
    version: row.version,
    body: { reason: "End synthetic search check" },
  });
const hidden = await create("-CLOSED");
await withdraw(hidden);
const visible = await create("-DRAFT");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  await assert.rejects(desk({ purchasePage: "0" }), { status: 422 });
  await assert.rejects(desk({ countScope: "invalid" }), { status: 422 });
  const matches = await desk({ purchaseQuery: prefix });
  assert.deepEqual(
    matches.purchases.map((r) => r.state),
    ["DRAFT", "WITHDRAWN"],
  );
  assert.equal(
    (
      await desk({ purchaseQuery: "BK110", purchaseScope: "open" })
    ).purchases.some((r) => r.id === visible.id),
    true,
  );
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const label = (name) => page.getByLabel(name, { exact: true });
  const press = (name) => button(name).click();
  const purchase = page.getByRole("search", { name: "Filter purchase orders" });
  const summary = (pattern) =>
    purchase.getByRole("status").filter({ hasText: pattern }).waitFor();
  const filter = label("Search purchase orders");
  const closed = page.getByText(new RegExp(prefix + "-CLOSED.*WITHDRAWN"));
  const current = page.getByText(new RegExp(prefix + "-DRAFT.*DRAFT"));
  await page.goto("http://127.0.0.1:4101");
  await label("Staff ID").fill("admin");
  await label("Password").fill(users.admin);
  await press("Sign in");
  await press("Stock control");
  await filter.fill(prefix.toLowerCase());
  await press("Find purchase orders");
  await summary(/2 shown .*Page 1/);
  await closed.waitFor();
  await current.waitFor();
  await label("Open purchase orders only").check();
  await press("Find purchase orders");
  await summary(/1 shown .*Open only/);
  assert.equal(await closed.count(), 0);
  await label("Search transfers").fill(prefix);
  await press("Find transfers");
  await page.getByText("No transfers.", { exact: true }).waitFor();
  assert.equal(await filter.inputValue(), prefix.toLowerCase());
  await current.waitFor();
  const history = "**/api/v1/inventory/desk**";
  await page.route(history, (route) => route.abort(), { times: 1 });
  await filter.fill("%");
  await press("Find purchase orders");
  await page.getByRole("alert").first().waitFor();
  await current.waitFor();
  await summary(/1 shown .*Open only/);
  await press("Find purchase orders");
  await summary(/0 shown .*%/);
  await press("Clear purchase orders");
  await current.waitFor();
  await closed.waitFor();
  assert.equal(await label("Search transfers").inputValue(), prefix);
  assert.equal(await filter.inputValue(), "");
  console.log(
    "PASS literal and open searches, rejected query, independent transfer filter and failed search retained old records",
  );

  // Simulate a one-record page with the two real rows. The SQL test separately
  // checks all 206 orders and continuation through equal timestamps.
  const visits = [];
  await page.route(history, async (route) => {
    const search = new URL(route.request().url()).searchParams;
    if (search.get("purchaseQuery") !== prefix) return route.continue();
    const number = Number(search.get("purchasePage") || 1);
    visits.push(number);
    const response = await route.fetch();
    const json = await response.json();
    json.purchases = [matches.purchases[number - 1]];
    json.pages.purchases = { page: number, hasMore: number === 1 };
    await route.fulfill({ response, json });
  });
  await filter.fill(prefix);
  await press("Find purchase orders");
  await summary(/1 shown .*Page 1/);
  assert.ok(await button("Previous purchase orders").isDisabled());
  await press("Next purchase orders");
  await summary(/1 shown .*Page 2/);
  await closed.waitFor();
  assert.equal(await current.count(), 0);
  assert.equal(await button("Next purchase orders").isDisabled(), true);
  await press("Previous purchase orders");
  await summary(/1 shown .*Page 1/);
  await current.waitFor();
  assert.deepEqual(visits, [1, 2, 1]);
  assert.equal(await label("Search transfers").inputValue(), prefix);
  console.log(
    "PASS stock phone pagination sends page two and returns to the first page with separate filters",
  );
} finally {
  await browser.close();
  await withdraw(visible);
  await call("logout", { base, token, body: {} });
}
