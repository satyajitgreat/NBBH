import { mockApiReply } from "./mock-api-reply.mjs";
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
function order(reference, channel, stockFrom, state, free, available) {
  const direct = channel === "ROUTED" && !stockFrom;
  return {
    id: randomUUID(),
    version: 6,
    reference,
    number: "QUOTE-" + reference,
    loc: "shop",
    maker: "admin",
    reason: "School terms",
    state,
    expires: new Date(Date.now() + 86400000).toISOString(),
    credit: null,
    exception: null,
    customerOrder: "PO-" + reference,
    invoiceId: null,
    bags: [],
    history: [],
    reservedPaise: 0,
    detail: {
      debtor: "School-A",
      channel,
      stockFrom,
      authority: "NONE",
      invoice: 40000,
      cost: 20000,
      dueDate: "2032-05-01",
      lines: [{ skuId: "BK5", unitPaise: 10000, costPaise: 5000, quantity: 4 }],
    },
    stockHolds: direct
      ? []
      : [
          {
            skuId: "BK5",
            free,
            available,
            unallocated: 4 - available - (state === "PARTIAL" ? 1 : 0),
          },
        ],
    deliveries:
      state === "PARTIAL"
        ? [
            {
              id: randomUUID(),
              reference: "D-1",
              proof: "POD-1",
              confirmed: true,
              lines: [{ skuId: "BK5", quantity: 1 }],
              cartons: [],
            },
          ]
        : [],
  };
}
const items = [
  order("WH", "ROUTED", "warehouse", "ACCEPTED", 2, 0),
  order("DIRECT", "ROUTED", undefined, "ACCEPTED", 0, 0),
  order("STORE", "SCHOOL", undefined, "ACCEPTED", 5, 0),
  order("PART", "ROUTED", "warehouse", "PARTIAL", 2, 0),
  order("HELD", "ROUTED", "warehouse", "PARTIAL", 1, 2),
];
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(18000);
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const article = (ref) =>
    page.locator("article").filter({ hasText: "QUOTE-" + ref + " ·" });
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill("admin");
  await page.getByLabel("Password").fill(users.admin);
  await button(page, "Sign in").click();
  await button(page, "Trade").waitFor();
  const writes = [];
  await page.route("**/api/v1/credit-quotes**", (route) => {
    if (route.request().method() !== "GET") {
      writes.push(route.request().url());
      return route.abort();
    }
    return route.fulfill({ json: mockApiReply(route, { items }) });
  });
  await button(page, "Trade").click();
  await page.getByText("Credit quotations", { exact: true }).click();
  await article("WH").waitFor();
  const wh = article("WH"),
    direct = article("DIRECT"),
    store = article("STORE"),
    part = article("PART"),
    held = article("HELD");
  const deliver = (p) => button(p, "Prepare delivery for independent posting");
  assert.match(await wh.innerText(), /2 free at warehouse/);
  assert.match(await store.innerText(), /5 free at shop/);
  assert.doesNotMatch(await wh.innerText(), /reserve credit only/i);
  assert.match(await direct.innerText(), /credit only/i);
  assert.equal(await button(wh, "Reserve order").isDisabled(), true);
  assert.equal(await deliver(wh).isDisabled(), true);
  assert.match(await wh.innerText(), /Reserve selected copies/);
  assert.equal(await button(store, "Reserve order").isEnabled(), true);
  assert.equal(await deliver(direct).isEnabled(), true);
  assert.equal(await direct.getByText("Reserve selected copies").count(), 0);
  const pick = (p) =>
    p.getByRole("link", { name: /Download remaining pick list/ });
  assert.equal(await pick(part).count(), 0);
  assert.equal(await pick(held).count(), 1);
  assert.match(await held.innerText(), /Revision 6/);
  assert.equal(await held.getByLabel(/Deliver BK5/).getAttribute("max"), "2");
  assert.equal(await deliver(part).isDisabled(), true);
  await wh.getByText("Reserve selected copies", { exact: true }).click();
  const copies = wh.getByLabel("Reserve BK5");
  assert.equal(await copies.inputValue(), "2");
  await copies.fill("0");
  await wh.getByLabel("Allocation reason").fill("Hold available stock");
  await button(wh, "Hold selected copies").click();
  assert.ok(await copies.evaluate((e) => !e.validity.valid));
  await copies.fill("1");
  assert.ok(await copies.evaluate((e) => e.validity.valid));
  await held.getByLabel("Delivered invoice reference").fill("D-2");
  await held.getByLabel("Delivery proof reference").fill("POD-2");
  const units = held.getByLabel(/Deliver BK5/);
  await units.fill("0");
  await deliver(held).click();
  assert.ok(await units.evaluate((e) => !e.validity.valid));
  await units.fill("1");
  assert.ok(await units.evaluate((e) => e.validity.valid));
  await page.getByText("Record delivered order", { exact: true }).click();
  const entry = page.locator("form").filter({ hasText: "Routed fulfilment" });
  const channel = entry.locator('select[name="channel"]'),
    source = entry.locator('select[name="stockFrom"]');
  await source.selectOption("warehouse");
  await channel.selectOption("SCHOOL");
  assert.ok(await source.isDisabled());
  await channel.selectOption("WHOLESALE");
  assert.ok(await source.isDisabled());
  await channel.selectOption("ROUTED");
  assert.equal(await source.inputValue(), "");
  assert.deepEqual(writes, []);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  console.log(
    "PASS 390px credit desk correct warehouse source, partial and direct allocation, pick revision, invalid quantities and channel reset",
  );
} finally {
  await browser.close();
}
