import { checkExplicitDecision, checkExplicitSubmit } from "./explicit-decision.mjs";
import { checkBankClearance } from "./bank-clearance.mjs";
import pg from "pg";
import { historicalSale } from "./legacy-cost-fixture.mjs";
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
  for (const p of [a, c])
    await p
      .getByText("School commissions and period close", { exact: true })
      .click();
  const field = (label, value) =>
    a.getByLabel(label, { exact: true }).fill(value);
  await field("Accounting reference", "COMM-UI");
  await field("Effective from", "2024-01-01");
  await field("Through date (IST)", "2099-12-31");
  await field("Commission percent", "5.25");
  await field("Excluded SKUs, comma separated", "BK4");
  await field("Accounting evidence", "Signed commission agreement");
  await click(a, "Propose commission");
  await a.getByText(/COMM-UI.*PENDING/).waitFor();
  await click(c, "Refresh accounting");
  await c
    .getByLabel("Accounting decision evidence")
    .fill("Checked signed terms");
  await click(c, "Approve commission");
  await c.getByText(/COMM-UI.*APPROVED/).waitFor();
  await c.getByText(/5.25%/).waitFor();
  console.log("PASS browser commission proposal and independent approval");
  await a.getByLabel("New request", { exact: true }).selectOption("close");
  await field("Accounting reference", "CLOSE-UI");
  await field("Through date (IST)", "2023-12-31");
  await field("Accounting evidence", "Trial balance reviewed");
  await checkExplicitSubmit(a.getByLabel("Accounting evidence",{exact:true}));
  await click(a, "Request period close");
  await a.getByText(/CLOSE-UI.*PENDING/).waitFor();
  await click(c, "Refresh accounting");
  await c
    .getByLabel("Accounting decision evidence")
    .fill("Checked closing totals");
  const closeEvidence = c.getByLabel("Accounting decision evidence");
  let implicitReviews = 0;
  c.on("request", req => {
    if (req.url().endsWith("/review") && req.url().includes("/accounting/")) implicitReviews++;
  });
  await closeEvidence.press("Enter");
  await c.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(true))));
  assert.equal(implicitReviews, 0);
  await click(c, "Lock period permanently");
  await c.getByText(/CLOSE-UI.*APPROVED/).waitFor();
  console.log("PASS browser irreversible close reviewed by controller");
  const school = await api("admin", "proposeSchool", {
    code:"LONG01", name:"Long school " + "a".repeat(100), commissionBps:0,
    expensePaise:0, checked:true, reason:"Verified campus",
  });
  await api("controller", "decideSchool", {approve:true, checked:true, reason:"Campus checked"}, school);
  await assert.rejects(api("admin", "proposeCommission", {
    school:"LONG01", reference:"LONG-FEE", starts:"2025-01-01", ends:"2099-12-31",
    fixedPaise:500, excluded:[], reason:"Verified flat fee",
  }), { status:422, code:"NAMED_PAYEE_REQUIRED" });
  await click(a, "Refresh accounting");
  await a.getByLabel("New request", {exact:true}).selectOption("school");
  await a.getByRole("combobox", {name:"School event", exact:true}).selectOption("LONG01");
  await field("Accounting reference", "LONG-FEE");
  await field("Effective from", "2025-01-01");
  await field("Through date (IST)", "2099-12-31");
  await a.getByLabel("Commission model").selectOption("fixed");
  await field("Fixed fee INR", "5");
  await field("Accounting evidence", "Verified flat fee");
  await click(a, "Propose commission");
  await a.getByText(/Enter a named payee/).waitFor();
  await field("Named payee", "Long School Trust");
  await click(a, "Propose commission");
  await a.getByText(/LONG-FEE.*PENDING/).waitFor();
  assert.equal(await a.getByLabel("Commission model").inputValue(), "rate");
  await a.getByLabel("Commission percent").waitFor();
  console.log("PASS long school names require an explicit payee and fixed fees reset safely");
  for (const amountPaise of [300, 700]) {
    const receipt = await api("admin", "customerReceipt", {
      reference: "PART-" + amountPaise,
      reason: "Statement receipt",
      proof: "BANK-" + amountPaise,
      debtor: "School-A",
      amountPaise,
      allocations: [],
    });
    await api(
      "controller",
      "reviewSettlement",
      { approve: true, reason: "Receipt verified" },
      receipt,
    );
  }
  await api("admin", "importBankStatement", {
    account: "Shop",
    reference: "GROUP-UI",
    rows: [
      {
        date: "2026-01-05",
        rail: "BANK",
        direction: "IN",
        reference: "DEPOSIT-UI",
        amountPaise: 975,
      },
    ],
  });
  await c.getByText("Bank and UPI reconciliation", { exact: true }).click();
  await a.getByText("Bank and UPI reconciliation", { exact: true }).click();
  await a.getByText(/Bank account mapping · 2 unassigned/).click();
  await a.getByLabel("Mapping account alias").fill("Shop");
  await a.getByLabel(/Assign PART-300/).check();
  await a.getByLabel(/Assign PART-700/).check();
  await a.getByLabel("Mapping evidence").fill("Bank advice checked");
  await click(a, "Submit bank mapping");
  await a.getByText("SHOP · BANK · PENDING", { exact: true }).waitFor();
  await click(c, "Refresh statement matches");
  await c.getByText(/Bank account mapping · 0 unassigned/).click();
  await c.getByLabel("Evidence for bank mapping").fill("Verified advice");
  await checkExplicitDecision(c.getByLabel("Evidence for bank mapping"));
  await click(c, "Approve bank mapping");
  await c.getByText("SHOP · BANK · APPROVED", { exact: true }).waitFor();
  console.log("PASS browser independent account and rail mapping");
  await c.getByText("Match journal entries and fees").click();
  await c.getByRole("checkbox", { name: /PART-300/ }).check();
  assert.equal(
    await c
      .getByRole("button", { name: "Verify grouped settlement" })
      .isEnabled(),
    false,
  );
  await c.route("**/bank-statements", async route => {
    const response = await route.fetch();
    const json = await response.json();
    json.unmatched.find(j => j.reference === "PART-300").amountPaise -= 1;
    await route.fulfill({ response, json });
  }, { times: 1 });
  await click(c, "Refresh statement matches");
  await c.getByText(/A selected journal changed/).waitFor();
  await click(c, "Reset settlement selection");
  await click(c, "Refresh statement matches");
  await c.getByRole("checkbox", { name: /PART-300/ }).check();
  await c.getByRole("checkbox", { name: /PART-700/ }).check();
  await c.getByLabel("Bank fee INR").fill("0.25");
  await c
    .getByLabel("Settlement evidence", { exact: true })
    .fill("Checked deposit advice");
  let key;
  await c.route("**/bank-statements/rows/*/settle", async route => {
    key = route.request().headers()["idempotency-key"];
    assert.ok((await route.fetch()).ok());
    await route.abort();
  }, { times: 1 });
  await click(c, "Verify grouped settlement");
  await c.getByRole("button", { name: "Retry bank action" }).waitFor();
  const replay = c.waitForRequest(r => r.url().endsWith("/settle"));
  await click(c, "Retry bank action");
  assert.ok(key);
  assert.equal((await replay).headers()["idempotency-key"],key);
  await c.getByText(/DEPOSIT-UI · MATCHED$/).waitFor();
  console.log(
    "PASS browser grouped deposit, exact total and journal selection",
  );
  await c.getByText("Financial books", { exact: true }).click();
  await click(c, "Load financial books");
  await c.getByLabel("Statement view").selectOption("Bank book");
  await c.getByText("3 entries", { exact: true }).waitFor();
  await c.getByLabel("Statement view").selectOption("Trial balance");
  await c.getByRole("button", { name: /Asset · Bank/ }).click();
  await c
    .getByRole("button", { name: /Clear account filter · Bank/ })
    .waitFor();
  const [file] = await Promise.all([
    c.waitForEvent("download"),
    click(c, "Download financial books"),
  ]);
  assert.equal(await file.failure(), null);
  await file.delete();
  console.log(
    "PASS browser bank book, trial balance drill-down and workbook download",
  );
  for (const p of [a, c])
    await p
      .getByText("Publisher terms and cost history", { exact: true })
      .click();
  for (const [label, value] of [
    ["Terms reference", "TERM-UI"],
    ["Publisher ID", "P2"],
    ["Title SKU (optional)", "BK1"],
    ["First order date", "2024-01-01"],
    ["Last order date", "2099-12-31"],
    ["Publisher discount percent", "12.75"],
    ["Supplier terms evidence", "Publisher price list"],
  ])
    await field(label, value);
  await click(a, "Propose publisher terms");
  await a.getByText(/TERM-UI.*PENDING/).waitFor();
  await click(c, "Refresh costs");
  await c
    .getByLabel("Evidence for publisher terms")
    .fill("Independent approval");
  await click(c, "Approve publisher terms");
  await c.getByText(/TERM-UI.*APPROVED/).waitFor();
  console.log("PASS browser title discount terms and independent approval");
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await historicalSale(db);
  } finally {
    await db.end();
  }
  await click(a, "Refresh costs");
  await a.getByText(/Recover historical costs · 1 invoices/).click();
  await a.getByLabel(/BK3.*Unit cost INR/).fill("240");
  await a.getByLabel(/BK4.*Unit cost INR/).fill("150");
  await field("Archive reference", "HIST-UI");
  await field("Cost evidence", "Verified source ledger");
  await click(a, "Submit cost allocation");
  await a.getByText(/HIST-UI.*PENDING/).waitFor();
  await click(c, "Refresh costs");
  await c.getByText(/Recover historical costs · 1 invoices/).click();
  await c
    .getByLabel("Evidence for historical costs")
    .fill("Checked original cost");
  await click(c, "Approve historical costs");
  await c.getByText(/HIST-UI.*APPROVED/).waitFor();
  await c.getByText(/Recover historical costs · 0 invoices/).waitFor();
  console.log("PASS browser reviewed historic unit cost allocation");
  // Undo the grouped match without undoing the receipts.
  const refresh = async (p) => click(p, "Refresh statement matches");
  await refresh(a);
  await a.getByText("Undo statement match", { exact: true }).click();
  const statement = a.locator("article").filter({ hasText: "DEPOSIT-UI" });
  await statement.getByLabel("Correction reference").fill("UNDO-UI");
  await statement
    .getByLabel("Correction reason")
    .fill("Incorrect merchant grouping");
  await click(statement, "Request match reversal");
  await a.getByText(/Bank corrections · 1 pending/).waitFor();
  await refresh(c);
  await c.getByText(/Bank corrections · 1 pending/).click();
  await c.getByLabel("Bank correction review").fill("Merchant advice checked");
  await checkExplicitDecision(c.getByLabel("Bank correction review"));
  await click(c, "Approve match reversal");
  // A pending correction also displays DEPOSIT-UI above the REVERSED
  // filter option. Only the statement row proves the review committed.
  const reversed = (p) => p.getByText("DEPOSIT-UI · REVERSED", { exact: true }).waitFor();
  await c.getByText("UNDO-UI · APPROVED", { exact: true }).waitFor();
  await reversed(c);
  console.log("PASS browser undo grouped settlement and compensate its fee");
  await refresh(a);
  await reversed(a);
  const released = (await api("admin", "bankDesk")).unmatched.find(
    (j) => j.reference === "PART-700",
  );
  assert.deepEqual(
    [released?.account, released?.rail, released?.amountPaise, released?.grossPaise],
    ["SHOP", "BANK", 700, 700],
  );
  const bookToggle = a.getByText("Unmatched bank book", { exact: true });
  if (!(await bookToggle.evaluate((s) => s.parentElement.open))) await bookToggle.click();
  const journal = a.getByRole("article", {
    name: `Unmatched journal PART-700 · ${released.journalId}`, exact: true,
  });
  await journal.waitFor();
  await journal.getByText("Correct journal mapping", {exact: true}).click();
  await journal.getByLabel("Correct account alias").fill("Store");
  await journal.getByLabel("Correct rail").selectOption("UPI");
  await journal.getByLabel("Correction reference").fill("REMAP-UI");
  await journal.getByLabel("Correction reason").fill("Corrected terminal");
  await click(journal, "Request mapping correction");
  await a.getByText(/Bank corrections · 1 pending/).waitFor();
  await refresh(c);
  await c
    .getByLabel("Bank correction review")
    .fill("Verified terminal statement");
  await click(c, "Approve mapping correction");
  await c.getByText("REMAP-UI · APPROVED", { exact: true }).waitFor();
  console.log("PASS browser reviewed account and rail correction");
  await api("admin", "importBankStatement", {
    account: "Store",
    reference: "SPLIT-UI",
    rows: [
      {
        date: "2026-01-06",
        rail: "UPI",
        direction: "IN",
        reference: "PARTIAL-UI",
        amountPaise: 200,
      },
    ],
  });
  await refresh(c);
  const part = c.locator("article").filter({ hasText: "PARTIAL-UI" });
  await part.getByText("Match journal entries and fees").click();
  await part.getByRole("checkbox", { name: /PART-700/ }).check();
  await part.getByLabel(/Apply from journal/).fill("2");
  await part.getByLabel("Settlement evidence").fill("First part of deposit");
  await click(part, "Verify split settlement");
  await c.getByText(/PARTIAL-UI · MATCHED$/).waitFor();
  const open = (await api("admin", "bankDesk")).unmatched.find(
    (j) => j.reference === "PART-700",
  );
  assert.deepEqual(
    [open.amountPaise, open.grossPaise, open.account, open.rail],
    [500, 700, "STORE", "UPI"],
  );
  checkBankClearance(0, 2);
  console.log(
    "PASS browser partial allocation and verified remaining journal balance",
  );
} finally {
  await browser.close();
}
