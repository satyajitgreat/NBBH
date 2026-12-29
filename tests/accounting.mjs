import { test, after } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { call } from "../packages/api-client/index.ts";
assert.equal(process.env.APP_ENV, "test");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
after(() => db.end());
const read = async (sql, ...args) => (await db.query(sql, args)).rows[0];
const users = JSON.parse(readFileSync(".local/test/users.json"));
const base = "http://127.0.0.1:4100";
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
const [admin, controller, manager, buyer, warehouse] = await Promise.all(
  ["admin", "controller", "manager", "buyer", "warehouse"].map(session),
);
import Excel from "exceljs";
const debtor = "School-A",
  reason = "Bank reconciliation evidence";
const receipt = (reference, amountPaise, allocations = []) =>
  admin("customerReceipt", {
    debtor,
    reference,
    amountPaise,
    allocations,
    reason,
    proof: "PROOF-" + reference,
  });
const decision = (row, approve = true, user = controller) =>
  user("reviewSettlement", { approve, reason }, row);
const statement = (reference, rows) =>
  admin("importBankStatement", { reference, account: "Shop", rows });
const entry = (reference, amountPaise, rail = "UPI", direction = "IN") => ({
  reference,
  amountPaise,
  rail,
  direction,
  date: "2026-01-02",
});
const bank = async (ref) =>
  (await admin("bankDesk")).items.find((x) => x.reference === ref);

const review = (q, approve = true, user = controller) =>
  user("reviewAccounting", { approve, reason }, q);
const deskRow = async (q) =>
  (await admin("accountingDesk")).items.find((x) => x.id === q.id);
