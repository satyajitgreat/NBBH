import { checkBankClearance } from "./bank-clearance.mjs";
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
const open = async (ref) =>
  (await admin("bankDesk")).unmatched.find((x) => x.reference === ref);
const route = async (ref, account = "Shop", rail = "UPI") => {
  const journal = await open(ref);
  const draft = await admin("mapBankEntries", {
    reason,
    account,
    rail,
    journalIds: [journal.journalId],
  });
  await controller("reviewBankMap", { reason, approve: true }, draft);
  return (await open(ref)).journalId;
};
const deposit = async (ref, n) => {
  await decision(await receipt(ref, n));
  return route(ref);
};
const split = (
  row,
  values,
  feePaise = 0,
  key = randomUUID(),
  who = controller,
) =>
  who(
    "splitBankMatch",
    {
      reason,
      feePaise,
      portions: values.map(([journalId, amountPaise]) => ({
        journalId,
        amountPaise,
      })),
    },
    row,
    key,
  );
const review = (row, approve = true, who = controller, key = randomUUID()) =>
  who("reviewBankChange", { reason, approve }, row, key);
const undo = (row, reference) =>
  admin("undoBankMatch", { reference, reason }, row);
const correction = (j, reference, account = "Fixed") =>
  admin(
    "correctBankMap",
    { reference, account, rail: "BANK", reason },
    { id: j.journalId, version: j.revision },
  );
const fee = async () =>
  Number(
    (
      await read(
        "select coalesce(sum(case when debit='BankFees' then amount else -amount end),0) n from journal where debit='BankFees' or credit='BankFees'",
      )
    ).n,
  );
