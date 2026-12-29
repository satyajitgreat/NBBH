import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { call } from "../packages/api-client/index.ts";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
async function session(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body = {}, row = {}) =>
    call(op, {
      base,
      token,
      body,
      id: row.id,
      version: row.version,
      query: row.query,
    });
}
const admin = await session("admin");
const controller = await session("controller");
const warehouse = await session("warehouse");
const prefix = randomUUID().slice(0, 8).toUpperCase();
const advance = "ADV-" + prefix,
  purchase = "PO-" + prefix;
const invoice = "INV-" + prefix,
  allocation = "APPLY-" + prefix,
  payment = "PAY-" + prefix;
const publisher = "P100",
  skuId = "BK204";
const order = await admin("purchase", {
  reference: purchase,
  publisher,
  skuId,
  destination: "shop",
  quantity: 2,
  expectedAt: new Date(Date.now() + 86400000).toISOString(),
});
const signed = await controller("signPurchase", {}, order);
const received = await warehouse(
  "acceptGoods",
  { reference: "GR-" + prefix, quantity: 2 },
  signed,
);
await admin(
  "splitInvoice",
  {
    reference: invoice,
    invoiceDate: new Date(Date.now() + 19800000).toISOString().slice(0, 10),
    lines: [{ skuId, unitPaise: 7000, quantity: 2 }],
  },
  received,
);
const ledger = () => admin("supplierDesk", {}, { query: { q: prefix } });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const button = (p, name) => p.getByRole("button", { name, exact: true });
const voucher = (p, ref) =>
  p.locator("section").filter({ hasText: ref + " · PENDING" });
async function open(userId) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(20000);
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill(userId);
  await page.getByLabel("Password").fill(users[userId]);
  await button(page, "Sign in").click();
  await button(page, "Supplier ledger").click();
  await page.getByLabel("Publisher ID").waitFor();
  return page;
}
const path = "**/api/v1/admin/supplier-ledger";
async function interrupt(page, trigger, decision = false) {
  const pattern = path + (decision ? "/*/decision" : "");
  const calls = [];
  await page.route(pattern, async (route) => {
    const req = route.request();
    if (req.method() !== "POST") return route.continue();
    const response = await route.fetch();
    calls.push({
      body: req.postDataJSON(),
      status: response.status(),
      id: (await response.json()).id,
      key: req.headers()["idempotency-key"],
      version: req.headers()["if-match"],
    });
    if (calls.length === 1) return route.abort();
    await route.fulfill({ response });
  });
  await Promise.all([
    page.waitForEvent("requestfailed", {
      predicate: (r) => r.method() === "POST",
    }),
    trigger.click(),
  ]);
  assert.equal(calls[0].status, 200);
  assert.ok(calls[0].key && calls[0].id);
  assert.equal(
    await page.locator("form[data-intent],form[data-key]").count(),
    0,
    "Keep supplier references, evidence and replay keys off form attributes",
  );
  const retry = button(page, "Retry supplier ledger action");
  await retry.waitFor();
  assert.ok(await trigger.isDisabled());
  assert.ok(await button(page, "Search entries").isDisabled());
  await Promise.all([page.waitForResponse(pattern), retry.click()]);
  assert.deepEqual(calls, [calls[0], calls[0]]);
  await page.unroute(pattern);
  return calls[0];
}
try {
  const maker = await open("admin");
  const field = (name) => maker.getByLabel(name);
  const send = button(maker, "Submit supplier entry");
  const rupees = field("Amount in INR");
  await field("Publisher ID").fill(publisher);
  await field("Bank transaction reference").fill(advance);
  await field("Evidence note").fill("Verified synthetic advance");
  await rupees.waitFor();
  await rupees.fill("190.001");
  assert.ok(await send.isDisabled());
  await rupees.fill("1e2");
  assert.ok(await send.isDisabled());
  await rupees.fill("190.00");
  await field("Amount unit").selectOption("paise");
  assert.equal(await field("Amount in paise").inputValue(), "19000");
  await field("Amount unit").selectOption("inr");
  assert.equal(await rupees.inputValue(), "190.00");
  await maker.getByText(/Recording ₹190.00/).waitFor();

  const first = await interrupt(maker, send);
  assert.equal(first.body.amountPaise, 19000);
  await voucher(maker, advance).waitFor();
  assert.equal(
    await button(voucher(maker, advance), "Record decision").count(),
    0,
  );

  const checker = await open("controller");
  async function approve(ref, recover = false) {
    const card = voucher(checker, ref);
    await card.getByLabel("Decision").selectOption("yes");
    await card.getByLabel(/I checked the source/).check();
    await card.getByLabel("Review note").fill("Independent synthetic review");
    assert.equal(await card.getByLabel(/I checked the source/).isChecked(), false);
    await card.getByLabel(/I checked the source/).check();
    const accept = button(card, "Record decision");
    checker.once("dialog", (d) => d.accept());
    if (recover) {
      const replay = await interrupt(checker, accept, true);
      assert.equal(replay.version, "1");
    } else await accept.click();
    await checker.getByText(ref + " · POSTED", { exact: true }).waitFor();
  }
  await approve(advance, true);
  await button(maker, "Refresh").click();
  await maker.getByText(advance + " · POSTED", { exact: true }).waitFor();
  console.log(
    "PASS advance ₹190 recovered once on both desks with exact paise and independent approval",
  );

  await field("Entry type").selectOption("ALLOCATE");
  await field("Matched purchase").selectOption(purchase);
  await field("Available advance").selectOption(advance);
  await field("Allocation reference").fill(allocation);
  await field("Evidence note").fill("Verified invoice");
  await rupees.fill("140.01");
  assert.ok(await send.isDisabled());
  await rupees.fill("40.25");
  const second = await interrupt(maker, send);
  assert.equal(second.body.amountPaise, 4025);
  await voucher(maker, allocation).waitFor();
  await button(checker, "Refresh").click();
  await approve(allocation);
  await button(maker, "Refresh").click();
  await maker.getByText(allocation + " · POSTED", { exact: true }).waitFor();

  await field("Entry type").selectOption("PAYMENT");
  await field("Matched purchase").selectOption(purchase);
  await field("Bank transaction reference").fill(payment);
  await field("Evidence note").fill("Verified final payment");
  await rupees.fill("99.75");
  let writes = 0;
  maker.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/supplier-ledger")) {
      writes++;
      assert.equal(r.postDataJSON().expectedInvoice, invoice);
    }
  });
  await maker.route(path + "?*", (route) => route.abort(), { times: 1 });
  await send.click();
  await maker.getByText(/Supplier ledger action saved.*refresh/i).waitFor();
  assert.ok(await send.isDisabled());
  await button(maker, "Refresh").click();
  await voucher(maker, payment).waitFor();
  assert.equal(writes, 1);
  await button(checker, "Refresh").click();
  await approve(payment);
  const result = await ledger();
  assert.equal(result.entries.length, 3);
  assert.ok(
    result.entries.every(
      (e) => e.reviewer === "controller" && e.state === "POSTED",
    ),
  );
  assert.equal(
    result.orders.find((o) => o.reference === purchase).balancePaise,
    0,
  );
  assert.equal(
    result.advances.find((a) => a.reference === advance).balancePaise,
    14975,
  );
  console.log(
    "PASS ₹40.25 allocation plus ₹99.75 payment cleared ₹140 invoice with ₹149.75 advance left",
  );
} finally {
  for (const page of browser.contexts().flatMap((ctx) => ctx.pages()))
    await page.unrouteAll({ behavior: "wait" });
  await browser.close();
}
