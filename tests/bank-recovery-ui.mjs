import assert from "node:assert/strict";
import { mockApiReply } from "./mock-api-reply.mjs";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { call } from "../packages/api-client/index.ts";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
async function session(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body = {}, row = {}) =>
    call(op, { base, token, body, id: row.id, version: row.version });
}
const [admin, controller] = await Promise.all(
  ["admin", "controller"].map(session),
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const path = "**/api/v1/bank-statements";
const url = "http://127.0.0.1:4101";
const button = (root, name) => root.getByRole("button", { name, exact: true });
const section = (p) =>
  p
    .locator("details")
    .filter({
      has: p.locator('summary[data-guide="bankDesk"]'),
    })
    .last();
async function sign(id) {
  const p = await browser.newPage();
  p.setDefaultTimeout(25000);
  await p.goto(url);
  await p.getByLabel("Staff ID").fill(id);
  await p.getByLabel("Password").fill(users[id]);
  await button(p, "Sign in").click();
  await button(p, "Trade").click();
  await Promise.all([
    p.waitForResponse(path),
    p.getByText("Bank and UPI reconciliation", { exact: true }).click(),
  ]);
  return p;
}
const suffix = randomUUID().slice(0, 7).toUpperCase();
const account = "BOOKS" + suffix;
const direct = "DIRECT-" + suffix,
  split = "PARTS-" + suffix;
const first = "PART1-" + suffix,
  last = "PART2-" + suffix;
const batch = "FILE-" + suffix;
const reason = "Synthetic deposit verified";
const csv = [
  "date,rail,direction,reference,amountINR,reversalOf",
  "2026-01-02,UPI,IN," + direct + ",250,",
  "2026-01-02,UPI,IN," + first + ",49,",
  "2026-01-02,UPI,IN," + last + ",50,",
].join("\n");
const entries = async () =>
  (await admin("bankDesk")).items.filter((x) => x.batch === batch);
async function interrupted(p, routePath, submit) {
  const calls = [];
  await p.route(routePath, async (route) => {
    const r = route.request();
    if (r.method() !== "POST") return route.continue();
    const response = await route.fetch();
    const reply = await response.json();
    calls.push({
      body: r.postDataJSON(),
      key: r.headers()["idempotency-key"],
      status: response.status(),
      id: reply.id,
    });
    if (calls.length === 1) return route.abort();
    await route.fulfill({ response });
  });
  await Promise.all([
    p.waitForEvent("requestfailed", {
      predicate: (r) => r.method() === "POST",
    }),
    submit.click(),
  ]);
  const board = section(p);
  await board.getByRole("alert").filter({ hasText: /\S/ }).first().waitFor();
  assert.equal(calls[0].status, 200);
  assert.ok(calls[0].id && calls[0].key);
  const retry = button(board, "Retry bank action");
  await retry.waitFor();
  assert.ok(await submit.isDisabled());
  assert.ok(await board.getByLabel("Review statement draft").isDisabled());
  if (routePath === path) {
    // The import is already committed. Require renewed verification before
    // the API will reveal the result of the exact same instruction.
    await p.route(path, route => {
      assert.equal(route.request().headers()["idempotency-key"], calls[0].key);
      assert.deepEqual(route.request().postDataJSON(), calls[0].body);
      return route.fulfill({status: 403, json: mockApiReply(route, {code:"FRESH_MFA_REQUIRED"})});
    }, {times: 1});
    await retry.click();
    const code = board.getByLabel("Fresh code for bank verification");
    await code.waitFor();
    assert.ok(await submit.isDisabled());
    await p.route("**/sessions/verify", route =>
      route.fulfill({json: mockApiReply(route, {verified:true})}), {times:1});
    await code.fill("123456");
  }
  const [retried] = await Promise.all([
    p.waitForResponse(
      (r) =>
        r.request().method() === "POST" && r.url().includes("/bank-statements"),
    ),
    routePath === path ? button(board, "Verify and retry bank").click() : retry.click(),
  ]);
  assert.equal(
    retried.status(),
    200,
    "recover the bank action already recorded",
  );
  assert.deepEqual(
    calls,
    [calls[0], calls[0]],
    "preserve the original key, payload and result",
  );
  await p.unroute(routePath);
}
try {
  const a = await sign("admin");
  const desk = section(a);
  await desk.getByLabel("Account alias", { exact: true }).fill(account);
  await desk.getByLabel("Statement reference", { exact: true }).fill(batch);
  const draft = desk.getByLabel("Review statement draft");
  const submit = button(desk, "Import for independent review");
  await draft.fill(csv.replace("2026-01-02", "9999-01-01"));
  await desk.getByText(/Statement record 1.*future/i).waitFor();
  assert.ok(await submit.isDisabled());
  await draft.fill(csv);
  await interrupted(a, path, submit);
  await desk.getByText(direct + " · UNMATCHED", { exact: true }).waitFor();
  assert.equal(await draft.inputValue(), "");
  assert.equal((await entries()).length, 3);
  for (const [reference, amountPaise] of [
    [direct, 25000],
    [split, 10000],
  ]) {
    const receipt = await admin("customerReceipt", {
      debtor: "School-A",
      reference,
      amountPaise,
      reason,
      proof: "PROOF-" + reference,
      allocations: [],
    });
    await controller("reviewSettlement", { approve: true, reason }, receipt);
  }
  const journals = (await admin("bankDesk")).unmatched.filter((x) =>
    [direct, split].includes(x.reference),
  );
  assert.equal(journals.length, 2);
  const mapping = await admin("mapBankEntries", {
    account,
    rail: "UPI",
    reason,
    journalIds: journals.map((x) => x.journalId),
  });
  await controller("reviewBankMap", { approve: true, reason }, mapping);

  const c = await sign("controller");
  const board = section(c);
  const row = (ref) =>
    board
      .locator("article")
      .filter({ has: c.locator("strong").filter({ hasText: ref + " · " }) });
  const suggested = row(direct);
  await suggested.getByLabel("Statement review evidence").fill(reason);
  await interrupted(
    c,
    path + "/rows/*/review",
    button(suggested, "Verify journal match"),
  );
  await board.getByText(direct + " · MATCHED", { exact: true }).waitFor();
  const allocate = async (ref) => {
    const article = row(ref);
    await article.getByText("Match journal entries and fees").click();
    await article.getByRole("checkbox", { name: new RegExp(split) }).check();
    await article.getByLabel(/Apply from journal/).fill("50");
    if (ref === first) await article.getByLabel("Bank fee INR").fill("1");
    await article.getByLabel("Settlement evidence").fill(reason);
    return button(article, "Verify split settlement");
  };
  await interrupted(c, path + "/rows/*/allocate", await allocate(first));
  await board.getByText(first + " · MATCHED", { exact: true }).waitFor();
  const remaining = async () =>
    (await admin("bankDesk")).unmatched.find((x) => x.reference === split);
  assert.equal((await remaining()).amountPaise, 5000);
  let writes = 0;
  c.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/allocate")) writes++;
  });
  const finish = await allocate(last);
  await c.route(path, (route) => route.abort(), { times: 1 });
  await finish.click();
  await board.getByText(/Bank action saved.*refresh/i).waitFor();
  assert.ok(await finish.isDisabled());
  await button(board, "Refresh statement matches").click();
  await board.getByText(last + " · MATCHED", { exact: true }).waitFor();
  assert.equal(writes, 1);
  assert.equal(await remaining(), undefined);
  const all = await entries();
  assert.equal(all.length, 3);
  assert.ok(all.every((x) => x.state === "MATCHED"));
  assert.equal(
    all.reduce((n, x) => n + x.feePaise, 0),
    100,
  );
  assert.equal(
    all.flatMap((x) => x.allocations).reduce((n, x) => n + x.amountPaise, 0),
    35000,
  );
  console.log(
    "PASS future date blocked, interrupted import and matches recovered, one fee and no duplicate allocations",
  );
} finally {
  for (const p of browser.contexts().flatMap((ctx) => ctx.pages()))
    await p.unrouteAll({ behavior: "wait" });
  await browser.close();
}