test("Bank inputs reject oversized journal IDs and unrepresentable evidence before posting", async () => {
  const fields = { reason, account: "Shop", rail: "BANK" };
  for (const journalId of ["9223372036854775808", "9999999999999999999"]) {
    await assert.rejects(admin("mapBankEntries", {...fields, journalIds:[journalId]}),
      {status:422, code:"INVALID_INPUT"});
  }
  await assert.rejects(admin("mapBankEntries", {...fields, journalIds:["9223372036854775807"]}),
    {code:"BANK_ROUTE_CONFLICT"});
  for (const bad of ["x\u0000y", "x\ud800y", "x\udc00y"]) {
    await assert.rejects(admin("mapBankEntries", {...fields, reason:bad, journalIds:["1"]}),
      {status:422, code:"INVALID_INPUT"});
  }
  await assert.rejects(admin("supplierBank", {}, {}, randomUUID(), {q:"bad\u0000search"}),
    {status:422, code:"INVALID_INPUT"});
  await admin("supplierBank", {}, {}, randomUUID(), {q:"\ud83d\udcd6"});
});
test("invalid or future IST value dates reject the entire bank batch", async () => {
  for (const date of ["0000-01-01", "9999-12-31"]) {
    await assert.rejects(statement("BAD-DATE", [entry("FIRST", 100), {...entry("LAST", 200), date}]), {status:422});
    assert.equal(await bank("FIRST"), undefined);
    assert.equal(await read("select id from bank_batches where reference='BAD-DATE'"),undefined);
  }
});
test("split one receipt across two statements, including a second journal and fees", async () => {
  const j = await deposit("BIG", 10000),
    k = await deposit("SMALL", 1000);
  await statement("SPLIT", [entry("PART-A", 3900), entry("PART-B", 7000)]);
  const a = await bank("PART-A"),
    key = randomUUID();
  await assert.rejects(split(a, [[j, 4000]], 100, key, admin), { status: 403 });
  await assert.rejects(
    split(
      a,
      [
        [j, 2000],
        [j, 2000],
      ],
      100,
    ),
    { status: 422 },
  );
  await assert.rejects(split(a, [[j, 3999]], 100), {
    code: "SETTLEMENT_MISMATCH",
  });
  await split(a, [[j, 4000]], 100, key);
  await split(a, [[j, 4000]], 100, key);
  const rem = await open("BIG");
  assert.equal(rem.amountPaise, 6000);
  assert.equal(rem.grossPaise, 10000);
  checkBankClearance(1, 2);
  await assert.rejects(correction(rem, "BLOCK"), { code: "BANK_ROUTE_IN_USE" });
  await assert.rejects(split(await bank("PART-B"), [[j, 7000]]), {
    code: "SETTLEMENT_MISMATCH",
  });
  await split(await bank("PART-B"), [
    [j, 6000],
    [k, 1000],
  ]);
  assert.equal(await open("BIG"), undefined);
  assert.equal(await fee(), 100);
  checkBankClearance(0, 0);
});
test("independent undo posts fee compensation once and releases just the selected portion", async () => {
  const a = await bank("PART-A");
  const q = await undo(a, "UNDO-A"),
    other = await undo(a, "UNDO-A2");
  await assert.rejects(review(q, true, admin), { status: 403 });
  const key = randomUUID();
  await review(q, true, controller, key);
  await review(q, true, controller, key);
  await assert.rejects(review(other), { status: 412 });
  assert.equal((await bank("PART-A")).state, "REVERSED");
  assert.equal(await fee(), 0);
  const rem = await open("BIG");
  assert.equal(rem.amountPaise, 4000);
  await statement("REPLACED", [entry("PART-A", 4000)]);
  const r = (await admin("bankDesk")).items.find((x) => x.batch === "REPLACED");
  await split(r, [[rem.journalId, 4000]]);
  assert.equal(await open("BIG"), undefined);
  assert.equal((await bank("PART-B")).state, "MATCHED");
});
test("only a free journal can change account and rail, and old approval requests go stale", async () => {
  await deposit("ROUTE", 3300);
  const j = await open("ROUTE");
  const q = await correction(j, "ROUTE-1"),
    other = await correction(j, "ROUTE-2", "Old");
  await assert.rejects(review(q, true, manager), { status: 403 });
  await assert.rejects(review(q, true, admin), { status: 403 });
  await review(q);
  await assert.rejects(review(other), { status: 412 });
  await review(other, false);
  const now = await open("ROUTE");
  assert.deepEqual([now.account, now.rail, now.revision], ["FIXED", "BANK", 2]);
  await statement("OLD", [entry("ROUTE", 3300)]);
  assert.equal((await bank("ROUTE")).state, "UNMATCHED");
  await admin("importBankStatement", {
    account: "Fixed",
    reference: "NEW",
    rows: [entry("ROUTE", 3300, "BANK")],
  });
  const target = (await admin("bankDesk")).items.find((x) => x.batch === "NEW");
  assert.equal(target.state, "SUGGESTED");
  await controller(
    "reviewBankRow",
    { reason, approve: true, journalId: j.journalId },
    target,
  );
  await assert.rejects(correction(now, "USED"), { status: 412 });
});
test("concurrent portions cannot overspend the same journal", async () => {
  const j = await deposit("RACE", 8000);
  await statement("RACES", [entry("RACE-A", 5000), entry("RACE-B", 5000)]);
  const rows = await Promise.all(["RACE-A", "RACE-B"].map(bank));
  const results = await Promise.allSettled(
    rows.map((r) => split(r, [[j, 5000]])),
  );
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal((await open("RACE")).amountPaise, 3000);
});
test("merchant reversals require the compensating book entry and exact fee refund confirmation", async () => {
  for (const refund of [60, 0, 100]) {
    const ref = "SALE-" + refund,
      net = "NET-" + refund,
      rev = "REV-" + refund;
    const payment = await decision(await receipt(ref, 5000));
    const journalId = await route(ref);
    await statement("PAYOUT-" + refund, [
      entry(net, 4900),
      { ...entry(rev, 5000 - refund, "UPI", "OUT"), reversalOf: net },
    ]);
    await controller(
      "matchSettlement",
      { reason, journalIds: [journalId], feePaise: 100 },
      await bank(net),
    );
    assert.equal((await bank(rev)).state, "UNMATCHED");
    const doc = (await admin("settlementDesk")).items.find(
      (x) => x.id === payment.id,
    );
    const reversal = await admin(
      "requestSettlementReversal",
      { reference: rev, reason, proof: "DOC-" + rev },
      doc,
    );
    await controller(
      "reviewCustomerAction",
      { reason, approve: true },
      reversal,
    );
    const id = await route(rev),
      row = await bank(rev);
    assert.equal(row.state, "SUGGESTED");
    assert.equal(row.feeRefundPaise, refund);
    const verify = (feeRefundPaise) =>
      controller(
        "reviewBankRow",
        { approve: true, reason, journalId: id, feeRefundPaise },
        row,
      );
    await assert.rejects(verify(refund + 1), { code: "CONFIRM_FEE_REFUND" });
    const before = await fee();
    await verify(refund);
    assert.equal(await fee(), before - refund);
    await assert.rejects(undo(await bank(net), "INVALID-" + refund), {
      code: "UNDO_LINKED_REVERSAL_FIRST",
    });
    if (refund === 100) {
      await review(await undo(await bank(rev), "VOID-REV"));
      assert.equal(await fee(), before);
      await review(await undo(await bank(net), "VOID-ORIGINAL"));
      assert.equal(await fee(), before - 100);
    }
  }
  assert.equal(await fee(), 140);
  assert.equal(
    (await admin("bankDesk")).unmatched.some((x) =>
      /^BANK(FEE|REFUND|UNDO):/.test(x.source),
    ),
    false,
  );
});
test("workbook preserves original assignment, review decisions and historical allocations", async () => {
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  const rows = (name) => wb.getWorksheet(name).getSheetValues().filter(Boolean);
  assert.equal(
    rows("Bank corrections").find((x) => x[1] === "ROUTE-1")[6],
    "FIXED",
  );
  assert.equal(
    rows("Bank allocations").find(
      (x) => x[3] === "PART-A" && x[4] === "REVERSED",
    )[8],
    40,
  );
  assert.equal(
    rows("Bank reconciliation").find((x) => x[5] === "REV-60")[16],
    0.6,
  );
  await assert.rejects(db.query("delete from bank_changes"));
  await assert.rejects(db.query("delete from bank_reversals"));
});

