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
  return (op, body = {}, row = {}, key = randomUUID()) =>
    call(op, { base, token, body, id: row.id, version: row.version, key });
}
const [admin, controller, manager, buyer, warehouse] = await Promise.all(
  ["admin", "controller", "manager", "buyer", "warehouse"].map(session),
);
import Excel from "exceljs";
async function cells(result) {
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await result.arrayBuffer()));
  return wb.worksheets[0].getSheetValues().filter(Boolean);
}
const debtor = "School-A",
  reason = "Bank reconciliation evidence";
const line = (skuId, amountPaise) => ({ skuId, amountPaise });
const invoice = async (reference, unitPaise, party = debtor) => {
  const d = await admin("tradeDraft", {
    debtor: party,
    channel: party === debtor ? "ROUTED" : "WHOLESALE",
    authority: "NONE",
    dueDate: "2021-01-01",
    reference,
    proof: reference,
    lines: [{ skuId: "BK1", quantity: 1, unitPaise, costPaise: 7000 }],
  });
  return controller("tradeConfirm", {}, d);
};
const split = (row, amountPaise) => ({ invoiceId: row.id, amountPaise });
const receipt = (reference, amountPaise, allocations = []) =>
  admin("customerReceipt", {
    debtor,
    reference,
    amountPaise,
    allocations,
    reason,
    proof: "PROOF-" + reference,
  });
const apply = (row, reference, allocations) =>
  admin("applyCustomerBalance", { reference, reason, allocations }, row);
const note = (row, reference, amount) =>
  admin(
    "customerCreditNote",
    {
      reference,
      proof: "ADJ-" + reference,
      reason,
      lines: [line("BK1", amount)],
    },
    row,
  );
const decision = (row, approve = true, user = controller) =>
  user("reviewSettlement", { approve, reason }, row);
const desk = async (row) =>
  (await admin("settlementDesk")).items.find((x) => x.id === row.id);
const live = async (row) =>
  (await admin("tradeList")).items.find((x) => x.id === row.id);
const debt = async () =>
  Number(
    (
      await read(
        "select sum(outstanding) n from exposure where confirmed_by is not null and debtor=$1",
        debtor,
      )
    ).n,
  );
let a, b, c, other;
const evidence = (reference) => ({
  reference,
  proof: "E-" + reference,
  reason,
});
const approve = (row, approve = true) =>
  controller("reviewCustomerAction", { approve, reason }, row);
const action = async (row) =>
  (await admin("customerActions")).items.find((x) => x.id === row.id);
const reverse = async (row, ref) =>
  admin("requestSettlementReversal", evidence(ref), await desk(row));
const refund = async (row, ref, amountPaise) =>
  admin(
    "requestDisbursement",
    { ...evidence(ref), amountPaise },
    await desk(row),
  );
const finish = (row, reference, paid = true, key = randomUUID()) =>
  admin("finishCustomerRefund", { reference, reason, paid }, row, key);
const receive = async (row, reference, lines) =>
  admin(
    "receiveCustomerReturn",
    { ...evidence(reference), lines },
    await live(row),
  );
const item = (skuId, quantity = 1, damaged = 0) => ({
  skuId,
  quantity,
  damaged,
});
const units = async (loc, sku = "BK1") =>
  Number(
    (await read("select units from stock where loc=$1 and sku=$2", loc, sku))
      ?.units ?? 0,
  );
const party = "Bookseller-A";
const policy = (reference, effective, allowException) =>
  admin("proposeReturnPolicy", {
    reference,
    effective,
    days: 2,
    allowException,
    debtor: party,
    reason,
  });
const review = (p) =>
  controller("reviewReturnPolicy", { approve: true, reason }, p);
const replacement = (reference, skuId, quantity, unitPaise) => ({
  reference,
  proof: "POD-" + reference,
  dueDate: "2030-05-04",
  lines: [{ skuId, quantity, unitPaise }],
});
let sale;
test("policy needs independent review, excludes expired invoices and preserves agreed windows", async () => {
  sale = await invoice("SALE", 10000, party);
  await db.query("update trade set at=now()-interval '10 days' where id=$1", [
    sale.id,
  ]);
  const p = await policy("STANDARD", "2020-01-01", false);
  await assert.rejects(
    admin("reviewReturnPolicy", { approve: true, reason }, p),
    { status: 403 },
  );
  await review(p);
  await assert.rejects(review(await policy("COPY", "2020-01-01", true)), {
    code: "DUPLICATE_EFFECTIVE_DATE",
  });
  await assert.rejects(receive(sale, "CLOSED", [item("BK1")]), {
    code: "RETURN_WINDOW_CLOSED",
  });
  await review(await policy("FLEX", "2021-01-01", true));
  await assert.rejects(receive(sale, "NEEDS-REASON", [item("BK1")]), {
    code: "EXCEPTION_REASON_REQUIRED",
  });
  await review(await policy("FUTURE", "2099-01-01", false));
  const pay = await admin("customerReceipt", {
    ...evidence("ORIGINAL"),
    debtor: party,
    amountPaise: 10000,
    allocations: [split(sale, 10000)],
  });
  await decision(pay);
});
const exchange = async (row, ref, next) =>
  admin(
    "receiveCustomerReturn",
    {
      ...evidence(ref),
      exception: "School term delayed",
      lines: [item("BK1")],
      replacement: next,
    },
    await live(row),
  );
