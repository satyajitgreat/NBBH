import { checkExplicitDecision, checkExplicitSubmit } from "./explicit-decision.mjs";
import pg from "pg";
import { historicalSale } from "./legacy-cost-fixture.mjs";
import { randomUUID } from "node:crypto";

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
  p.setDefaultTimeout(25000);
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
  for (const p of [a, c])
    await p
      .getByText("Publisher terms and cost history", { exact: true })
      .click();
  const terms = a
    .locator("form")
    .filter({ hasText: "Propose publisher terms" });
  await terms.getByLabel("Terms reference").fill("UIALTERNATE");
  await terms.getByLabel("Publisher ID").fill("P8");
  await terms.getByLabel("Title SKU").fill("BK2");
  await terms.getByLabel(/Authorize an alternate supplier/).check();
  await terms.getByLabel("First order date").fill("2020-01-01");
  await terms.getByLabel("Last order date").fill("2099-12-31");
  await terms.getByLabel("Price basis").selectOption("fixed");
  await terms.getByLabel("Net cost INR").fill("350");
  await terms
    .getByLabel("Supplier terms evidence")
    .fill("Approved alternative quote");
  await click(a, "Propose publisher terms");
  await a.getByText(/UIALTERNATE .*PENDING/).waitFor();
  assert.equal(await terms.getByLabel("Price basis").inputValue(), "discount");
  await terms.getByLabel("Publisher discount percent").waitFor();
  await click(c, "Refresh costs");
  await c.getByText(/Alternate supplier .*P8/).waitFor();
  await c.getByLabel("Evidence for publisher terms").fill("Verified quote");
  await click(c, "Approve publisher terms");
  await c.getByText(/UIALTERNATE .*APPROVED/).waitFor();
  console.log("PASS independent alternate supplier term authorization");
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

  async function session(userId) {
    const { token } = await call("login", {
      base,
      body: { userId, password: users[userId] },
    });
    return (op, body = {}, row = {}, key = randomUUID(), query) =>
      call(op, {
        base,
        token,
        query,
        body,
        id: row.id,
        version: row.version,
        key,
      });
  }
  async function sell(uid, skuId, quantity = 1) {
    const f = await session(uid),
      m = await f("me");
    const shiftId =
      m.activeShiftId ??
      (
        await f("openShift", {
          deviceId: m.deviceId,
          locationId: m.locations[0],
          openingCashPaise: 0,
        })
      ).shiftId;
    const saleIntentId = randomUUID();
    const q = await f("quote", {
      saleIntentId,
      cartRevision: 1,
      shiftId,
      fulfilmentMode: "IMMEDIATE",
      groups: [
        {
          groupId: "G1",
          items: [{ skuId, quantity, disposition: "HAND_OVER" }],
        },
      ],
    });
    return f(
      "checkout",
      {
        saleIntentId,
        shiftId,
        quoteId: q.quoteId,
        handoverConfirmed: true,
        tenders: [{ kind: "CASH", amountPaise: q.totalPaise }],
      },
      q,
    );
  }

  await click(a, "Refresh accounting");
  await a
    .getByRole("combobox", { name: "Agreement to revise" })
    .selectOption({ index: 1 });
  await field("Accounting reference", "REV-UI");
  await field("Named payee", "A school trust");
  await field("Effective from", "2025-01-01");
  await field("Through date (IST)", "2099-12-31");
  await field("Commission percent", "10");
  await field("Accounting evidence", "Revised beneficiary and commission");
  await click(a, "Propose commission");
  await a.getByText(/REV-UI.*PENDING/).waitFor();
  await click(c, "Refresh accounting");
  await c
    .getByLabel("Accounting decision evidence")
    .fill("Verified new terms and name");
  await click(c, "Approve commission");
  await c.getByText(/REV-UI.*APPROVED/).waitFor();
  const sale = await sell("staffA", "BK2");
  await click(a, "Refresh accounting");
  await field("Payment reference", "TRANSFER01");
  await field("Payment rupees", "12.50");
  await field("Payment evidence", "Verified account and invoice");
  await checkExplicitSubmit(a.getByLabel("Payment evidence", {exact:true}));
  await click(a, "Request payment for REV-UI");
  await a.getByText(/TRANSFER01.*PENDING/).waitFor();
  await click(c, "Refresh accounting");
  await c.getByLabel("Evidence for TRANSFER01").fill("Verified ledger");
  await checkExplicitDecision(c.getByLabel("Evidence for TRANSFER01"));
  await click(c, "Authorize TRANSFER01");
  await c.getByText(/TRANSFER01.*AUTHORIZED/).waitFor();
  await click(a, "Refresh accounting");
  await field("Bank proof for TRANSFER01", "UTR0123");
  await field("Evidence for TRANSFER01", "Checked bank statement");
  await click(a, "Record paid TRANSFER01");
  await a.getByText(/TRANSFER01.*PAID/).waitFor();
  console.log(
    "PASS browser revised payee, partial transfer, independent authorization and proof",
  );
  await a.getByText("Adjust voucher TRANSFER01", { exact: true }).click();
  await field("Adjustment reference", "FIX-UI");
  await field("Correct total rupees", "12");
  await field("Adjustment bank proof", "UTR-REV");
  await field("Adjustment evidence", "Checked bank record");
  await checkExplicitSubmit(a.getByLabel("Adjustment evidence", {exact:true}));
  await click(a, "Submit adjustment");
  // A broad text locator can join a pending reference to the approved state
  // of an older adjustment in the same voucher. Check one heading at a time.
  const adjustment = (page, ref, state) => page.locator("strong")
    .filter({ hasText: new RegExp("^" + ref + " · " + state + " · ") });
  const posted = (page, text) => page.locator("p").filter({ hasText: text });
  await adjustment(a, "FIX-UI", "PENDING").waitFor();
  const approveChange = async (ref) => {
    await click(c, "Refresh accounting");
    await c
      .getByLabel("Check " + ref, { exact: true })
      .fill("Verified with bank");
    await checkExplicitDecision(c.getByLabel("Check " + ref, { exact: true }));
    await click(c, "Approve " + ref);
    await adjustment(c, ref, "APPROVED").waitFor();
  };
  await approveChange("FIX-UI");
  await posted(c, /Net paid .*12\.00.*UTR-REV.*Journal #/).waitFor();
  console.log("PASS reviewed payout correction and replacement proof");
  for (const p of [a, c]) {
    await click(p, "Economics");
    await p
      .getByText("School and academic year links", { exact: true })
      .click();
  }
  await a
    .getByRole("combobox", { name: "School event to link" })
    .selectOption("A");
  for (const [label, value] of Object.entries({
    "Permanent school code": "CENTRAL",
    "Registered school name": "Central School",
    "Academic start year": "2025",
    "Link reference": "MAP-UI",
    "Link evidence": "Confirmed school register",
  }))
    await field(label, value);
  await click(a, "Submit school link");
  await a.getByText(/MAP-UI.*PENDING/).waitFor();
  await click(c, "Refresh links");
  await c.getByLabel("Review link MAP-UI").fill("Reviewed school year");
  await checkExplicitDecision(c.getByLabel("Review link MAP-UI"));
  await click(c, "Approve link MAP-UI");
  await c.getByText(/MAP-UI.*ACTIVE/).waitFor();
  await click(a, "Refresh links");
  await a
    .locator('option[value="CENTRAL"]')
    .first()
    .waitFor({ state: "attached" });

  await a.getByText("School profitability by period", { exact: true }).click();
  await a
    .getByRole("combobox", { name: "Profitability event" })
    .selectOption("A");
  await a
    .getByRole("combobox", { name: "Reporting school" })
    .selectOption("CENTRAL");
  await a.getByRole("combobox", { name: "Academic year" }).selectOption("2025");
  await click(a, "Show profitability");
  await a.getByText("Academic year comparison", { exact: true }).waitFor();
  console.log("PASS independently reviewed academic year and school filters");
  await a.getByText(/Event A .*contribution/).waitFor();
  await a.getByText(/Commission detail \(1\)/).click();
  await a.getByText(/Invoice .*BK2 .*REV-UI/).waitFor();
  const file = a.waitForEvent("download");
  await a.getByText("Download profitability workbook").click();
  assert.equal((await file).suggestedFilename(), "school-profit.xlsx");
  console.log(
    "PASS browser school profitability, SKU and agreement drill-down and scoped download",
  );
  const refund = await api("staffA", "refund", {
    invoiceId: sale.invoiceId,
    skuId: "BK2",
    quantity: 1,
    reason: "Return complete",
  });
  await api("admin", "authorize", {}, refund);
  for (const p of [a, c]) {
    await click(p, "Trade");
    await p
      .getByText("School commissions and period close", { exact: true })
      .click();
  }
  await a.getByText("Adjust voucher TRANSFER01", { exact: true }).click();
  await field("Adjustment reference", "UNSENT-CORRECTION");
  await field("Correct total rupees", "9");
  await field("Adjustment bank proof", "UNSENT-PROOF");
  await a
    .getByRole("combobox", { name: "Adjustment type" })
    .selectOption("RECOVERY");
  for (const label of ["Adjustment reference","Received rupees","Adjustment bank proof"])
    assert.equal(await a.getByLabel(label,{exact:true}).inputValue(),"");
  await field("Adjustment reference", "BACK-UI");
  await field("Received rupees", "12");
  await field("Adjustment bank proof", "BACK-UTR");
  await field("Adjustment evidence", "Verified receipt");
  await click(a, "Submit adjustment");
  await adjustment(a, "BACK-UI", "PENDING").waitFor();
  await approveChange("BACK-UI");
  await posted(c, /Recovered .*12\.00.*Net paid .*0\.00/).waitFor();
  console.log("PASS full bank recovery after return");
  await click(a, "Refresh accounting");
  await posted(a, /Recovered .*12\.00.*Net paid .*0\.00/).waitFor();
  const adjust = a.getByText("Adjust voucher TRANSFER01", { exact: true });
  if (
    !(await a.getByLabel("Adjustment reference", { exact: true }).isVisible())
  )
    await adjust.click();
  await field("Adjustment reference", "PROOF-UI");
  await field("Correct total rupees", "12");
  await field("Adjustment bank proof", "FINAL-PROOF");
  await field("Adjustment evidence", "Verified amended transfer proof");
  await click(a, "Submit adjustment");
  await adjustment(a, "PROOF-UI", "PENDING").waitFor();
  const recovery = (page) =>
    page.getByRole("region", { name: "Recovery receipt BACK-UI", exact: true });
  const correct = recovery(a).getByRole("button", {
    name: "Correct receipt BACK-UI",
    exact: true,
  });
  await recovery(a)
    .getByText(/BACK-UI.*12\.00.*BACK-UTR.*Journal #/)
    .waitFor();
  await recovery(a)
    .getByText("Awaiting review of the current adjustment.")
    .waitFor();
  assert.equal(await correct.isDisabled(), true);
  await approveChange("PROOF-UI");
  await posted(c, /Net paid .*0\.00.*FINAL-PROOF.*Journal #/).waitFor();
  console.log("PASS proof correction retains previously verified receipts");
  await click(a, "Refresh accounting");
  await posted(a, /Net paid .*0\.00.*FINAL-PROOF.*Journal #/).waitFor();
  await recovery(a)
    .getByText(/BACK-UI.*12\.00.*BACK-UTR.*Journal #/)
    .waitFor();
  await correct.click();
  const receipt = recovery(a).locator("form");
  assert.equal(
    await receipt.getByLabel("Correct receipt proof").inputValue(),
    "BACK-UTR",
  );
  await receipt.getByLabel("Correction reference").fill("RECEIPT-UI");
  await receipt.getByLabel("Correct receipt rupees").fill("10");
  await receipt.getByLabel("Correct receipt proof").fill("INWARD-UI");
  await receipt
    .getByLabel("Reason for receipt correction")
    .fill("Verified bank credit amount");
  await checkExplicitSubmit(receipt.getByLabel("Reason for receipt correction"));
  await receipt
    .getByRole("button", { name: "Submit receipt correction" })
    .click();
  await adjustment(a, "RECEIPT-UI", "PENDING").waitFor();
  await approveChange("RECEIPT-UI");
  await posted(c, /Recovered .*10\.00.*Net paid .*2\.00.*FINAL-PROOF.*Journal #/).waitFor();
  await recovery(c)
    .getByText(/BACK-UI.*10\.00.*INWARD-UI.*Journal #/)
    .waitFor();
  console.log(
    "PASS recovery receipt correction preserves outgoing proof and reopens remaining recovery",
  );
  const route = await api("admin", "tradeDraft", {
    channel: "ROUTED",
    reference: "ROUTE-UI",
    debtor: "School-A",
    skuId: "BK2",
    quantity: 10,
    unitPaise: 37500,
    costPaise: 32500,
    dueDate: "2027-03-20",
    proof: "delivery1",
    authority: "collector1",
  });
  await api("controller", "tradeConfirm", {}, route);
  for (const page of [a, c]) {
    await click(page, "Economics");
    await page
      .getByText("Trade accounts and school supplies", { exact: true })
      .click();
  }
  const approveMapping = async (ref) => {
    await a.getByText(new RegExp(ref + ".*PENDING")).waitFor();
    await click(c, "Refresh trade links");
    await c
      .getByLabel("Check trade link " + ref)
      .fill("Verified signed evidence");
    await checkExplicitDecision(c.getByLabel("Check trade link " + ref));
    await click(c, "Approve " + ref);
    await c.getByText(new RegExp(ref + ".*ACTIVE")).waitFor();
    await click(a, "Refresh trade links");
    await a.getByText(new RegExp(ref + ".*ACTIVE")).waitFor();
  };
  await a.getByText("Link account School-A", { exact: true }).click();
  await a
    .getByRole("combobox", { name: "Verified school" })
    .selectOption("CENTRAL");
  await field("Assignment reference", "ACCOUNT-UI");
  await field("Assignment evidence", "School agreement checked");
  await click(a, "Request account link");
  await approveMapping("ACCOUNT-UI");
  await a.getByText("Assign invoice ROUTE-UI", { exact: true }).click();
  const invoiceForm = a
    .locator("form")
    .filter({ hasText: "School event and year" });
  await invoiceForm.getByRole("combobox").selectOption("A");
  await invoiceForm.getByLabel("Assignment reference").fill("INVOICE-UI");
  await invoiceForm
    .getByLabel("Assignment evidence")
    .fill("Delivery acknowledged");
  await click(a, "Request invoice assignment");
  await approveMapping("INVOICE-UI");
  await c.getByText(/ROUTED ROUTE-UI .*CENTRAL .*Event A .*2025/).waitFor();
  await c.getByText("School profitability by period", { exact: true }).click();
  await c
    .getByRole("combobox", { name: "Reporting school" })
    .selectOption("CENTRAL");
  const [routedReport] = await Promise.all([
    c.waitForResponse((r) => {
      const url = new URL(r.url());
      return url.pathname.endsWith("/reports/school-profit") &&
        url.searchParams.get("schoolCode") === "CENTRAL";
    }),
    click(c, "Show profitability"),
  ]);
  assert.equal(routedReport.status(), 200);
  assert.ok((await routedReport.json()).entries.some(
    (entry) => entry.channel === "ROUTED" && entry.invoice === "ROUTE-UI",
  ), "Expected routed invoice in CENTRAL report");
  await c
    .getByText(/ROUTED .*Sales .*3,750.00/)
    .first()
    .waitFor();
  const review = c
    .locator("details")
    .filter({
      has: c.locator("summary").filter({ hasText: /^Sales and cost review/ }),
    })
    .last();
  await c.getByText(/^Sales and cost review/).click();
  const total = c.getByRole("heading", { name: /Combined results/ });
  const before = await total.innerText();
  await c.getByLabel("Posting channel").selectOption({ label: "ROUTED" });
  await review.getByText(/ROUTE-UI .*COGS/).waitFor();
  await review.getByText(/^2 of /).waitFor();
  await c.getByLabel("Posting evidence").selectOption("review");
  await review.getByText(/^0 of /).waitFor();
  if ((await total.innerText()) !== before)
    throw Error("Review filters changed contribution");
  console.log("PASS channel and cost evidence filters preserve contribution");
  console.log(
    "PASS school account approval, routed supply assignment and channel profit",
  );
  const lines = [{ skuId: "BK2", quantity: 2 }];
  const po = await api("admin", "purchase", {
    reference: "UIPURCHASE",
    destination: "shop",
    publisher: "P3",
    lines,
    expectedAt: new Date(Date.now() + 86400000).toISOString(),
  });
  const signed = await api("controller", "signPurchase", {}, po);
  const goods = await api(
    "warehouse",
    "acceptGoods",
    { reference: "UIGOODS", lines },
    signed,
  );
  await api(
    "admin",
    "matchInvoice",
    {
      reference: "UIBILL",
      invoiceDate: "2026-12-05",
      lines: [{ ...lines[0], unitPaise: 35000 }],
    },
    goods,
  );
  const reason = "Verified delivery fee";
  const bill = await api("admin", "addCostBill", {
    reference: "UIFEE",
    payee: "Freight agency",
    proof: "UIFREIGHT",
    amountPaise: 1001,
    reason,
  });
  await api("controller", "reviewCostBill", { approve: true, reason }, bill);
  const costDesk = await api("admin", "attributionDesk");
  const plan = await api(
    "admin",
    "proposeCostPlan",
    {
      reference: "UIBASIS",
      basis: "VALUE",
      category: "FREIGHT",
      reason,
      lines: [{ kind: "LANDED", target: costDesk.purchases[0].id }],
    },
    costDesk.sources.find((x) => x.reference === "UIFEE"),
  );
  await api("controller", "reviewCostPlan", { approve: true, reason }, plan);
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await historicalSale(db, "lines");
  await db.end();
  for (const p of [a, c])
    await p
      .getByText("Supplier links and missing costs", { exact: true })
      .click();
  await click(a, "Refresh sale costs");
  async function request(form, reference, button) {
    await form.getByLabel("Cost request reference").fill(reference);
    await form
      .getByLabel("Evidence and reason")
      .fill("Signed supplier delivery");
    await click(a, button);
    await a.getByText(new RegExp(reference + ".*PENDING")).waitFor();
    await click(c, "Refresh sale costs");
    await c.getByLabel("Check cost " + reference).fill("Verified source");
    await checkExplicitDecision(c.getByLabel("Check cost " + reference));
    await click(c, "Approve " + reference);
    await c.getByText(new RegExp(reference + ".*APPROVED")).waitFor();
  }
  await request(
    a.locator("form").filter({ hasText: "Request journal correction" }),
    "UICOST",
    "Request journal correction",
  );
  const select = a.getByLabel("Sale cost line");
  await select.selectOption({
    label: await select
      .locator("option")
      .filter({ hasText: "BK2" })
      .first()
      .textContent(),
  });
  await a.getByLabel("Matched supplier line").selectOption({ index: 1 });
  await request(
    a.locator("form").filter({ hasText: "Matched supplier line" }),
    "UISUPPLY",
    "Request supplier link change",
  );
  console.log(
    "PASS browser independent cost repair and matched purchase review",
  );
  const profit = c.getByText("School profitability by period", { exact: true });
  if (
    !(await c.getByRole("button", { name: "Show profitability" }).isVisible())
  )
    await profit.click();
  await c.getByRole("combobox", { name: "Reporting school" }).selectOption("");
  await c.getByLabel("As of IST").fill("2020-01-01T00:00");
  const asOfResponse = c.waitForResponse((r) =>
    r.url().includes("/reports/school-profit"),
  );
  await click(c, "Show profitability");
  const resp = await asOfResponse;
  if (!resp.ok())
    throw Error(resp.status() + " " + (await resp.text()).slice(0, 200));
  await c.getByText(/As of 2020-01-01/).waitFor();
  await c.getByLabel("As of IST").fill("");
  await c
    .getByRole("combobox", { name: "Reporting school" })
    .selectOption("CENTRAL");
  await click(c, "Show profitability");
  await c.getByText("Supplier cost adjustments", { exact: true }).waitFor();
  await c.getByText("Dated supplier changes", { exact: true }).click();
  await c
    .getByText(/LINK:UISUPPLY/)
    .first()
    .waitFor();
  console.log("PASS dated landed cost entries for sale and return");
  await c.getByText(/^Sales and cost review/).click();
  await c.getByLabel("Posting channel").selectOption({ label: "ROUTED" });
  await c.getByLabel("Posting evidence").selectOption("review");
  console.log("PASS historical IST cutoff and live supplier adjustments");
  await c.getByLabel("Report channel").selectOption("ROUTED");
  await c.getByLabel("Cost completeness").selectOption("COMPLETE");
  await click(c, "Show profitability");
  await c
    .getByText(/ROUTED .*Sales .*3,750.00/)
    .first()
    .waitFor();
  assert.equal(
    await c.getByText("Supplier cost adjustments", { exact: true }).count(),
    0,
  );
  const href = await c
    .getByText("Download profitability workbook")
    .getAttribute("href");
  assert.match(href, /channel=ROUTED/);
  assert.match(href, /completeness=COMPLETE/);
  await c.getByText(/^Sales and cost review/).click();
  await c.getByLabel("Posting channel").selectOption({ label: "ROUTED" });
  await c.getByLabel("Posting evidence").selectOption("review");
  console.log(
    "PASS report-wide routing and evidence filters also scope the download",
  );
  // Simulate a report where the historical invoice lines are unavailable.
  await c.route("**/reports/school-profit?*", async (route) => {
    const response = await route.fetch();
    const report = await response.json();
    report.lines = report.lines.filter((x) => x.invoice !== "ROUTE-UI");
    await route.fulfill({ response, json: report });
  });
  await click(c, "Show profitability");
  await review.getByText(/ROUTE-UI .*Missing cost detail/).waitFor();
  await review.getByText(/^1 of /).waitFor();
  console.log(
    "PASS missing routed cost detail isolated with simulated incomplete report",
  );
  await sell("staffD", "BK2", 2);
  const second = await api("admin", "purchase", {
    reference: "UISECOND",
    destination: "shop",
    publisher: "P8",
    lines,
    expectedAt: new Date(Date.now() + 86400000).toISOString(),
  });
  const received = await api(
    "warehouse",
    "acceptGoods",
    { reference: "UISECONDGR", lines },
    await api("controller", "signPurchase", {}, second),
  );
  await api(
    "admin",
    "matchInvoice",
    {
      reference: "UISECONDBILL",
      invoiceDate: "2026-12-05",
      lines: [{ ...lines[0], unitPaise: 35000 }],
    },
    received,
  );
  await click(a, "Refresh sale costs");
  await select.selectOption({
    label: await select
      .locator("option")
      .filter({ hasText: "BK2 × 2" })
      .first()
      .textContent(),
  });
  await a.getByLabel("Split across purchases").check();
  const split = a.locator("form").filter({ hasText: "Split across purchases" });
  await split.getByLabel(/UIPURCHASE/).fill("1");
  await split.getByLabel(/UISECOND/).fill("1");
  await request(split, "UISPLIT", "Request supplier link change");
  await click(a, "Refresh sale costs");
  await select.selectOption({
    label: await select.locator("option").filter({ hasText: "UISPLIT" }).first().textContent(),
  });
  const destination = a.getByLabel("Matched supplier line");
  assert.equal(await destination.inputValue(), "");
  assert.equal(await destination.evaluate(el => el.validity.valueMissing), true);
  await destination.selectOption({ label: "Remove current link" });
  assert.equal(await destination.inputValue(), "unlink");
  await click(a, "Refresh sale costs");
  await destination.waitFor({ state: "detached" });
  assert.equal(await select.inputValue(), "");
  console.log("PASS split supplier assignment, explicit unlink choice and safe refresh");
  const archive = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await archive.connect();
  try {
    const invoice = await historicalSale(archive, "partial");
    for (const page of [a, c]) {
      await click(page, "Trade");
      await page
        .getByText("Publisher terms and cost history", { exact: true })
        .click();
    }
    await a.getByText(/Recover historical costs · 1/).click();
    const evidence = a.locator("form").filter({ hasText: "Partial evidence" });
    assert.equal(await evidence.getByLabel(/BK3/).getAttribute("min"), "0.01");
    await evidence.getByLabel(/BK3/).fill("240");
    await evidence.getByLabel("Archive reference").fill("UIARCHIVE");
    await evidence.getByLabel("Cost evidence").fill("Verified handover");
    await click(a, "Submit cost allocation");
    await a.getByText(/UIARCHIVE .*Invoice/).waitFor();
    await click(c, "Refresh costs");
    await c.getByText(/Recover historical costs/).click();
    await c
      .getByLabel("Evidence for historical costs")
      .fill("Matched dispatch note");
    await click(c, "Approve historical costs");
    await c.getByText(/UIARCHIVE .*APPROVED/).waitFor();
    await c.getByText(/BK4 .*Delivered 1 .*Moved 0 .*Costed 0/).waitFor();
    await archive.query(
      "with moved as(update stock set units=units-1 where loc='A' and sku='BK4' returning sku) insert into moves(loc,sku,units,held,source) select 'A',sku,-1,0,$1 from moved",
      [invoice],
    );
    const rest = await api("admin", "allocateLegacyCost", {
      invoice,
      source: invoice,
      reference: "UILAST",
      reason,
      lines: [{ sku: "BK4", cost: 15000 }],
    });
    await api(
      "controller",
      "reviewLegacyCost",
      { reason, approve: true },
      rest,
    );
    const repair = await api("admin", "requestSaleCost", {
      source: invoice,
      reason,
      reference: "UIARCHIVEFIX",
    });
    await api(
      "controller",
      "reviewSaleCost",
      { reason, approve: true },
      repair,
    );
    console.log(
      "PASS partial archive allocation, visible evidence gap and separate ledger recovery",
    );
  } finally {
    await archive.end();
  }
} finally {
  await browser.close();
}