const propose = (school, terms, reference = "FEE-" + school) =>
  admin("proposeCommission", {
    school,
    reference,
    reason,
    starts: "2024-01-01",
    ends: "2099-12-31",
    excluded: [],
    ...terms,
  });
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
      { groupId: "G1", items: [{ skuId, quantity, disposition: "HAND_OVER" }] },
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
test("agreements require distinct administrators, valid terms and no overlapping period", async () => {
  await assert.rejects(manager("accountingDesk"), { status: 403 });
  await assert.rejects(propose("A", { bps: 500, fixedPaise: 1 }), {
    status: 422,
  });
  const q = await propose("A", { fixedPaise: 7500000, additional: ["D"] });
  await assert.rejects(review(q, true, admin), { status: 403 });
  await review(q);
  await assert.rejects(review(await propose("D", { bps: 300 })), {
    code: "AGREEMENT_OVERLAP",
  });
  const duplicate = await propose("A", { bps: 100 }, "DUP-A");
  await assert.rejects(review(duplicate), { code: "AGREEMENT_OVERLAP" });
  await review(duplicate, false);
  await assert.rejects(review(duplicate), { status: 412 });
  await Promise.all([
    sell("staffA", "BK2"),
    sell("school", "BK3"),
    sell("staffD", "BK3"),
  ]);
  assert.equal((await deskRow(q)).commissionPaise, 7500000);
  assert.equal(
    (
      await read(
        "select count(*) n from journal where loc in ('A','D') and debit='Commission'",
      )
    ).n,
    "1",
  );
});
test("5 percent of INR 20 lakh less INR 1 lakh approved returns, excludes notebooks", async () => {
  const q = await propose("B", { bps: 500, excluded: ["BK4"] });
  await review(q);
  await db.query("update products set price=2000000 where sku='BK2'");
  const i = await sell("staffB", "BK2", 100);
  await db.query("update products set price=50000 where sku='BK2'");
  await sell("staffB", "BK4");
  const f = await (
    await session("staffB")
  )("refund", { invoiceId: i.invoiceId, skuId: "BK2", quantity: 5, reason });
  assert.equal((await deskRow(q)).commissionPaise, 10000000);
  await admin("authorize", {}, f);
  const row = await deskRow(q);
  assert.deepEqual(
    [row.eligiblePaise, row.returnedPaise, row.commissionPaise],
    [190000000, 10000000, 9500000],
  );
  assert.equal(
    (await admin("economics")).items.find((x) => x.loc === "B").commission,
    9500000,
  );
});
test("cap is cumulative across multiple sales", async () => {
  const q = await propose("C", { bps: 1000, capPaise: 4000 });
  await review(q);
  await sell("staffC", "BK3", 2);
  assert.equal((await deskRow(q)).commissionPaise, 4000);
  await sell("staffC", "BK4");
  assert.equal((await deskRow(q)).commissionPaise, 4000);
});
test("two statement rows racing for the same journals cannot both match", async () => {
  for (const amount of [1234, 5678])
    await decision(await receipt("REC-" + amount, amount));
  const ids = (await admin("bankDesk")).unmatched
    .filter((x) => x.reference.startsWith("REC-"))
    .map((x) => x.journalId);
  assert.equal(ids.length, 2);
  const route=await admin("mapBankEntries",{reason,account:"Shop",rail:"UPI",journalIds:ids});
  await controller("reviewBankMap",{approve:true,reason},route);
  await statement("BATCH", [
    entry("PAY-A", 6912),
    entry("PAY-B", 6912),
    entry("LESS", 6911),
    entry("OUT", 6912, "BANK", "OUT"),
  ]);
  const settle = (row, journalIds = ids, user = controller) =>
    user("matchSettlement", { reason, journalIds }, row);
  const a = await bank("PAY-A"),
    b = await bank("PAY-B");
  await assert.rejects(settle(a, ids, admin), { status: 403 });
  for (const row of [await bank("LESS"), await bank("OUT")])
    await assert.rejects(settle(row), { code: "SETTLEMENT_MISMATCH" });
  await assert.rejects(settle(a, [ids[0], ids[0]]), {
    code: "SETTLEMENT_MISMATCH",
  });
  const results = await Promise.allSettled([settle(a), settle(b)]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  const winner = results[0].status === "fulfilled" ? a : b;
  assert.deepEqual((await bank(winner.reference)).members, ids.sort());
  await assert.rejects(statement("REUSE", [entry(winner.reference, 6912)]), {
    code: "DUPLICATE_BANK_REFERENCE",
  });
  await statement("SINGLE", [entry("REC-1234", 1234)]);
  assert.equal((await bank("REC-1234")).state, "UNMATCHED");
});
test("close rechecks the ledger, rejects backdating and permits current compensations", async () => {
  const close = (reference, ends = "2023-12-31") =>
    admin("requestPeriodClose", { reason, reference, ends });
  await assert.rejects(close("FUTURE", "2099-01-01"), {
    code: "PERIOD_IN_PROGRESS",
  });
  const q = await close("STALE");
  const insert =
    "insert into journal(loc,source,debit,credit,amount,at) values('shop',$1,'Expense','Accrued',123,$2)";
  await db.query(insert, ["prior", "2023-12-31T18:29:59Z"]);
  await assert.rejects(review(q), { code: "PERIOD_CHANGED" });
  await review(q, false);
  const fresh = await close("CLOSE");
  await assert.rejects(review(fresh, true, admin), { status: 403 });
  await review(fresh);
  await assert.rejects(db.query(insert, ["invalid", "2023-12-31T18:29:59Z"]), {
    code: "P9047",
  });
  await db.query(insert, ["next", "2023-12-31T18:30:00Z"]);
  const j = (await admin("accountingDesk")).expenses.find(
    (x) => x.source === "prior",
  );
  const correction = (reference) =>
    admin("correctExpense", {
      reference,
      reason,
      journalId: j.id,
      replacementPaise: 23,
    });
  const c = await correction("REV-PRIOR"),
    dupe = await correction("REV-AGAIN");
  await assert.rejects(review(c, true, admin), { status: 403 });
  await review({...c,id:c.id.toUpperCase()});
  await assert.rejects(review(dupe), { code: "ALREADY_CORRECTED" });
  assert.equal(
    (
      await read(
        "select amount from journal where source=$1 and credit='Expense' and debit='Accrued'",
        "CORRECT:" + c.id,
      )
    ).amount,
    "100",
  );
  assert.equal(
    (await read("select amount from journal where source='prior'")).amount,
    "123",
  );
  assert.equal((await deskRow(fresh)).entries, "1");
  await assert.rejects(review(await close("OLDER")), { code: "PERIOD_CLOSED" });
});

test("administrator workbook preserves grouped IDs, corrections and return adjustments", async () => {
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  const rows = (name) => wb.getWorksheet(name).getSheetValues().filter(Boolean);
  assert.equal(
    rows("Bank reconciliation")
      .find((r) => r[9] === "MATCHED")[10]
      .split(", ").length,
    2,
  );
  assert.equal(rows("Commission activity").find((r) => r[7] < 0)[8], -5000);
  assert.equal(
    rows("Accounting decisions").find((r) => r[1] === "REV-PRIOR")[22],
    0.23,
  );
  await assert.rejects(manager("excel"), { status: 403 });
});

test("date and location filtered statements tie to source journals and the workbook", async () => {
  const report = (filters, op = "financialBooks") =>
    admin(op, {}, {}, randomUUID(), filters);
  await assert.rejects(manager("financialBooks"), { status: 403 });
  await assert.rejects(manager("financialExcel"), { status: 403 });
  await assert.rejects(report({ start: "2026-01-01", end: "2025-12-31" }), {
    status: 422,
  });
  await assert.rejects(report({ start:"0000-01-01" }), {status:422});
  const locked = await report({ location: "shop", end: "2023-12-31" });
  assert.equal(locked.profit, -123);
  const current = await report({ location: "shop", start: "2024-01-01" });
  assert.equal(current.profit, -23);
  assert.equal(current.accounts.find((x) => x.name === "Expense").opening, 123);
  const filters = { location: "B" };
  const data = await report(filters);
  assert.equal(data.assets, data.liabilities + data.equity);
  assert.equal(data.cashChange, 190020000);
  assert.equal(
    data.accounts.find((x) => x.name === "Commission").closing,
    9500000,
  );
  assert.equal(data.profit, 190020000 - 95 * 35000 - 15000 - 9500000);
  const wb = new Excel.Workbook();
  await wb.xlsx.load(
    Buffer.from(await (await report(filters, "financialExcel")).arrayBuffer()),
  );
  assert.equal(wb.getWorksheet("Journal").rowCount, data.entries.length + 1);
  assert.equal(wb.getWorksheet("Bank book").rowCount, 1);
  assert.equal(wb.getWorksheet("Cash book").rowCount, 4);
  assert.equal(
    wb.getWorksheet("Profit and loss").lastRow.getCell(2).value,
    data.profit / 100,
  );
  const all = await report({});
  assert.equal(all.accounts.find((x) => x.name === "Bank").closing, 6912);
});

test("large opening plus offsetting entries cannot silently lose one paise", async () => {
  const {financialBooks,booksWorkbook} = await import("../dist/apps/api/books.js");
  const {sql} = await import("../dist/apps/api/core.js");
  await db.query("begin");
  try {
    await db.query(`insert into journal(loc,source,debit,credit,amount,at) values
      ('LIMIT','TEST-OPEN','Cash','Opening',9007199254740991,'2024-01-01'),
      ('LIMIT','TEST-IN','Cash','Opening',2,'2024-02-01'),
      ('LIMIT','TEST-OUT','Opening','Cash',2,'2024-02-01')`);
    const filters = {location:"LIMIT",start:"2024-02-01"};
    const books = await financialBooks(sql(db),filters);
    assert.equal(books.cashChange,0);
    const later = await financialBooks(sql(db),{...filters,start:"2024-02-02"});
    assert.equal(later.cashOpening,Number.MAX_SAFE_INTEGER);
    assert.equal(later.entries.length,0);
    assert.equal(books.cashClosing,Number.MAX_SAFE_INTEGER);
    assert.equal(booksWorkbook(books).getWorksheet("Summary").lastRow.getCell(2).value,"90071992547409.91");
    await db.query(`insert into journal(loc,source,debit,credit,amount,at)
      values ('LIMIT','TEST-EXCESS','Cash','Opening',1,'2024-02-02')`);
    await assert.rejects(financialBooks(sql(db),filters),{code:"REPORT_VALUE_LIMIT"});
  } finally {
    await db.query("rollback");
  }
});

test("commission rounding carries residual paise and reversals respect the cap", async () => {
  const due = async (net, bps, fixed = null, cap = null) =>
    Number(
      (
        await read(
          "select commission_due($1,$2,$3,$4) fee",
          net,
          bps,
          fixed,
          cap,
        )
      ).fee,
    );
  assert.equal(await due(5, 1000), 1);
  assert.equal(await due(10, 1000), 1);
  assert.equal(await due(0, null, 7500000), 7500000);
  assert.equal(await due(80000, 1000, null, 4000), 4000);
  assert.equal(await due(20000, 1000, null, 4000), 2000);
});
test("a period lock cannot be bypassed by a stale request or a backdated school agreement", async () => {
  const late = await propose(
    "F",
    { bps: 500, starts: "2023-12-31" },
    "BACKDATE",
  );
  await assert.rejects(review(late), { code: "PERIOD_CLOSED" });
  await review(late, false);
  await assert.rejects(
    db.query("update journal set amount=1 where source='prior'"),
  );
  await assert.rejects(db.query("delete from bank_claims"));
  await assert.rejects(db.query("delete from commission_activity"));
});
