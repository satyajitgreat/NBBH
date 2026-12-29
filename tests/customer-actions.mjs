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
    call(op, { base, token, body, id: row.id, version: row.version, key, query:row.query });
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
let original, credit;
test("inspection uses net unit allocation, separates damaged copies and blocks duplicate compensation", async () => {
  const draft = await admin("tradeDraft", {
    debtor: "Bookseller-A",
    channel: "WHOLESALE",
    reference: "WHO-RETURN",
    proof: "POD",
    authority: "NONE",
    dueDate: "2020-01-01",
    lines: [
      { skuId: "BK1", quantity: 2, unitPaise: 9000, costPaise: 7000 },
      { skuId: "BK5", quantity: 1, unitPaise: 9500, costPaise: 7000 },
    ],
  });
  original = await controller("tradeConfirm", {}, draft);
  await decision(await note(original, "DISCOUNT", 1001));
  const pay = await admin("customerReceipt", {
    ...evidence("BANK-PAID"),
    debtor: "Bookseller-A",
    amountPaise: 26499,
    allocations: [split(original, 26499)],
  });
  await decision(pay);
  await assert.rejects(receive(original, "BAD", [item("BK1", 3)]), {
    code: "INVALID_RETURN_QUANTITY",
  });
  const r = await receive(original, "RMA", [item("BK1"), item("BK5", 1, 1)]);
  assert.equal((await action(r)).amountPaise, 17999);
  assert.equal(await units("shop"), 0);
  await assert.rejects(
    admin("reviewCustomerAction", { approve: true, reason }, r),
    { status: 403 },
  );
  await assert.rejects(receive(original, "DUP", [item("BK1")]), {
    code: "INSPECTION_PENDING",
  });
  const key = randomUUID(),
    send = () =>
      controller("reviewCustomerAction", { approve: true, reason }, r, key);
  await Promise.all([send(), send()]);
  assert.equal(await units("shop"), 1);
  assert.equal(await units("shop", "BK5"), 0);
  assert.equal(await units("shop#inspection", "BK5"), 1);
  const ref = (await action(r)).creditNote;
  credit = (await admin("settlementDesk")).items.find(
    (x) => x.reference === ref,
  );
  assert.equal(credit.remainingPaise, 17999);
  for (const lang of ["en","hi","bn"]) {
    const rows = await cells(await admin("settlementExcel", {}, {...credit,query:{lang}}));
    assert.ok(rows.some(row=>row[2]==="RMA"));
    assert.ok(!JSON.stringify(rows).includes("Commercial adjustment only"));
  }
  await assert.rejects(reverse(credit, "BAD-UNDO"), {
    code: "PHYSICAL_RETURN_LINKED",
  });
  await assert.rejects(reverse(pay, "BAD-BANK"), {
    code: "CREDIT_NOTE_LINKED",
  });
  await assert.rejects(
    admin(
      "receiveCustomerReturn",
      { ...evidence("DUP2"), proof: "e-rma", lines: [item("BK1")] },
      await live(original),
    ),
    { code: "DUPLICATE_RETURN_EVIDENCE" },
  );
  const last = await receive(original, "RMA2", [item("BK1")]);
  assert.equal((await action(last)).amountPaise, 8500);
  await approve(last);
  await assert.rejects(receive(original, "OVER", [item("BK1")]), {
    code: "INVALID_RETURN_QUANTITY",
  });
  assert.equal(await units("shop"), 2);
});
test("refund authorization reserves funds, races, cancellation and payment retry are safe", async () => {
  const left = await refund(credit, "PAY-A", 14000),
    right = await refund(credit, "PAY-B", 14000);
  const results = await Promise.allSettled([approve(left), approve(right)]);
  const i = results.findIndex((x) => x.status === "fulfilled");
  assert.ok(i >= 0);
  assert.equal(results[1 - i].reason.code, "INSUFFICIENT_BALANCE");
  await approve([left, right][1 - i], false);
  const auth = results[i].value;
  assert.equal((await desk(credit)).remainingPaise, 3999);
  await assert.rejects(refund(credit, "TOO-MUCH", 4000), {
    code: "INSUFFICIENT_BALANCE",
  });
  await assert.rejects(finish(auth, "bank-paid"), { status: 409 });
  const key = randomUUID();
  const upper = { ...auth, id: auth.id.toUpperCase() };
  await Promise.all([
    finish(upper, "PAYOUT-1", true, key),
    finish(upper, "PAYOUT-1", true, key),
  ]);
  assert.equal((await action(auth)).state, "PAID");
  assert.equal(
    (
      await read(
        "select count(*) n from journal where source=$1 and credit='Bank'",
        auth.id,
      )
    ).n,
    "1",
  );
  const getStatement=()=>admin("partyStatement",{}, {query:{kind:"CUSTOMER",code:credit.debtor}});
  const before=await getStatement();
  assert.equal(before.closing,before.expected);
  assert.equal(before.closing,-12499); // The two returns less the paid disbursement.
  const unused = await approve(await refund(credit, "PAY-C", 3999));
  const reserved=await getStatement();
  assert.equal(reserved.closing,before.closing);
  assert.equal(reserved.expected,reserved.closing);
  await finish(unused, "CANCELLED", false);
  assert.equal((await desk(credit)).remainingPaise, 3999);
});
test("reverse allocations before receipts, restore invoice debt and retain compensating journal history", async () => {
  const a = await invoice("DIRECT", 20000);
  await assert.rejects(receive(a, "PHYSICAL", [item("BK1")]), {
    code: "PHYSICAL_INVOICE_REQUIRED",
  });
  const p = await decision(await receipt("PAYMENT", 15000, [split(a, 5000)]));
  const usage = await decision(await apply(p, "USE", [split(a, 6000)]));
  await assert.rejects(reverse(p, "UNSAFE"), { code: "BALANCE_ALREADY_USED" });
  await approve(await reverse(usage, "UNDO-USE"));
  assert.equal((await desk(p)).remainingPaise, 10000);
  const rev = await reverse(p, "UNDO-PAYMENT");
  await approve(rev);
  assert.equal((await desk(p)).state, "REVERSED");
  assert.equal(Number((await live(a)).outstanding), 20000);
  assert.equal(
    (await read("select count(*) n from journal where source=$1", rev.id)).n,
    "2",
  );
  await assert.rejects(reverse(p, "DUP-REV"), {
    code: "POSTED_DOCUMENT_REQUIRED",
  });
  await assert.rejects(admin("settlementExcel", {}, p), { status: 404 });
  const cn = await decision(await note(await live(a), "ADJ", 20000));
  const commercial = await cells(await admin("settlementExcel", {}, cn));
  assert.ok(JSON.stringify(commercial).includes("Commercial adjustment only"));
  await approve(await reverse(cn, "UNDO-ADJ"));
  assert.equal(Number((await live(a)).outstanding), 20000);
  await decision(await note(await live(a), "REVISED", 1000));
  const workbook = new Excel.Workbook();
  await workbook.xlsx.load(
    Buffer.from(await (await admin("excel")).arrayBuffer()),
  );
  assert.equal(
    workbook
      .getWorksheet("Customer returns")
      .getSheetValues()
      .filter((r) => r?.[2] === "RMA").length,
    2,
  );
  assert.equal(
    workbook
      .getWorksheet("Party statements")
      .getSheetValues()
      .filter((r) => r?.[1] === debtor)
      .at(-1)[8],
    190,
  );
});
test("refund from unapplied bank receipt blocks reversals and competing application", async () => {
  const advance = await decision(await receipt("EXCESS", 10000));
  const a = await invoice("DEBT", 10000);
  const pending = await apply(advance, "WAITING", [split(a, 7000)]);
  const auth = await approve(await refund(advance, "HOLD", 6000));
  await assert.rejects(decision(pending), { code: "INSUFFICIENT_BALANCE" });
  await decision(pending, false);
  await assert.rejects(reverse(advance, "BLOCK"), {
    code: "BALANCE_ALREADY_USED",
  });
  await finish(auth, "TRANSFER-2");
  assert.equal((await desk(advance)).remainingPaise, 4000);
  await approve(await refund(advance, "RESERVED", 1000));
});