test("group reversal cannot refund the same fee twice and uses the underlying receipt", async () => {
  const sources = [];
  for (const ref of ["GROUP-A", "GROUP-B"]) {
    const payment = await decision(await receipt(ref, 3000));
    sources.push({ payment, journalId: await route(ref), ref });
  }
  await statement("COMBINED", [entry("COMBINED-IN", 5900)]);
  await controller(
    "matchSettlement",
    { reason, journalIds: sources.map((s) => s.journalId), feePaise: 100 },
    await bank("COMBINED-IN"),
  );
  for (const [i, s] of sources.entries()) {
    const ref = "BACK-" + s.ref;
    const doc = (await admin("settlementDesk")).items.find(
      (x) => x.id === s.payment.id,
    );
    const request = await admin(
      "requestSettlementReversal",
      { reference: ref, proof: "DOC-" + ref, reason },
      doc,
    );
    await controller(
      "reviewCustomerAction",
      { approve: true, reason },
      request,
    );
    const id = await route(ref);
    const row = (amount) => ({
      ...entry(ref, amount, "UPI", "OUT"),
      reversalOf: "COMBINED-IN",
    });
    await statement("BATCH-" + i, [row(2925)]);
    let current = await bank(ref);
    if (i) {
      assert.equal(current.state, "UNMATCHED");
      await controller("reviewBankRow", { approve: false, reason }, current);
      await statement("REMAINDER", [row(2975)]);
      current = (await admin("bankDesk")).items.find(
        (x) => x.batch === "REMAINDER",
      );
    }
    assert.equal(current.state, "SUGGESTED");
    await controller(
      "reviewBankRow",
      { reason, approve: true, journalId: id, feeRefundPaise: i ? 25 : 75 },
      current,
    );
    assert.equal(
      (
        await read(
          "select prior_journal from bank_reversals where row_id=$1",
          current.id,
        )
      ).prior_journal,
      s.journalId,
    );
  }
  assert.equal(await fee(), 140);
});
test("a split receipt must be fully allocated before reversing and every linked part is protected", async () => {
  const payment = await decision(await receipt("SPLIT-SOURCE", 6000)),
    id = await route("SPLIT-SOURCE");
  await statement("PAIR", [
    entry("ONE", 2975),
    entry("TWO", 3000),
    { ...entry("PAIR-OUT", 5975, "UPI", "OUT"), reversalOf: "ONE" },
  ]);
  await split(await bank("ONE"), [[id, 3000]], 25);
  const doc = (await admin("settlementDesk")).items.find(
    (x) => x.id === payment.id,
  );
  const req = await admin(
    "requestSettlementReversal",
    { reference: "PAIR-OUT", proof: "PAIR-PROOF", reason },
    doc,
  );
  await controller("reviewCustomerAction", { approve: true, reason }, req);
  const journalId = await route("PAIR-OUT");
  assert.equal((await bank("PAIR-OUT")).state, "UNMATCHED");
  await split(await bank("TWO"), [[id, 3000]]);
  await controller(
    "reviewBankRow",
    { reason, approve: true, journalId, feeRefundPaise: 25 },
    await bank("PAIR-OUT"),
  );
  await assert.rejects(undo(await bank("TWO"), "PROTECT"), {
    code: "UNDO_LINKED_REVERSAL_FIRST",
  });
  assert.equal(await fee(), 140);
});

