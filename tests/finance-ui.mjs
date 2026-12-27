import { chromium } from "playwright-core";
import fs from "node:fs";
import assert from "node:assert/strict";
if (process.env.APP_ENV !== "test") throw Error("isolated test only");
const users = JSON.parse(fs.readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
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
  const a = await sign("admin"),
    c = await sign("controller");
  for (const p of [a, c]) await click(p, "Trade");
  await a.getByText("Return windows", { exact: true }).click();
  for (const [label, value] of [
    ["Policy customer ID", "School-A"],
    ["Agreement reference", "AGREE-UI"],
    ["Applies to invoices from", "2022-01-01"],
    ["Return days", "14"],
    ["Agreement terms", "Signed seasonal terms"],
  ])
    await a.locator("form").filter({ hasText: "Submit return policy" })
      .getByLabel(label, { exact: true }).fill(value);
  await click(a, "Submit return policy");
  await a.getByText(/AGREE-UI.*PENDING/).waitFor();
  await c.getByText("Return windows", { exact: true }).click();
  await c
    .getByLabel("Policy decision evidence")
    .fill("Checked customer agreement");
  await click(c, "Approve return policy");
  await c.getByText(/AGREE-UI.*APPROVED/).waitFor();
  console.log("PASS browser return policy agreement and independent approval");
  const purchase = await api("admin", "purchase", {
    reference: "RESTOCK-UI",
    skuId: "BK1",
    quantity: 2,
    destination: "shop",
    publisher: "P2",
    expectedAt: new Date(Date.now() + 86400000).toISOString(),
  });
  const signed = await api("controller", "signPurchase", {}, purchase);
  await api(
    "warehouse",
    "acceptGoods",
    { quantity: 2, reference: "RC-UI" },
    signed,
  );
  const bill = await api("admin", "tradeDraft", {
    reference: "ORIG-UI",
    debtor: "School-A",
    channel: "SCHOOL",
    authority: "NONE",
    dueDate: "2030-05-01",
    proof: "POD1",
    lines: [{ skuId: "BK1", quantity: 1, unitPaise: 9000, costPaise: 7000 }],
  });
  await api("controller", "tradeConfirm", {}, bill);
  const payment = await api("admin", "customerReceipt", {
    reference: "UTR-UI",
    reason: "Statement payment",
    proof: "BANK-UI",
    debtor: "School-A",
    amountPaise: 9000,
    allocations: [{ invoiceId: bill.id, amountPaise: 9000 }],
  });
  await api(
    "controller",
    "reviewSettlement",
    { approve: true, reason: "Confirmed receipt" },
    payment,
  );
  for (const p of [a, c]) {
    await p
      .getByText("Customer receipts and credit notes", { exact: true })
      .click();
    await click(p, "Refresh customer balances");
    if (p === a)
      await a.getByLabel("Settlement account").selectOption("School-A");
    await p
      .getByText("Returns, refunds and reversals", { exact: true })
      .click();
  }
  await a.getByLabel("Original transaction").selectOption(bill.id);
  await a.getByText(/AGREE-UI.*Return by/).waitFor();
  await a.getByLabel("Received BK1").fill("1");
  await click(a, "Add replacement title");
  for (const [label, value] of [
    ["Replacement invoice reference", "SWAP-UI"],
    ["Replacement delivery proof", "DEL-UI-2"],
    ["Replacement due date", "2030-05-01"],
    ["Replacement SKU", "BK1"],
    ["Replacement unit price (INR)", "110"],
    ["Action reference", "EXCHANGE-UI"],
    ["Supporting evidence ID", "INSP-UI"],
    ["Action reason", "Replacement agreed"],
  ])
    await a.getByLabel(label, { exact: true }).fill(value);
  assert.equal(
    await a
      .getByLabel("Replacement invoice reference", { exact: true })
      .inputValue(),
    "SWAP-UI",
  );
  await click(a, "Submit customer action");
  await a.getByText(/EXCHANGE-UI.*PENDING/).waitFor();
  await click(c, "Refresh customer balances");
  const request = c
    .locator("article")
    .filter({ hasText: /EXCHANGE-UI.*PENDING/ });
  await request
    .getByLabel("Independent check evidence")
    .fill("Returned copy checked");
  await request.getByText(/Exchange · SWAP-UI/).waitFor();
  const [approval] = await Promise.all([
    c.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        /customer-actions\/[^/]+\/review$/.test(r.url()),
    ),
    click(request, "Approve exchange"),
  ]);
  assert.equal(approval.status(), 200);
  await c
    .locator("article strong")
    .filter({ hasText: /RETURN · EXCHANGE-UI · POSTED/ })
    .waitFor();
  const invoices = (await api("admin", "tradeList")).items;
  const swap = invoices.find((x) => x.reference === "SWAP-UI");
  assert.ok(
    swap,
    "Missing replacement among " + invoices.map((x) => x.reference).join(", "),
  );
  assert.equal(Number(swap.outstanding), 2000);
  console.log(
    "PASS browser exchange applies original net and leaves the replacement difference",
  );
  const journals = (await api("admin", "bankDesk")).unmatched.filter(
    (x) => x.reference === "UTR-UI",
  );
  const route = await api("admin", "mapBankEntries", {
    account: "Shop",
    rail: "UPI",
    reason: "Merchant route verified",
    journalIds: journals.map((x) => x.journalId),
  });
  await api(
    "controller",
    "reviewBankMap",
    { approve: true, reason: "Bank route verified" },
    route,
  );
  await a.getByText("Bank and UPI reconciliation", { exact: true }).click();
  await a.getByLabel("Account alias").fill("Shop");
  await a.getByLabel("Statement reference").fill("IMPORT-UI");
  await a.getByLabel("Statement CSV").setInputFiles({
    name: "bank.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "date,rail,direction,reference,amountINR,reversalOf\n2026-01-02,UPI,IN,UTR-UI,90.00,\n",
    ),
  });
  await a.getByText(/1 ready for independent review.*Credits .*90\.00.*Debits .*0\.00/).waitFor();
  assert.match(
    await a.getByLabel("Review statement draft").inputValue(),
    /2026-01-02,UPI,IN,UTR-UI,90\.00,/,
  );
  await a.getByText("Map a bank or UPI statement", { exact: true }).click();
  await a
    .getByLabel("Paste source rows")
    .fill("date,utr,debit,credit\n02/01/2026,UTR-UI,,90.00");
  await click(a, "Inspect columns");
  await a
    .getByLabel("Statement money unit", { exact: true })
    .selectOption("rupees");
  await a.getByLabel("Payment rail", { exact: true }).selectOption("UPI");
  await a
    .getByLabel("Statement date format", { exact: true })
    .selectOption("DMY");
  await click(a, "Copy mapped statement to draft");
  assert.match(
    await a.getByLabel("Review statement draft").inputValue(),
    /2026-01-02,UPI,IN,UTR-UI,90.00,/,
  );
  await click(a, "Import for independent review");
  await a.getByText(/UTR-UI.*SUGGESTED/).waitFor();
  await c.getByText("Bank and UPI reconciliation", { exact: true }).click();
  await c.getByLabel("Statement review evidence").fill("Bank report compared");
  await click(c, "Verify journal match");
  await c.getByText(/UTR-UI · MATCHED$/).waitFor();
  console.log("PASS browser UPI statement CSV and independent verification");
} finally {
  await browser.close();
}