test("a replacement invoice uses the approved return credit only once and leaves the price difference", async () => {
  const prior = await action(
    (await admin("customerActions")).items.find((x) => x.reference === "RMA2"),
  );
  const available = (await admin("settlementDesk")).items.find(
    (d) => d.reference === prior.creditNote,
  );
  const replacement = await invoice("REPLACEMENT", 10000, "Bookseller-A");
  await decision(
    await apply(available, "EXCHANGE", [split(replacement, 8500)]),
  );
  assert.equal(Number((await live(replacement)).outstanding), 1500);
  await assert.rejects(refund(available, "PAID-TWICE", 1), {
    code: "INSUFFICIENT_BALANCE",
  });
  assert.equal(await units("shop"), 1);
});
test("decline and stale inspection preserve stock, approval reduces unpaid debt without creating spendable credit", async () => {
  const sale = await invoice("INSPECT", 12000, "Bookseller-A");
  const r = await receive(sale, "INITIAL", [item("BK1")]);
  await assert.rejects(warehouse("customerActions"), { status: 403 });
  await decision(await note(sale, "LATE-DISCOUNT", 2000));
  await assert.rejects(approve(r), { code: "STALE_RETURN" });
  await approve(r, false);
  assert.equal(await units("shop"), 0);
  const valid = await receive(sale, "RECOUNT", [item("BK1")]);
  await approve(valid);
  assert.equal(Number((await live(sale)).outstanding), 0);
  const ref = (await action(valid)).creditNote;
  const d = (await admin("settlementDesk")).items.find(
    (x) => x.reference === ref,
  );
  assert.equal(d.amountPaise, 10000);
  assert.equal(d.remainingPaise, 0);
  assert.equal(await units("shop"), 1);
  await assert.rejects(refund(d, "UNPAID-REFUND", 1), {
    code: "INSUFFICIENT_BALANCE",
  });
});
test("two approvals cannot reverse the same settlement twice", async () => {
  const p = await decision(await receipt("MISTAKE", 499));
  const one = await reverse(p, "FIX-A"),
    two = await reverse(p, "FIX-B");
  await assert.rejects(
    admin("reviewCustomerAction", { approve: true, reason }, one),
    { code: "INDEPENDENT_REVIEW" },
  );
  const results = await Promise.allSettled([approve(one), approve(two)]);
  const loser = results.findIndex((x) => x.status === "rejected");
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(results[loser].reason.code, "POSTED_DOCUMENT_REQUIRED");
  await approve([one, two][loser], false);
  assert.equal((await desk(p)).state, "REVERSED");
  await assert.rejects(
    db.query("delete from action_reviews where action_id=$1", [one.id]),
  );
});

