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
test("dual custody reserves a transfer, excludes other locations, and preserves signed drops and blind counts", async () => {
  const a = await till(first, "shop", 100000),
    b = await till(second, "shop", 0),
    c = await till(school, "A", 0);
  const offer = (reference, recipient, amountPaise) =>
    first("offerCash", {
      reference,
      recipient,
      amountPaise,
      reason,
      shiftId: a.id,
    });
  const sign = (user, row, accept = true) =>
    user("signCash", { accept, reason }, row);
  const close = (user, row, n) =>
    user("closeShift", { countPaise: n * 10000, pieces: pieces(n) }, row);
  assert.equal((await admin("cashDesk")).counts.length, 0);
  await assert.rejects(offer("INVALID", c.id, 100), {
    code: "INVALID_OR_BUSY_RECIPIENT",
  });
  const x = await offer("HANDOVER", b.id, 30000);
  await assert.rejects(offer("EXCESS", null, 80000), {
    code: "INSUFFICIENT_CASH",
  });
  await assert.rejects(sign(first, x), { status: 403 });
  await assert.rejects(sign(admin, x), { status: 403 });
  await assert.rejects(close(second, b, 0), { code: "PENDING_HANDOVER" });
  assert.equal((await school("cashDesk")).moves.length, 0);
  await sign(second, x);
  await assert.rejects(sign(second, x), { status: 412 });
  await sign(admin, await offer("DROP", null, 20000));
  await sign(second, await offer("REFUSED", b.id, 10000), false);
  await assert.rejects(
    first("closeShift", { countPaise: 50000, pieces: pieces(4) }, a),
    { code: "COUNT_MISMATCH" },
  );
  await assert.rejects(
    first(
      "closeShift",
      { countPaise: 50000, pieces: [...pieces(4), ...pieces(1)] },
      a,
    ),
    { code: "INVALID_DENOMINATIONS" },
  );
  await close(first, a, 5);
  await close(second, b, 3);
  await close(school, c, 0);
  const blind = (await first("cashDesk")).counts[0];
  assert.equal(blind.expected, undefined);
  await assert.rejects(second("recountCash", { pieces: [], reason }, blind), {
    status: 403,
  });
  await first("recountCash", { pieces: pieces(4), reason }, blind);
  await assert.rejects(first("recountCash", { pieces: [], reason }, blind), {
    status: 412,
  });
  const count = (await admin("cashDesk")).counts.find((x) => x.id === a.id);
  assert.equal(count.expected, 50000);
  assert.equal(count.counted, 50000);
  assert.deepEqual(
    count.attempts.map((x) => x.total),
    [50000, 40000],
  );
  await first("recountCash",{pieces:pieces(5),reason},{...blind,version:2});
});
test("safe drops must balance and cannot be deposited twice", async () => {
  const moveIds = [
    (await admin("cashDesk")).moves.find((x) => x.reference === "DROP").id,
  ];
  const draft = (reference, amountPaise = 20000) =>
    admin("depositCash", { reference, moveIds, amountPaise, reason });
  const review = (user, row, approve = true) =>
    user("reviewDeposit", { approve, reason }, row);
  await assert.rejects(draft("BAD", 19999), { code: "DEPOSIT_MISMATCH" });
  const declined = await draft("SLIP-1");
  await assert.rejects(draft("DUPLICATE"), { code: "INVALID_DROPS" });
  await review(controller, declined, false);
  const d = await draft("SLIP-2");
  await assert.rejects(review(admin, d), { status: 403 });
  await review(controller, d);
  await assert.rejects(review(controller, d), { status: 412 });
  await assert.rejects(draft("DUPLICATE"), { code: "INVALID_DROPS" });
  const journalId = await route("DEPOSIT-SLIP-2", "Shop", "BANK");
  await statement("DROP-BATCH", [entry("DEPOSIT-SLIP-2", 20000, "BANK")]);
  await controller(
    "reviewBankRow",
    { approve: true, reason, journalId },
    await bank("DEPOSIT-SLIP-2"),
  );
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  assert.equal(wb.getWorksheet("Safe deposits").rowCount, 3);
  assert.equal(wb.getWorksheet("Cash handovers").rowCount, 4);
  assert.equal(wb.getWorksheet("Denominations").rowCount, 6);
  assert.equal(wb.getWorksheet("Drawer control").rowCount, 4);
});
test("partial reversals consume unapplied funds first and reopen individual invoices without duplicate principal or fees", async () => {
  const a = await invoice("INV-A", 10000),
    b = await invoice("INV-B", 12000);
  const p = await decision(
    await receipt("PARTIAL", 25000, [
      { invoiceId: b.id, amountPaise: 12000 },
      { invoiceId: a.id, amountPaise: 10000 },
    ]),
  );
  const j = await route("PARTIAL");
  await statement("BATCH", [
    entry("DEPOSIT", 24900),
    ...[
      ["REV-A", 1990],
      ["REV-B", 12960],
      ["REV-C", 9950],
    ].map(([ref, n]) => ({
      ...entry(ref, n, "UPI", "OUT"),
      reversalOf: "DEPOSIT",
    })),
  ]);
  await split(await bank("DEPOSIT"), [[j, 25000]], 100);
  const current = async () =>
    (await admin("settlementDesk")).items.find((d) => d.id === p.id);
  const reverse = async (reference, amountPaise) =>
    admin(
      "requestSettlementReversal",
      { reference, amountPaise, reason, proof: "BANK" },
      await current(),
    );
  const approve = (r) =>
    controller("reviewCustomerAction", { reason, approve: true }, r);
  const stale = await reverse("TOO-MUCH", 24500);
  for (const [ref, n, fee] of [
    ["REV-A", 2000, 10],
    ["REV-B", 13000, 40],
    ["REV-C", 10000, 50],
  ]) {
    const request = await reverse(ref, n);
    await approve(request);
    const doc = await current();
    if (ref === "REV-A") {
      assert.equal(doc.remainingPaise, 1000);
      await assert.rejects(approve(stale), { code: "INVALID_REVERSAL_AMOUNT" });
    }
    if (ref === "REV-B") {
      assert.equal(doc.principalPaise, 10000);
      const wb = new Excel.Workbook();
      await wb.xlsx.load(
        Buffer.from(
          await (await admin("settlementExcel", {}, doc)).arrayBuffer(),
        ),
      );
      const cells = wb.worksheets[0].getSheetValues().filter(Boolean);
      assert.equal(
        cells.find((x) => x[1] === "Principal reversed INR")[2],
        150,
      );
      assert.equal(
        cells.find((x) => x[1] === "Remaining principal INR")[2],
        100,
      );
      const register = new Excel.Workbook();
      await register.xlsx.load(
        Buffer.from(await (await admin("excel")).arrayBuffer()),
      );
      const payment = register
        .getWorksheet("Customer documents")
        .getSheetValues()
        .find((x) => x?.[3] === "PARTIAL");
      assert.deepEqual(payment.slice(16, 18), [150, 100]);
      const offsets = register
        .getWorksheet("Party statements")
        .getSheetValues()
        .filter((x) => x?.[4] === "REV-B");
      assert.deepEqual(
        offsets.map((x) => [x[3], x[6]]),
        [
          ["INV-A", 100],
          ["INV-B", 20],
        ],
      );
      assert.equal(doc.remainingPaise, 0);
      assert.equal(
        Number(
          (
            await read(
              "select amount from posted_splits where document_id=$1 and trade_id=$2",
              p.id,
              b.id,
            )
          ).amount,
        ),
        10000,
      );
      await assert.rejects(reverse("EXCESS", 10001), {
        code: "INVALID_REVERSAL_AMOUNT",
      });
    }
    const journalId = await route(ref);
    await controller(
      "reviewBankRow",
      { approve: true, reason, journalId, feeRefundPaise: fee },
      await bank(ref),
    );
  }
  assert.equal((await current()).state, "REVERSED");
  assert.equal(
    await read("select * from posted_splits where document_id=$1", p.id),
    undefined,
  );
});
test("simultaneous offers reserve funds once and a busy receiving till fails safely", async () => {
  const a = await till(first, "shop", 10000),
    b = await till(second, "shop", 0);
  const offer = (reference, recipient = null, key = randomUUID()) =>
    first(
      "offerCash",
      { shiftId: a.id, amountPaise: 10000, reference, recipient, reason },
      {},
      key,
    );
  await db.query("begin");
  try {
    await db.query("select from shifts where id=$1 for update", [b.id]);
    await assert.rejects(offer("BUSY", b.id), {
      code: "INVALID_OR_BUSY_RECIPIENT",
      status: 409,
    });
  } finally {
    await db.query("rollback");
  }
  const refs = ["RACE-A", "RACE-B"],
    keys = refs.map(() => randomUUID());
  const results = await Promise.allSettled(
    refs.map((r, i) => offer(r, null, keys[i])),
  );
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  const winner = results.findIndex((x) => x.status === "fulfilled");
  assert.equal(results[1 - winner].reason.code, "INSUFFICIENT_CASH");
  const row = results[winner].value;
  assert.equal((await offer(refs[winner], null, keys[winner])).id, row.id);
  await first("signCash", { accept: false, reason }, row);
  await first("closeShift", { countPaise: 10000, pieces: pieces(1) }, a);
  await second("closeShift", { countPaise: 0, pieces: [] }, b);
});
