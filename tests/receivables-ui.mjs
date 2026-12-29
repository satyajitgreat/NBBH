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
    if (ref === "NOTE-A") {
      let key;
      await a.route("**/trade/*/credit-notes", async route => {
        key = route.request().headers()["idempotency-key"];
        await dropCommittedResponse(route);
      }, {times:1});
      await click(a, "Submit for settlement review");
      await a.getByRole("alert").first().waitFor();
      const retry = a.waitForRequest(r => r.url().endsWith("/credit-notes"));
      await click(a, "Submit for settlement review");
      assert.ok(key);
      assert.equal((await retry).headers()["idempotency-key"],key);
    } else await click(a, "Submit for settlement review");
    await a.getByText(new RegExp(ref + ".*PENDING")).waitFor();
    await click(c, "Refresh customer balances");
    const article = c
      .locator("article")
      .filter({ hasText: new RegExp(ref + ".*PENDING") });
    await article
      .getByLabel("Settlement decision evidence")
      .fill("Checked details");
    await article.getByLabel("Settlement decision evidence").press("Enter");
    if (ref === "RCPT-A") {
      await c.route("**/customer-settlements", route => route.abort(), { times: 1 });
      await click(c, "Refresh customer balances");
      await c.getByText("Refresh customer balances before continuing.").waitFor();
      assert.equal(await article.getByRole("button", { name: "Verify and post settlement" }).isDisabled(), true);
      await click(c, "Refresh customer balances");
    }
    await click(article, "Verify and post settlement");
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
  for (const p of [a, c])
    await p
      .getByText("Returns, refunds and reversals", { exact: true })
      .click();
  const review = async (ref, button, state) => {
    await a.getByLabel("Action reference").fill(ref);
    await a.getByLabel("Supporting evidence ID").fill("PROOF-" + ref);
    await a.getByLabel("Action reason").fill("Rechecked records");
    await click(a, "Submit customer action");
    await a.getByText(new RegExp(ref + ".*PENDING")).waitFor();
    await click(c, "Refresh customer balances");
    const card = c
      .locator("article")
      .filter({ hasText: new RegExp(ref + ".*PENDING") });
    await card
      .getByLabel("Independent check evidence")
      .fill("Verified supporting evidence");
    await click(card, button);
    await c.getByText(new RegExp(ref + ".*" + state)).waitFor();
    await click(a, "Refresh customer balances");
    await a.getByText(new RegExp(ref + ".*" + state)).waitFor();
  };
  await a.getByLabel("Original transaction").selectOption(sale.id);
  await a.getByLabel("Received BK1").fill("1");
  await a.getByLabel("Damaged BK1").fill("1");
  await review("RET-UI", "Accept inspected return", "POSTED");
  console.log(
    "PASS browser physical return and independent damaged inspection",
  );
  await a.getByRole("combobox",{name:/Customer action/}).selectOption("REFUND");
  await a.getByLabel("Original transaction").selectOption(note.id);
  await a.getByLabel("Refund amount (INR)").fill("5");
  await review("OUT-UI", "Authorize refund", "AUTHORIZED");
  await a.getByLabel("Bank or cancellation reference").fill("TRANSFER-UI");
  await a.getByLabel("Completion evidence").fill("Bank acknowledged");
  let payoutKey;
  await a.route("**/customer-actions/*/finish",async route=>{
    payoutKey = route.request().headers()["idempotency-key"];
    await dropCommittedResponse(route);
  },{times:1});
  a.once("dialog", (d) => d.accept());
  await click(a, "Record bank payout");
  await a.getByRole("alert").first().waitFor();
  const retry = a.waitForRequest(r=>r.url().endsWith("/finish"));
  a.once("dialog", (d) => d.accept());
  await click(a, "Record bank payout");
  assert.ok(payoutKey);
  assert.equal((await retry).headers()["idempotency-key"],payoutKey);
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
} finally {
  await browser.close();
}