test("exchange stock failure rolls back credit, receipt and bill, higher price posts only the difference", async () => {
  const unavailable = await exchange(
    sale,
    "EX-A",
    replacement("NEW-A", "BK5", 2, 12000),
  );
  const before = await units("shop");
  await assert.rejects(approve(unavailable), { code: "STOCK_CONFLICT" });
  assert.equal(await units("shop"), before);
  assert.equal((await action(unavailable)).state, "PENDING");
  assert.equal(
    await read("select id from trade where reference='NEW-A'"),
    undefined,
  );
  await approve(unavailable, false);
  const request = await exchange(
    sale,
    "EX-B",
    replacement("NEW-B", "BK5", 1, 12000),
  );
  assert.equal((await action(request)).policy, "FLEX");
  await approve(request);
  const status = await action(request);
  assert.equal(status.appliedPaise, 10000);
  assert.equal(
    Number(
      (await read("select outstanding from exposure where reference='NEW-B'"))
        .outstanding,
    ),
    2000,
  );
  assert.equal(await units("shop", "BK5"), 0);
  assert.equal(await units("shop"), 2);
  const application = (await admin("settlementDesk")).items.find(
    (d) => d.source === status.creditNote,
  );
  await assert.rejects(reverse(application, "UNSAFE"), {
    code: "EXCHANGE_LINKED",
  });
  await assert.rejects(approve(request), { status: 412 });
});
test("lower priced replacement retains only the unused balance", async () => {
  const x = await invoice("SALE2", 10000, party);
  await decision(
    await admin("customerReceipt", {
      ...evidence("SECOND"),
      debtor: party,
      amountPaise: 10000,
      allocations: [split(x, 10000)],
    }),
  );
  const req = await exchange(x, "EX-C", replacement("NEW-C", "BK1", 1, 7600));
  await approve(req);
  const row = await action(req);
  assert.equal(row.appliedPaise, 7600);
  assert.equal(
    (await admin("settlementDesk")).items.find(
      (d) => d.reference === row.creditNote,
    ).remainingPaise,
    2400,
  );
});
const statement = (reference, rows) =>
  admin("importBankStatement", { reference, account: "Shop", rows });
const entry = (reference, amountPaise, rail = "UPI", direction = "IN") => ({
  reference,
  amountPaise,
  rail,
  direction,
  date: "2026-01-02",
});
async function assign(rail,...references){
const journalIds=(await admin("bankDesk")).unmatched.filter(x=>references.includes(x.reference)).map(x=>x.journalId);
const request=await admin("mapBankEntries",{reason,account:"Shop",rail,journalIds});
await controller("reviewBankMap",{approve:true,reason},request);
}
const bank = async (ref) =>
  (await admin("bankDesk")).items.find((x) => x.reference === ref);
const match = (row, who = controller) =>
  who(
    "reviewBankRow",
    { reason, approve: true, journalId: row.candidates[0] ?? "1" },
    row,
  );
