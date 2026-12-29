import { chromium } from "playwright-core";
import fs from "node:fs";
import assert from "node:assert/strict";
if (process.env.APP_ENV !== "test") throw Error("isolated test only");
const users = JSON.parse(fs.readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
async function dropCommittedResponse(route) {
  const response = await route.fetch();
  if (!response.ok()) {
    const error = await response.json().catch(() => ({}));
    assert.fail("Expected a committed transaction before interrupting the response, got " +
      response.status() + " " + (error.code ?? "UNKNOWN"));
  }
  await route.abort();
}
const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
const action = (root, name) => root.getByRole("button", { name, exact: true });
async function interrupt(p, path, trigger) {
  const calls = [];
  const routePath = "**/api/v1/" + path;
  await p.route(routePath, async (route) => {
    const r = route.request();
    if (r.method() !== "POST") return route.continue();
    const response = await route.fetch();
    const reply = await response.json();
    calls.push({
      status: response.status(),
      body: r.postDataJSON(),
      key: r.headers()["idempotency-key"],
      version: r.headers()["if-match"],
      id: reply.id,
    });
    if (calls.length === 1) return route.abort();
    await route.fulfill({ response });
  });
  await Promise.all([
    p.waitForEvent("requestfailed", { predicate: (r) => r.method() === "POST" }),
    trigger.click(),
  ]);
  assert.equal(calls[0].status, 200);
  assert.ok(calls[0].key && calls[0].id);
  await p.locator('details:has(summary[data-guide="settlementDesk"]) [role="alert"]')
    .filter({ hasText: /\S/ }).first().waitFor();
  const retry = action(p, "Retry settlement action");
  await retry.waitFor();
  assert.ok(await trigger.isDisabled());
  assert.ok(await p.getByLabel("Settlement account").isDisabled());
  assert.ok(await action(p, "Refresh customer balances").isDisabled());
  const [response] = await Promise.all([
    p.waitForResponse((r) => r.request().method() === "POST" &&
      r.url().endsWith(path.split("*").at(-1))),
    retry.click(),
  ]);
  assert.equal(response.status(), 200, "Recover a committed " + path);
  assert.deepEqual(calls, [calls[0], calls[0]], "Preserve the original action and outcome");
  await p.unroute(routePath);
}
async function sign(id) {
  const p = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  p.setDefaultTimeout(10000);
  await p.goto("http://127.0.0.1:4101");
  await p.getByLabel("Staff ID").fill(id);
  await p.getByLabel("Password").fill(users[id]);
  await click(p, "Sign in");
  await p.getByText("Sign out").waitFor();
  return p;
}

import { call } from "../packages/api-client/index.ts";
const base = "http://127.0.0.1:4100";
const api = async (userId, op, body, row = {}) => {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return call(op, { base, token, body, id: row.id, version: row.version });
};
try {
  for (const reference of ["INV-A", "INV-B"]) {
    const row = await api("admin", "tradeDraft", {
      debtor: "School-A",
      channel: "ROUTED",
      authority: "NONE",
      reference,
      proof: "POD" + reference,
      dueDate: "2021-01-01",
      lines: [{ skuId: "BK1", quantity: 1, unitPaise: 10000, costPaise: 7000 }],
    });
    await api("controller", "tradeConfirm", {}, row);
  }
  const a = await sign("admin"),
    c = await sign("controller");
  for (const page of [a, c]) {
    await click(page, "Trade");
    await page
      .getByText("Customer receipts and credit notes", { exact: true })
      .click();
  }
  const submit = async (ref) => {
    await a
      .getByLabel("Internal settlement reason")
      .fill("Commercial adjustment");
    const submitButton = action(a, "Submit for settlement review");
    if (ref === "NOTE-A") await interrupt(a, "trade/*/credit-notes", submitButton);
    else if (ref === "RCPT-A")
      await interrupt(a, "customer-settlements/receipts", submitButton);
    else if (ref === "USE-A")
      await interrupt(a, "customer-settlements/*/apply", submitButton);
    else
      await interrupt(a, "trade/*/credit-notes", submitButton);
    await a.getByText(new RegExp(ref + ".*PENDING")).waitFor();
    await click(c, "Refresh customer balances");
    const article = c
      .locator("article")
      .filter({ hasText: new RegExp(ref + ".*PENDING") });
    await article
      .getByLabel("Settlement decision evidence")
      .fill("Checked details");
    await article.getByLabel("Settlement decision evidence").press("Enter");
    if (ref === "RCPT-A")
      await interrupt(c, "customer-settlements/*/review", action(article, "Verify and post settlement"));
    else await click(article, "Verify and post settlement");
    await c.getByText(new RegExp(ref + ".*POSTED")).waitFor();
    await click(a, "Refresh customer balances");
    await a.getByText(new RegExp(ref + ".*POSTED")).waitFor();
  };
  await a.getByLabel("Settlement account").selectOption("School-A");
  await a.getByLabel("Bank transaction reference").fill("RCPT-A");
  await a.getByLabel("Settlement evidence ID").fill("PROOF-A");
  await a.getByLabel("Amount received (INR)").fill("180");
  await a.getByLabel(/Apply to INV-A/).fill("100");
  await a.getByLabel(/Apply to INV-B/).fill("50");
  await submit("RCPT-A");
  const [download] = await Promise.all([
    a.waitForEvent("download"),
    a.getByRole("link", { name: "Download RCPT-A" }).click(),
  ]);
  assert.match(download.suggestedFilename(), /^RECEIPT-\d+\.xlsx$/);
  console.log(
    "PASS browser bank receipt split, independent approval and downloadable proof",
  );
  await a.getByLabel("Document type").selectOption("APPLY");
  await a.getByLabel("Available document").selectOption({ index: 1 });
  await a.getByLabel("Allocation reference").fill("USE-A");
  await a.getByLabel(/Apply to INV-B/).fill("30");
  await submit("USE-A");
  console.log("PASS browser reapplication of unused bank funds");
  await a.getByLabel("Document type").selectOption("NOTE");
  const bills = (await api("admin", "tradeList")).items;
  const b = bills.find((x) => x.reference === "INV-B");
  await a.getByLabel("Adjusted invoice").selectOption(b.id);
  await a.getByLabel("Credit note reference").fill("NOTE-A");
  await a.getByLabel("Settlement evidence ID").fill("AGREEMENT");
  await a.getByLabel(/Credit BK1/).fill("30");
  await submit("NOTE-A");
  const note = (await api("admin", "settlementDesk")).items.find(
    (x) => x.reference === "NOTE-A",
  );
  assert.equal(note.remainingPaise, 1000);
  await a.getByLabel("Adjusted invoice").selectOption(b.id);
  assert.equal(await a.getByLabel(/Credit BK1/).getAttribute("max"),"70");
  assert.equal((await api("admin","settlementDesk")).items.filter(x=>x.reference==="NOTE-A").length,1);
  assert.equal(
    Number(
      (await api("admin", "tradeList")).items.find((x) => x.id === b.id)
        .outstanding,
    ),
    0,
  );
  console.log(
    "PASS browser credit note and customer balance after debt reaches zero",
  );
  const sale = await api("admin", "tradeDraft", {
    debtor: "School-A",
    channel: "SCHOOL",
    authority: "NONE",
    reference: "SHOP-RMA",
    proof: "POD",
    dueDate: "2025-01-01",
    lines: [{ skuId: "BK1", quantity: 1, unitPaise: 9000, costPaise: 7000 }],
  });
  await api("controller", "tradeConfirm", {}, sale);
  const prepay = await api("admin", "customerReceipt", {
    debtor: "School-A",
    amountPaise: 5000,
    reference: "PREPAID-UI",
    proof: "ERR",
    reason: "Error test",
    allocations: [],
  });
  await api(
    "controller",
    "reviewSettlement",
    { approve: true, reason: "Test posting" },
    prepay,
  );
  await click(a, "Refresh customer balances");
  // The refresh reloads the account and temporarily disables its fieldset.
  // Wait for the new receipt and an interactive desk before expanding returns.
  await a.getByText(/PREPAID-UI.*POSTED/).waitFor();
  for (const p of [a, c]) {
    await p
      .getByLabel("Settlement account")
      .and(p.locator("select:enabled"))
      .waitFor();
    await p
      .getByText("Returns, refunds and reversals", { exact: true })
      .click();
    await p
      .locator('details[open] > summary[data-guide="customerActions"]')
      .waitFor();
  }
  const review = async (ref, button, state) => {
    await a.getByLabel("Action reference").fill(ref);
    await a.getByLabel("Supporting evidence ID").fill("PROOF-" + ref);
    await a.getByLabel("Action reason").fill("Rechecked records");
    if (ref === "RET-UI")
      await interrupt(a, "trade/*/returns", action(a, "Submit customer action"));
    else if (ref === "OUT-UI") {
      const amount = a.getByLabel("Refund amount (INR)");
      await amount.fill("5.000");
      const posts = [];
      const watch = (r) => {
        if (r.method() === "POST" && r.url().endsWith("/refund")) posts.push(r.url());
      };
      a.on("request", watch);
      await click(a, "Submit customer action");
      await a.getByText("Enter rupees with up to two decimal places.").waitFor();
      a.off("request", watch);
      assert.deepEqual(posts, []);
      await amount.fill("5");
      await interrupt(a, "customer-settlements/*/refund", action(a, "Submit customer action"));
    }
    else if (ref === "PART-UI")
      await interrupt(a, "customer-settlements/*/reverse", action(a, "Submit customer action"));
    else await click(a, "Submit customer action");
    await a.getByText(new RegExp(ref + ".*PENDING")).waitFor();
    await click(c, "Refresh customer balances");
    const card = c
      .locator("article")
      .filter({ hasText: new RegExp(ref + ".*PENDING") });
    await card
      .getByLabel("Independent check evidence")
      .fill("Verified supporting evidence");
    if (ref === "OUT-UI") {
      await interrupt(c, "customer-actions/*/review", action(card, button));
    } else if (ref === "RET-UI") {
      let writes = 0;
      const watch = (r) => {
        if (r.method() === "POST" && r.url().endsWith("/review")) writes++;
      };
      c.on("request", watch);
      await c.route(/\/api\/v1\/customer-actions(?:\?.*)?$/, (route) => route.abort(), { times: 1 });
      await click(card, button);
      await c.getByText(/Settlement action saved.*refresh/i).waitFor();
      assert.ok(await action(card, button).isDisabled());
      await click(c, "Refresh customer balances");
      await c.getByText(new RegExp(ref + ".*" + state)).waitFor();
      c.off("request", watch);
      assert.equal(writes, 1);
    } else await click(card, button);
    await c.getByText(new RegExp(ref + ".*" + state)).waitFor();
    await click(a, "Refresh customer balances");
    await a.getByText(new RegExp(ref + ".*" + state)).waitFor();
  };
  await a.getByLabel("Original transaction").selectOption(sale.id);
  assert.equal(await a.getByLabel("Original transaction").inputValue(), sale.id);
  await a.getByLabel("Received BK1").fill("1");
  await a.getByLabel("Damaged BK1").fill("1");
  await review("RET-UI", "Accept inspected return", "POSTED");
  console.log(
    "PASS browser physical return and independent damaged inspection",
  );
  await a.getByRole("combobox",{name:/Customer action/}).selectOption("REFUND");
  await a.getByLabel("Original transaction").selectOption(note.id);
  await review("OUT-UI", "Authorize refund", "AUTHORIZED");
  await a.getByLabel("Bank or cancellation reference").fill("TRANSFER-UI");
  await a.getByLabel("Completion evidence").fill("Bank acknowledged");
  const confirmed = a.waitForEvent("dialog").then(async dialog => {
    const message = dialog.message();
    await dialog.accept();
    return message;
  });
  await interrupt(a, "customer-actions/*/finish", action(a, "Record bank payout"));
  assert.equal(await confirmed, "Has the bank confirmed this refund?");
  await a.getByText(/OUT-UI.*PAID/).waitFor();
  console.log("PASS browser bank refund authorization and completion");
  await a
    .getByRole("combobox",{name:/Customer action/})
    .selectOption("REVERSE");
  await a.getByLabel("Original transaction").selectOption(prepay.id);
  await a.getByLabel("Principal to reverse").fill("20");
  await review("PART-UI","Approve reversal","POSTED");
  await a.getByLabel("Original transaction").selectOption(prepay.id);
  assert.equal(await a.getByLabel("Principal to reverse").inputValue(),"30");
  console.log("PASS browser partial principal and remaining reversal limit");
  await review("UNDO-UI", "Approve reversal", "POSTED");
  await a.getByText(/PREPAID-UI.*REVERSED/).waitFor();
  console.log("PASS browser independently approved receipt reversal");
  console.log("PASS nine interrupted settlement operations recovered without duplicate effects");
} finally {
  for (const p of browser.contexts().flatMap((ctx) => ctx.pages()))
    await p.unrouteAll({ behavior: "wait" });
  await browser.close();
}
