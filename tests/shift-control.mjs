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
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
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
const [first, second, school] = await Promise.all(
  ["cashier", "second", "school"].map(session),
);
async function till(user, locationId, openingCashPaise) {
  const me = await user("me");
  return user("openShift", {
    locationId,
    deviceId: me.deviceId,
    openingCashPaise,
  });
}
const pieces = (quantity) =>
  quantity ? [{ quantity, valuePaise: 10000 }] : [];

const reason = "Voucher checked against signed evidence",
  proof = "SLIP1";
const current = async (id) =>
  (await admin("cashDesk")).counts.find((x) => x.id === id);
const action = (user, row, action) =>
  user("investigateShift", { reason, action, proof }, row);
const sign = (user, row, variancePaise = 0) =>
  user("signShift", { verified: true, proof, reason, variancePaise }, row);
const close = (row, n) =>
  first("closeShift", { countPaise: n * 10000, pieces: pieces(n) }, row);
const request = (shiftId, reference, amountPaise) =>
  first("requestPayout", {
    shiftId,
    reference,
    reason,
    payee: "Delivery service",
    amountPaise,
  });
const approve = (row, approve = true) =>
  admin("reviewPayout", { approve, reason }, row);
test("expense requires authorization, cash reservation and physical payment proof", async () => {
  const shift = await till(first, "shop", 100000);
  const req = await request(shift.id.toUpperCase(), "EXPENSE1", 30000);
  await assert.rejects(approve({ ...req, version: 2 }), { status: 412 });
  await assert.rejects(first("reviewPayout", { approve: true, reason }, req), {
    status: 403,
  });
  await assert.rejects(
    first("finishPayout", { paid: true, reason, proof }, req),
    { code: "PAYOUT_NOT_AUTHORIZED" },
  );
  await assert.rejects(request(shift.id, "EXCESS", 80000), {
    code: "INSUFFICIENT_CASH",
  });
  await assert.rejects(
    first("offerCash", {
      shiftId: shift.id,
      amountPaise: 80000,
      recipient: null,
      reference: "DROP",
      reason,
    }),
    { code: "INSUFFICIENT_CASH" },
  );
  await assert.rejects(close(shift, 10), { code: "PAYOUT_PENDING" });
  assert.equal((await second("cashDesk")).payouts.length, 0);
  const approved = await approve(req);
  await assert.rejects(close(shift, 10), { code: "PAYOUT_PENDING" });
  await assert.rejects(
    second("finishPayout", { paid: true, reason, proof }, approved),
    { status: 403 },
  );
  await assert.rejects(
    first("finishPayout", { paid: true, reason }, approved),
    { status: 422 },
  );
  assert.equal(
    await read("select * from journal where source=$1", "PAYOUT-" + req.id),
    undefined,
  );
  const key = randomUUID();
  const pay = () =>
    first("finishPayout", { paid: true, reason, proof }, {...approved,id:approved.id.toUpperCase()}, key);
  await pay();
  await pay();
  assert.deepEqual(
    await read(
      "select amount,debit,credit from journal where source=$1",
      "PAYOUT-" + req.id,
    ),
    { amount: "30000", debit: "Expense", credit: "Cash" },
  );
  await approve(await request(shift.id, "DECLINED", 20000), false);
  const cancel = await approve(await request(shift.id, "CANCEL", 70000));
  await first("finishPayout", { paid: false, reason }, cancel);
  await close(shift, 6);
  const blind = (await first("cashDesk")).counts[0];
  assert.equal(blind.expected, undefined);
  let row = await current(shift.id);
  assert.equal(row.expected, 70000);
  assert.equal(row.status, "OPEN");
  await assert.rejects(sign(admin, row, 10000), {
    code: "INVESTIGATION_REQUIRED",
  });
  await action(admin, row, "TAKE");
  row = await current(shift.id);
  await assert.rejects(action(admin, row, "FINDING"), {
    code: "RECOUNT_REQUIRED",
  });
  await action(admin, row, "NOTE");
  await first("recountCash", { reason, pieces: pieces(7) }, blind);
  await assert.rejects(action(admin, row, "FINDING"), { status: 412 });
  await action(admin, await current(shift.id), "FINDING");
  row = await current(shift.id);
  await assert.rejects(sign(admin, row), { status: 403 });
  await action(controller, row, "RETURN");
  await action(admin, await current(shift.id), "FINDING");
  row = await current(shift.id);
  await assert.rejects(sign(controller, row, 10000), {
    code: "VARIANCE_MISMATCH",
  });
  await sign(controller, row);
  row = await current(shift.id);
  assert.equal(row.status, "SIGNED");
  assert.equal(row.history.length, 6);
  const drawer = async () => (await admin("report")).counts.find(x => x.id === shift.id);
  const closed = await drawer();
  assert.equal(closed.counted, 60000);
  assert.equal(closed.shortage, 10000);
  assert.equal(closed.latest, 70000);
  assert.equal(closed.attempt, 2);
  assert.equal(closed.discrepancy, true);
  assert.equal(closed.status, "SIGNED");
  await assert.rejects(first("report"), {status:403});
  await assert.rejects(
    first("recountCash", { reason, pieces: [] }, { ...blind, version: 2 }),
    { code: "SHIFT_SIGNED" },
  );
  assert.equal((await first("cashDesk")).counts.length, 0);
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  const register = wb.getWorksheet("Drawer control").getRow(2);
  assert.equal(register.getCell(1).value, shift.id);
  assert.equal(register.getCell(9).value, closed.counted / 100);
  assert.equal(register.getCell(10).value, closed.shortage / 100);
  assert.equal(register.getCell(13).value, closed.latest / 100);
  assert.equal(register.getCell(14).value, 0);
  assert.equal(register.getCell(15).value, closed.status);
  assert.equal(wb.getWorksheet("Shift reviews").rowCount, 7);
  assert.equal(wb.getWorksheet("Cash payouts").rowCount, 4);
});
test("concurrent sign-offs cannot both succeed", async () => {
  const shift = await till(first, "shop", 0);
  await close(shift, 0);
  const row = await current(shift.id);
  const results = await Promise.allSettled([
    sign(admin, row),
    sign(controller, row),
  ]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal((await current(shift.id)).history.length, 1);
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

test("deposit matching gates sign-off and bank undo reopens the signed shift before deposit correction", async () => {
  const s = await till(first, "shop", 10000);
  const drop = await first("offerCash", {
    shiftId: s.id,
    reference: "SAFE",
    recipient: null,
    amountPaise: 10000,
    reason,
  });
  const draft = (reference) =>
    admin("depositCash", {
      reference,
      amountPaise: 10000,
      moveIds: [drop.id],
      reason,
    });
  // Pause the second query of an administrator's cash desk while a safe
  // drop is signed and linked to a deposit. One report must see one instant.
  await db.query("begin");
  let reading, initial;
  try {
    await db.query("set local lock_timeout = '3s'");
    await db.query("set local idle_in_transaction_session_timeout = '15s'");
    await db.query("lock table drawer_counts in access exclusive mode");
    reading = Promise.allSettled([controller("cashDesk")]);
    const stop = Date.now() + 5000;
    let waiting = false;
    do {
      const blocked = await read(
        "select exists(select from pg_locks where relation='drawer_counts'::regclass and mode='AccessShareLock' and not granted and pg_backend_pid()=any(pg_blocking_pids(pid))) waiting",
      );
      waiting = blocked.waiting;
      if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
    } while (!waiting && Date.now() < stop);
    assert.ok(waiting, "desk must be reading shift counts after loading handovers");
    await admin("signCash", { accept: true, reason }, drop);
    initial = await draft("SLIP");
  } finally {
    await db.query("rollback");
  }
  const [result] = await reading;
  if (result.status !== "fulfilled") throw result.reason;
  const previous = result.value;
  assert.equal(previous.moves.find((x) => x.id === drop.id).accepted, null);
  assert.equal(previous.deposits.some((x) => x.id === initial.id), false,
    "cash desk showed a newer deposit alongside a still unsigned handover");
  const fresh = await controller("cashDesk");
  assert.equal(fresh.moves.find((x) => x.id === drop.id).accepted, true);
  assert.ok(fresh.deposits.some((x) => x.id === initial.id));
  await close(s, 0);
  const posted = await controller(
    "reviewDeposit",
    { approve: true, reason },
    initial,
  );
  await assert.rejects(sign(controller, await current(s.id)), {
    code: "DROP_RECONCILIATION_REQUIRED",
  });
  const journalId = await route("DEPOSIT-SLIP", "Shop", "BANK");
  await statement("SLIPBATCH", [entry("DEPOSIT-SLIP", 10000, "BANK")]);
  await controller(
    "reviewBankRow",
    { approve: true, reason, journalId },
    await bank("DEPOSIT-SLIP"),
  );
  await sign(controller, await current(s.id));
  const correct = (reference) =>
    admin("correctDeposit", { reference, reason }, posted);
  await assert.rejects(correct("NO"), { code: "UNDO_BANK_MATCH_FIRST" });
  const undo = await admin(
    "undoBankMatch",
    { reference: "BANKFIX", reason },
    await bank("DEPOSIT-SLIP"),
  );
  await controller("reviewBankChange", { approve: true, reason }, undo);
  const row = await current(s.id);
  assert.equal(row.status, "READY");
  assert.deepEqual(
    row.history.map((x) => x.action),
    ["SIGN", "REOPEN"],
  );
  assert.deepEqual(row.unmatched, ["SAFE"]);
  const request = await correct("FIX1");
  assert.equal(await open("DEPOSIT-SLIP"), undefined);
  await assert.rejects(
    admin("decideDepositCorrection", { approve: true, reason }, request),
    { status: 403 },
  );
  await controller(
    "decideDepositCorrection",
    { approve: false, reason },
    request,
  );
  assert.equal((await open("DEPOSIT-SLIP")).journalId, journalId);
  const approved = await correct("FIX2");
  await controller(
    "decideDepositCorrection",
    { approve: true, reason },
    {...approved,id:approved.id.toUpperCase()},
  );
  await assert.rejects(correct("REPEAT"), { status: 412 });
  assert.equal(await open("DEPOSIT-SLIP"), undefined);
  assert.deepEqual(
    await read(
      "select debit,credit,amount from journal where source=$1",
      "DEPOSIT-UNDO-" + approved.id,
    ),
    { debit: "Cash", credit: "Bank", amount: "10000" },
  );
  // A converted slip can carry a correct drop but point at a different posting.
  const { sql } = await import("../dist/apps/api/core.js");
  const { shiftControl } = await import("../dist/apps/api/shiftControl.js");
  const { custody } = await import("../dist/apps/api/custody.js");
  await db.query("begin");
  try {
    const ctx = sql(db), id = randomUUID(), fix = randomUUID();
    await read("insert into safe_deposits(id,reference,maker,reason,loc,amount) select $1,'OLD-SLIP','admin','Archive',loc,10000 from cash_handover where id=$2", id, drop.id);
    const mismatch = { code: "DEPOSIT_EVIDENCE_MISMATCH" };
    await assert.rejects(custody(ctx, "reviewDeposit", { uid: "controller", role: "ADMIN" },
      { approve: true, reason }, id, 1), mismatch);
    await read("insert into deposit_members values($1,$2)", id, drop.id);
    const wrong = await read("insert into journal(loc,source,debit,credit,amount) select loc,'DEPOSIT-OTHER','Bank','Cash',10000 from safe_deposits where id=$1 returning id", id);
    await read("insert into deposit_reviews(deposit,reviewer,approved,reason,journal_id) values($1,'controller',true,'Archive',$2)", id, wrong.id);
    await assert.rejects(shiftControl(ctx, "correctDeposit", { uid: "admin" },
      { reference: "BAD", reason }, id, 2), mismatch);
    await read("insert into deposit_corrections(id,deposit,reference,maker,reason) values($1,$2,'OLD-FIX','admin','Archive')", fix, id);
    await assert.rejects(shiftControl(ctx, "decideDepositCorrection", { uid: "controller" },
      { approve: true, reason }, fix, 1), mismatch);
    await shiftControl(ctx, "decideDepositCorrection", { uid: "controller" },
      { approve: false, reason }, fix, 1);
  } finally {
    await db.query("rollback");
  }
  await controller(
    "reviewDeposit",
    { approve: true, reason },
    await draft("REPLACED"),
  );
  const replacement = await route("DEPOSIT-REPLACED", "Shop", "BANK");
  await statement("NEWBATCH", [entry("DEPOSIT-REPLACED", 10000, "BANK")]);
  await controller(
    "reviewBankRow",
    { approve: true, reason, journalId: replacement },
    await bank("DEPOSIT-REPLACED"),
  );
  await sign(controller, await current(s.id));
  assert.equal((await current(s.id)).status, "SIGNED");
});
test("school report, scoped workbook and admin workbook render after shift close", async () => {
  const query = { start: "2025-01-01", end: "2025-01-31", location: "A" };
  const summary = await admin("schoolRegister", {}, {}, randomUUID(), query);
  assert.deepEqual(summary.days, []);
  const wb = new Excel.Workbook();
  await wb.xlsx.load(
    Buffer.from(
      await (
        await admin("schoolExcel", {}, {}, randomUUID(), query)
      ).arrayBuffer(),
    ),
  );
  assert.equal(wb.getWorksheet("Daily activity").rowCount, 1);
  assert.equal(wb.getWorksheet("Scope").getCell("A2").value, "A");
  assert.equal(wb.getWorksheet("Shift reviews"), undefined);
});
test("competing payouts cannot spend the same funds and duplicate proof rolls back the expense", async () => {
  const s = await till(first, "shop", 10000);
  const results = await Promise.allSettled(
    ["COURIER-A", "COURIER-B"].map((ref) => request(s.id, ref, 10000)),
  );
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(
    results.find((x) => x.status === "rejected").reason.code,
    "INSUFFICIENT_CASH",
  );
  const pending = results.find((x) => x.status === "fulfilled").value;
  const approved = await approve(pending);
  await assert.rejects(
    first("finishPayout", { paid: true, proof, reason }, approved),
    { status: 409 },
  );
  assert.equal(
    await read("select from journal where source=$1", "PAYOUT-" + pending.id),
    undefined,
  );
  await assert.rejects(
    admin("finishPayout", { paid: false, reason }, approved),
    { status: 403 },
  );
  await controller("finishPayout", { paid: false, reason }, approved);
  await close(s, 1);
  await sign(admin, await current(s.id));
});
test("a fresh recount invalidates submitted findings even if the original count balanced", async () => {
  const s = await till(first, "shop", 10000);
  await close(s, 1);
  const recount = (version, n) =>
    first("recountCash", { pieces: pieces(n), reason }, { id: s.id, version });
  await recount(1, 2);
  let row = await current(s.id);
  assert.equal(row.status, "OPEN");
  assert.equal(row.latest - row.expected, 10000);
  await action(admin, row, "TAKE");
  await assert.rejects(action(controller, await current(s.id), "TAKE"), {
    code: "ALREADY_ASSIGNED",
  });
  await action(admin, await current(s.id), "FINDING");
  row = await current(s.id);
  await recount(2, 1);
  await assert.rejects(sign(controller, row, -10000), { status: 412 });
  await assert.rejects(sign(controller, await current(s.id)), {
    code: "INVESTIGATION_REQUIRED",
  });
  await action(admin, await current(s.id), "FINDING");
  await sign(controller, await current(s.id));
  assert.equal((await current(s.id)).attempts.length, 3);
});

test("a single expense proof cannot post both a till payout and an accrued bill", async () => {
  const shift = await till(first, "shop", 10000);
  const payout = await approve(await request(shift.id, "RACE-EXP", 10000));
  const bill = await admin("addCostBill", {
    reference:"RACE-BILL", payee:"Delivery service", proof:"Race-Slip", amountPaise:10000, reason,
  });
  const results = await Promise.allSettled([
    first("finishPayout", { paid:true, proof:"race-slip", reason }, payout),
    controller("reviewCostBill", { approve:true, reason }, bill),
  ]);
  assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
  assert.equal(results.find(x=>x.status==="rejected").reason.status,409);
  const paid = results[0].status === "fulfilled";
  const rows = await db.query("select source from journal where source=any($1)", [
    ["PAYOUT-"+payout.id, "COSTBILL:"+bill.id],
  ]);
  assert.deepEqual(rows.rows,[{source:paid ? "PAYOUT-"+payout.id : "COSTBILL:"+bill.id}]);
  if (paid) await controller("reviewCostBill", { approve:false, reason }, bill);
  else await first("finishPayout", { paid:false, reason }, payout);
  await close(shift, paid ? 0 : 1);
  await sign(controller,await current(shift.id));
});