test("statement import is atomic, case insensitive and enforces exact independent matches", async () => {
  await assert.rejects(
    statement("BAD", [entry("Same", 100), entry("SAME", 100)]),
    { code: "DUPLICATE_BANK_REFERENCE" },
  );
  const rows = [
    entry("original", 10000, "BANK"),
    entry("OTHER", 10000),
    entry("SECOND", 9999),
  ];
  await assign("BANK","ORIGINAL");await assign("UPI","SECOND");
  await statement("DAY-1", rows);
  await assert.rejects(statement("DAY-2", rows), {
    code: "DUPLICATE_BANK_REFERENCE",
  });
  const row = await bank("ORIGINAL");
  assert.equal(row.state, "SUGGESTED");
  await assert.rejects(match(row, admin), { status: 403 });
  await assert.rejects(match(row, warehouse), { status: 403 });
  await assert.rejects(match(await bank("OTHER")), {
    code: "BANK_MATCH_REQUIRED",
  });
  await assert.rejects(match(await bank("SECOND")), {
    code: "BANK_MATCH_REQUIRED",
  });
  const before = await read("select count(*) n from journal");
  await match(row);
  await assert.rejects(match(row), { status: 412 });
  assert.deepEqual(await read("select count(*) n from journal"), before);
  const bad = await bank("SECOND");
  await controller("reviewBankRow", { approve: false, reason }, bad);
  await statement("FIX", [entry("SECOND", 10000)]);
  assert.equal(
    (await admin("bankDesk")).items.find((r) => r.batch === "FIX").state,
    "SUGGESTED",
  );
});
test("UPI reversal waits for linked original and reviewed compensating journal", async () => {
  const p = await decision(await receipt("UTR-1", 5000));
  await statement("UPI-1", [
    entry("UTR-1", 5000),
    { ...entry("UTR-REV", 5000, "UPI", "OUT"), reversalOf: "utr-1" },
  ]);
  await assert.rejects(match(await bank("UTR-REV")), {
    code: "BANK_MATCH_REQUIRED",
  });
  await approve(await reverse(p, "UTR-REV"));
  await assign("UPI","UTR-1","UTR-REV");
  assert.equal((await bank("UTR-REV")).state, "UNMATCHED");
  await match(await bank("UTR-1"));
  const r = await bank("UTR-REV");
  const race = await Promise.allSettled([match(r), match(r)]);
  assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal((await bank("UTR-REV")).state, "MATCHED");
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  assert.equal(
    wb
      .getWorksheet("Bank reconciliation")
      .getSheetValues()
      .find((r) => r?.[5] === "UTR-REV")[9],
    "MATCHED",
  );
  assert.equal(
    wb
      .getWorksheet("Exchanges")
      .getSheetValues()
      .find((r) => r?.[1] === "EX-B")[8],
    100,
  );
});
test("two bank entries with identical reference, direction and amount stay ambiguous", async () => {
  const advance = await decision(await receipt("ADV-A", 5000));
  const request = await approve(await refund(advance, "BANK-RETURN", 5000));
  await finish(request, "SHARED-REF");
  const supplier = await admin("supplierEntry", {
    kind: "ADVANCE",
    publisher: "P31",
    reference: "SHARED-REF",
    amountPaise: 5000,
    reason,
  });
  await controller(
    "supplierDecision",
    { approve: true, verified: true, reason },
    supplier,
  );
  await assign("BANK","SHARED-REF");
  await statement("CHECK-DUP", [entry("SHARED-REF", 5000, "BANK", "OUT")]);
  const row = await bank("SHARED-REF");
  assert.equal(row.state, "AMBIGUOUS");
  assert.equal(row.candidates.length, 2);
  await assert.rejects(match(row), { code: "BANK_MATCH_REQUIRED" });
  assert.equal((await bank("SHARED-REF")).state, "AMBIGUOUS");
});
test("unpaid exchange allocates nothing twice and a late policy change leaves intake terms intact", async () => {
  const x = await invoice("UNPAID", 9000, party);
  const r = await exchange(
    x,
    "EX-UNPAID",
    replacement("NEW-U", "BK1", 1, 11000),
  );
  await review(await policy("UPDATED", "2022-01-01", false));
  await approve(r);
  const stored = await action(r);
  assert.equal(stored.policy, "FLEX");
  assert.equal(stored.appliedPaise, 0);
  assert.equal(Number((await live(x)).outstanding), 0);
  assert.equal(
    Number(
      (await read("select outstanding from exposure where reference='NEW-U'"))
        .outstanding,
    ),
    11000,
  );
});
test("concurrent imports cannot add duplicate bank references and failed batches leave no rows", async () => {
  const rows = [entry("CONCURRENT", 10000)];
  const outcomes = await Promise.allSettled([
    statement("RACE-A", rows),
    statement("RACE-B", rows),
  ]);
  assert.equal(outcomes.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(
    outcomes.find((x) => x.status === "rejected").reason.code,
    "DUPLICATE_BANK_REFERENCE",
  );
  await assert.rejects(
    statement("INVALID", [
      entry("FIRST-ROW", 5000),
      { ...entry("BAD-REV", 5000), reversalOf: "CONCURRENT" },
    ]),
    { code: "INVALID_REVERSAL" },
  );
  assert.equal(await bank("FIRST-ROW"), undefined);
});