test("a reversal above the debtor ceiling rolls back and may be retried after payment", async () => {
  const bill = await invoice("CAPPED", 10000);
  const p = await decision(
    await receipt("CAP-COLLECT", 10000, [split(bill, 10000)]),
  );
  const rev = await reverse(p, "RESTORE-DEBT");
  const available =
    Number(
      (await read("select credit_limit from debtors where id=$1", debtor))
        .credit_limit,
    ) - (await debt());
  const later = await invoice("TAKE-CREDIT", available);
  await assert.rejects(approve(rev), { code: "CREDIT_LIMIT" });
  assert.equal((await action(rev)).state, "PENDING");
  assert.equal((await desk(p)).state, "POSTED");
  assert.equal(Number((await live(bill)).outstanding), 0);
  assert.equal(
    (await read("select count(*) n from journal where source=$1", rev.id)).n,
    "0",
  );
  await decision(await receipt("ROOM", available, [split(later, available)]));
  await approve(rev);
  assert.equal(Number((await live(bill)).outstanding), 10000);
});
test("refund and balance allocation approvals compete on the same source", async () => {
  const a = await invoice("ALLOCATE-OR-PAY", 10000);
  const p = await decision(await receipt("CHOOSE-ONE", 10000));
  const r = await refund(p, "CHOOSE-REFUND", 10000);
  const allocation = await apply(p, "CHOOSE-OFFSET", [split(a, 10000)]);
  const result = await Promise.allSettled([approve(r), decision(allocation)]);
  assert.equal(result.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(
    result.find((x) => x.status === "rejected").reason.code,
    "INSUFFICIENT_BALANCE",
  );
  assert.equal((await desk(p)).remainingPaise, 0);
  if (result[0].status === "fulfilled") {
    await decision(allocation, false);
    await finish(result[0].value, "UNTRANSFERRED", false);
  } else {
    await approve(r, false);
    await approve(await reverse(allocation, "UNDO-CHOICE"));
  }
  assert.equal((await desk(p)).remainingPaise, 10000);
  assert.equal(Number((await live(a)).outstanding), 10000);
});

test("refunds, reversals and allocations require the exact original posting", async () => {
  const { sql } = await import("../dist/apps/api/core.js");
  const { customerActions } = await import("../dist/apps/api/customerActions.js");
  const { settlements } = await import("../dist/apps/api/settlements.js");
  const ctx = sql(db);
  const actor = { uid: "admin" };
  const id = randomUUID();
  const mismatch = { code: "SETTLEMENT_JOURNAL_MISMATCH" };
  await db.query("begin");
  try {
    await db.query(`insert into customer_documents(id,kind,debtor,reference,proof,reason,maker,amount)
      values($1,'RECEIPT',$2,'LEGACY-CHECK','SLIP','Archived receipt','admin',1000)`, [id, debtor]);
    await db.query(`insert into customer_reviews(document_id,reviewer,approved,reason)
      values($1,'controller',true,'Legacy approval')`, [id]);
    const request = () => customerActions(ctx, "requestDisbursement", actor,
      { ...evidence("CHECK-REFUND"), amountPaise: 100 }, id, 2);
    await assert.rejects(request(), mismatch);
    await assert.rejects(customerActions(ctx, "requestSettlementReversal", actor,
      evidence("CHECK-UNDO"), id, 2), mismatch);
    const bill = await read("select id from trade where debtor=$1 and confirmed_by is not null limit 1", debtor);
    await assert.rejects(settlements(ctx, "applyCustomerBalance", actor,
      { reference: "CHECK-APPLY", reason, allocations: [split(bill, 100)] }, id, 2), mismatch);
    await db.query("savepoint journal_check");
    await ctx.post("trade/" + debtor, id, "Bank", "CustomerFunds", 999);
    await assert.rejects(request(), mismatch);
    await db.query("rollback to journal_check");
    await ctx.post("trade/" + debtor, id, "Bank", "CustomerFunds", 1000);
    const pending = await request();
    await ctx.post("trade/" + debtor, id, "Bank", "Receivable", 1);
    await assert.rejects(customerActions(ctx, "reviewCustomerAction", {uid:"controller"},
      {approve:true, reason}, pending.id, pending.version), mismatch);
    assert.equal((await read("select state from customer_action_status where id=$1",pending.id)).state,"PENDING");
  } finally {
    await db.query("rollback");
  }
});