test("outgoing split includes fees and injected posting failure rolls back every claim", async () => {
  const q = await admin("supplierEntry", {
    kind: "ADVANCE",
    publisher: "P31",
    reference: "OUTBOUND",
    amountPaise: 10000,
    reason,
  });
  await controller(
    "supplierDecision",
    { approve: true, verified: true, reason },
    q,
  );
  const journal = await route("OUTBOUND", "Shop", "BANK");
  await statement("OUTBOUND-BATCH", [
    entry("FIRST-OUT", 4050, "BANK", "OUT"),
    entry("LAST-OUT", 6000, "BANK", "OUT"),
  ]);
  const row = await bank("FIRST-OUT"),
    key = randomUUID();
  await db.query(`create function reject_test_fee() returns trigger language plpgsql as $fixture$ begin raise exception 'test rollback'; end; $fixture$;
create trigger reject_fee before insert on bank_fees for each row execute function reject_test_fee()`);
  try {
    await assert.rejects(split(row, [[journal, 4000]], 50, key), {
      status: 500,
    });
  } finally {
    await db.query(
      "drop trigger reject_fee on bank_fees; drop function reject_test_fee()",
    );
  }
  assert.equal((await open("OUTBOUND")).amountPaise, 10000);
  assert.equal((await bank("FIRST-OUT")).state, "UNMATCHED");
  assert.equal(
    (
      await read(
        "select count(*) n from journal where source=$1",
        "BANKFEE:" + row.id,
      )
    ).n,
    "0",
  );
  await split(row, [[journal, 4000]], 50, key);
  await split(await bank("LAST-OUT"), [[journal, 6000]]);
  assert.equal(await open("OUTBOUND"), undefined);
});
test("a late mapping approval cannot move a journal already partially claimed", async () => {
  const j = await deposit("LATE", 8000);
  const draft = await correction(await open("LATE"), "LATE-CHANGE");
  await statement("LATE-BATCH", [entry("LATE-PART", 2000)]);
  await split(await bank("LATE-PART"), [[j, 2000]]);
  await assert.rejects(review(draft), { code: "BANK_ROUTE_IN_USE" });
  await review(draft, false);
  assert.equal((await open("LATE")).account, "SHOP");
});
test("a reviewed unmatch after close offsets the historical fee in the current period", async () => {
  const journal = await deposit("HISTORIC", 5000);
  await statement("HISTORIC-BATCH", [entry("HISTORIC-DEP", 4900)]);
  const row = await bank("HISTORIC-DEP");
  await db.query(
    "insert into bank_reviews(row_id,journal_id,reviewer,reason,fee) values($1,$2,'controller','archived review',100)",
    [row.id, journal],
  );
  await db.query(
    `with prior as (insert into journal(loc,source,debit,credit,amount,at)
values('shop',$1,'BankFees','Bank',100,'2023-12-01T12:00:00Z') returning id)
insert into bank_fees select $2,id from prior`,
    ["BANKFEE:" + row.id, row.id],
  );
  const close = await admin("requestPeriodClose", {
    reference: "PERIOD",
    reason,
    ends: "2023-12-31",
  });
  await controller("reviewAccounting", { approve: true, reason }, close);
  const request = await undo(await bank("HISTORIC-DEP"), "HISTORIC-UNDO");
  await review({...request,id:request.id.toUpperCase()});
  const original = await read(
    "select amount,at from journal where source=$1",
    "BANKFEE:" + row.id,
  );
  const offset = await read(
    "select debit,credit,amount,(at at time zone 'Asia/Kolkata')::date=(now() at time zone 'Asia/Kolkata')::date current_day from journal where source=$1",
    "BANKUNDO:" + request.id,
  );
  assert.equal(original.at.toISOString(), "2023-12-01T12:00:00.000Z");
  assert.deepEqual(offset, {
    amount: original.amount,
    debit: "Bank",
    credit: "BankFees",
    current_day: true,
  });
});
