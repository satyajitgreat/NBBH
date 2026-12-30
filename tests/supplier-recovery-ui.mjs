import { randomUUID } from "node:crypto";
import { checkExplicitSubmit } from "./explicit-decision.mjs";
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
    call(op, { base, token, body, id: row.id, version: row.version, query: row.query });
}
const admin = await session("admin");
const controller = await session("controller");
const prefix = randomUUID().slice(0, 8).toUpperCase();
const reference = "PAY-" + prefix;
const unexpected = "OTHER-" + prefix;
const statement = "STMT-" + prefix;
const reason = "Verified against synthetic bank records";
const order = await admin("supplierEntry", {
  kind: "ADVANCE", publisher: "P1", reference, amountPaise: 19000, reason,
});
await controller("supplierDecision", { approve: true, verified: true, reason }, order);
const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const csv = [
  "date_ist,reference,counterparty,direction,amount_paise,currency,invoice",
  today + "," + reference + ",P1,DEBIT,19000,INR,",
  today + "," + unexpected + ",P1,DEBIT,100,INR,",
].join("\n");
const records = async () =>
  (await controller("supplierBank", {}, { query: { q: statement } })).lines;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const button = (p, name) => p.getByRole("button", { name, exact: true });
const line = (p, name) => p.locator("section").filter({
  has: p.getByRole("heading", { name, exact: true }),
});
async function open(userId) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(20000);
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill(userId);
  await page.getByLabel("Password").fill(users[userId]);
  await button(page, "Sign in").click();
  await button(page, "Bank reconciliation").click();
  await page.getByText("Supplier bank control", { exact: true }).waitFor();
  return page;
}
async function interrupt(p, path, trigger) {
  const calls = [];
  await p.route(path, async (route) => {
    const r = route.request();
    const response = await route.fetch();
    calls.push({
      body: r.postDataJSON(), version: r.headers()["if-match"],
      key: r.headers()["idempotency-key"], id: (await response.json()).id,
      status: response.status(),
    });
    if (calls.length === 1) return route.abort();
    await route.fulfill({ response });
  });
  await Promise.all([
    p.waitForEvent("requestfailed", { predicate: (r) => r.method() === "POST" }),
    trigger.click(),
  ]);
  assert.equal(calls[0].status, 200);
  assert.ok(calls[0].id && calls[0].key);
  assert.equal(await p.locator("form[data-intent], form[data-key]").count(), 0,
    "Do not copy a bank extract or replay key into form attributes");
  const retry = button(p, "Retry supplier bank action");
  await retry.waitFor();
  assert.ok(await trigger.isDisabled());
  assert.ok(await button(p, "Refresh bank records").isDisabled());
  await Promise.all([p.waitForResponse(path), retry.click()]);
  await p.unroute(path);
  assert.deepEqual(calls, [calls[0], calls[0]]);
  return calls[0].version;
}
async function review(section, choice) {
  await section.getByLabel("Bank decision").selectOption(choice);
  await section.getByLabel("Bank review note").fill(reason);
  await section.getByLabel(/I verified the source/).check();
  await checkExplicitSubmit(section.getByLabel("Bank review note"));
  return button(section, "Record bank review");
}
try {
  const a = await open("admin");
  await a.getByText("Import statement debits", { exact: true }).click();
  await a.getByLabel("Statement reference").fill(statement);
  await a.getByLabel("Statement CSV").fill(csv);
  await a.getByLabel("Import evidence").fill(reason);
  await a.getByLabel(/I checked this extract/).check();
  const path = "**/api/v1/admin/supplier-bank/";
  await interrupt(a, path + "statements", button(a, "Import bank debits"));
  await line(a, reference).getByText(/different administrator must review/i).waitFor();
  assert.equal(await a.getByLabel("Statement CSV").inputValue(), "");
  const rows = await records();
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.version === 1));
  console.log("PASS interrupted import recovered once, statement cleared, independent review required");

  const c = await open("controller");
  const source = line(c, reference);
  await review(source, "MATCH");
  const decision = source.getByLabel("Bank decision");
  const certified = source.getByLabel(/I verified the source/);
  await decision.selectOption("VOID");
  assert.equal(await certified.isChecked(), false, "A different decision requires a fresh review");
  await certified.check();
  await source.getByLabel("Bank review note").fill("Changed evidence");
  assert.equal(await certified.isChecked(), false);
  const match = await review(source, "MATCH");
  assert.equal(await interrupt(c, path + "*/decision", match), "1");
  await line(c, reference).waitFor({ state: "detached" });
  const voidButton = await review(line(c, unexpected), "VOID");
  let decisions = 0;
  c.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/decision")) decisions++;
  });
  await c.route("**/api/v1/admin/supplier-bank?*", (route) => route.abort(), { times: 1 });
  await voidButton.click();
  await c.getByText(/Supplier bank action saved.*refresh/i).waitFor();
  assert.ok(await voidButton.isDisabled());
  await button(c, "Refresh bank records").click();
  await line(c, unexpected).waitFor({ state: "detached" });
  assert.equal(decisions, 1);
  const includeReviewed = c.getByLabel("Include reviewed lines");
  await includeReviewed.click();
  await c.waitForFunction(el => el.checked && !el.matches(":disabled"), await includeReviewed.elementHandle());
  await c.getByLabel("Find a statement line").fill(statement);
  await button(c, "Search statements").click();
  await line(c, reference).getByText("MATCHED", { exact: true }).waitFor();
  await line(c, unexpected).getByText("VOID", { exact: true }).waitFor();
  const result = await records();
  assert.deepEqual(result.map((r) => r.state).sort(), ["MATCHED", "VOID"]);
  assert.ok(result.every((r) => r.version === 2 && r.reviewer === "controller"));
  console.log("PASS one ₹190 supplier match, one void, fresh read after acknowledgement without replay");
  await button(c, "Supplier ledger").click();
  const search = c.getByLabel("Find a supplier entry");
  await search.fill(reference.toLowerCase());
  await button(c, "Search entries").click();
  const matching = c.getByRole("status").filter({ hasText: reference.toLowerCase() });
  await matching.waitFor();
  await c.getByText(reference + " · POSTED", { exact: true }).waitFor();
  const balance = c.getByText(new RegExp("P1.*" + reference + ".*available"));
  await balance.waitFor();
  await c.getByLabel("Pending approvals only").check();
  await button(c, "Search entries").click();
  await c.getByText("No supplier entries on this page.", { exact: true }).waitFor();
  assert.ok(await balance.isVisible());
  await button(c, "Clear search").click();
  await c.getByText(reference + " · POSTED", { exact: true }).waitFor();
  assert.equal(await search.inputValue(), "");
  assert.equal(await c.getByLabel("Pending approvals only").isChecked(), false);
  console.log("PASS supplier reference search, approval filter and unfiltered advance balance");
} finally {
  for (const page of browser.contexts().flatMap((ctx) => ctx.pages()))
    await page.unrouteAll({ behavior: "wait" });
  await browser.close();
}
