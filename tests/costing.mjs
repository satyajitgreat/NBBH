import { historicalSale } from "./legacy-cost-fixture.mjs";
import { test, after } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
assert.equal(process.env.APP_ENV, "test");
const db = new pg.Client(target().config);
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
const [admin, controller, manager] = await Promise.all(
  ["admin", "controller", "manager"].map(session),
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
const assign = (journalIds, account = "Shop", rail = "UPI") =>
  admin("mapBankEntries", { journalIds, account, rail, reason });
const approve = (row, user = controller) =>
  user("reviewBankMap", { approve: true, reason }, row);
test("mapping is independent, exclusive and filters account and rail before matching", async () => {
  await assert.rejects(manager("bankDesk"), { status: 403 });
  for (const amount of [3000, 7000, 1000])
    await decision(await receipt("MAP-" + amount, amount));
  const open = (await admin("bankDesk")).unmatched;
  const ids = open
    .filter((r) => r.amountPaise !== 1000)
    .map((r) => r.journalId);
  await statement("NET", [
    entry("PAYOUT", 9900),
    entry("WRONG", 9900, "BANK"),
    entry("MAP-1000", 1000),
    entry("UPI-SINGLE", 975),
  ]);
  assert.equal((await bank("MAP-1000")).state, "UNMATCHED");
  const map = await assign(ids);
  await assert.rejects(approve(map, admin), { status: 403 });
  const other = await assign(ids, "Office");
  await approve(map);
  await assert.rejects(approve(other), { code: "BANK_ROUTE_CONFLICT" });
  await assert.rejects(approve(map), { status: 412 });
  const one = open
    .filter((x) => x.amountPaise === 1000)
    .map((x) => x.journalId);
  await approve(await assign(one));
  assert.equal((await bank("MAP-1000")).state, "SUGGESTED");
  const settle = (row, feePaise, journalIds = ids, key = randomUUID()) =>
    controller("matchSettlement", { reason, journalIds, feePaise }, row, key);
  await assert.rejects(settle(await bank("WRONG"), 100), {
    code: "SETTLEMENT_MISMATCH",
  });
  await assert.rejects(settle(await bank("UPI-SINGLE"), 25, one), {
    code: "SETTLEMENT_MISMATCH",
  });
  const row = await bank("PAYOUT"),
    key = randomUUID();
  await assert.rejects(settle(row, 99), { code: "SETTLEMENT_MISMATCH" });
  await settle(row, 100, ids, key);
  await settle(row, 100, ids, key);
  assert.equal((await bank("PAYOUT")).feePaise, 100);
  assert.equal((await admin("bankDesk")).unmatched.length, 1);
  assert.equal((await read("select count(*) n from bank_fees")).n, "1");
  assert.equal(
    (await admin("financialBooks")).accounts.find((a) => a.name === "BankFees")
      .debit,
    100,
  );
});
test("single fee deposit requires exact net and approved account", async () => {
  await decision(await receipt("MERCHANT", 5000));
  const j = (await admin("bankDesk")).unmatched.find(
    (x) => x.reference === "MERCHANT",
  );
  await approve(await assign([j.journalId], "Second"));
  await statement("WRONG-ACCOUNT", [
    entry("MERCHANT", 5000),
    entry("NET-WRONG", 4900),
  ]);
  assert.equal((await bank("MERCHANT")).state, "UNMATCHED");
  const body = { journalIds: [j.journalId], reason, feePaise: 100 };
  await assert.rejects(
    controller("matchSettlement", body, await bank("NET-WRONG")),
    { code: "SETTLEMENT_MISMATCH" },
  );
  await admin("importBankStatement", {
    reference: "SECOND-ACCOUNT",
    account: "Second",
    rows: [entry("NET-OK", 4900)],
  });
  await controller("matchSettlement", body, await bank("NET-OK"));
  assert.equal((await bank("NET-OK")).journalId, j.journalId);
});
test("historical refund reverses the sold cost and preserves inventory valuation", async () => {
  const i = await sell("school", "BK2", 2);
  const f = await (
    await session("school")
  )("refund", { invoiceId: i.invoiceId, skuId: "BK2", quantity: 1, reason });
  await db.query("update products set cost=36000 where sku='BK2'");
  await admin("authorize", {}, f);
  const history = (await admin("costDesk")).history;
  const sale = history.find((x) => x.source === i.invoiceId),
    ret = history.find((x) => x.source === f.id);
  assert.equal(ret.original, sale.id);
  assert.equal(ret.unitPaise, 35000);
  assert.equal(
    (
      await read(
        "select amount from journal where source=$1 and credit='COGS'",
        f.id,
      )
    ).amount,
    "35000",
  );
  assert.equal(
    (
      await read(
        "select amount from journal where source=$1 and credit='CostVariance'",
        "COST:" + f.id,
      )
    ).amount,
    "1000",
  );
  await db.query("update products set cost=35000 where sku='BK2'");
  await db.query(
    "insert into journal(loc,source,debit,credit,amount) values ('A','test-standard-reset','CostVariance','Inventory',1000)",
  );
  await assert.rejects(manager("costDesk"), { status: 403 });
  await assert.rejects(db.query("delete from cost_history"), {code:"P0001"});
});
test("approved publisher terms select by title, edition, tier and effective period while preserving standard cost", async () => {
  const term = (reference, opts) =>
    admin("proposePublisherTerm", {
      reference,
      reason,
      publisher: "P2",
      starts: "2024-01-01",
      ends: "2099-01-01",
      minimum: 1,
      maximum: 100,
      ...opts,
    });
  const sign = (row, user = controller) =>
    user("reviewPublisherTerm", { approve: true, reason }, row);
  const def = await term("DEFAULT", { discountBps: 1500 });
  await assert.rejects(sign(def, admin), { status: 403 });
  await sign(def);
  await sign(
    await term("SPECIAL", { sku: "BK1", fixedPaise: 6500, minimum: 2 }),
  );
  await sign(
    await term("EDITION", {
      sku: "BK1",
      edition: "E7",
      discountBps: 3000,
      minimum: 2,
    }),
  );
  await assert.rejects(
    sign(await term("OVERLAP", { sku: "BK1", fixedPaise: 6900, maximum: 2 })),
    { code: "TERM_OVERLAP" },
  );
  for (const [reference, quantity, edition] of [
    ["FIRST", 1],
    ["SECOND", 2],
    ["THIRD", 3, "E7"],
  ]) {
    await admin("purchase", {
      reference,
      quantity,
      edition,
      skuId: "BK1",
      destination: "shop",
      publisher: "P2",
      expectedAt: "2098-01-01T00:00:00Z",
    });
  }
  const rows = (await admin("costDesk")).purchases;
  assert.deepEqual(
    rows.map((x) => [x.term, x.quotedPaise, x.standardPaise]),
    [
      ["EDITION", 7000, 7000],
      ["SPECIAL", 6500, 7000],
      ["DEFAULT", 8500, 7000],
    ],
  );
  await assert.rejects(db.query("delete from purchase_costs"), {code:"P0001"});
});

test("outgoing fees increase the withdrawal and can't be reused", async () => {
  const draft = await admin("supplierEntry", {
    kind: "ADVANCE",
    publisher: "P31",
    reference: "TRANSFER-FEE",
    amountPaise: 4500,
    reason,
  });
  await controller(
    "supplierDecision",
    { approve: true, verified: true, reason },
    draft,
  );
  const j = (await admin("bankDesk")).unmatched.find(
    (x) => x.reference === "TRANSFER-FEE",
  );
  const journalIds = [j.journalId];
  await approve(await assign(journalIds, "Shop", "BANK"));
  await statement("WITHDRAWAL", [entry("OUT-FEE", 4550, "BANK", "OUT")]);
  const row = await bank("OUT-FEE");
  await assert.rejects(
    controller("matchSettlement", { journalIds, reason, feePaise: 100 }, row),
    { code: "SETTLEMENT_MISMATCH" },
  );
  await controller(
    "matchSettlement",
    { journalIds, reason, feePaise: 50 },
    row,
  );
  await assert.rejects(
    controller("matchSettlement", { journalIds, reason, feePaise: 50 }, row),
    { status: 412 },
  );
  assert.equal(
    (await admin("financialBooks")).accounts.find((a) => a.name === "BankFees")
      .debit,
    250,
  );
  assert.equal(
    (await admin("bankDesk")).unmatched.some((x) =>
      x.source.startsWith("BANKFEE:"),
    ),
    false,
  );
});
test("workbook shows bank gross and fee, original returned cost and edition terms", async () => {
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  const rows = (name) => wb.getWorksheet(name).getSheetValues().filter(Boolean);
  assert.equal(rows("Bank routes").length, 6);
  const payment = rows("Bank reconciliation").find((x) => x[5] === "PAYOUT");
  assert.deepEqual([payment[7], payment[14], payment[15]], [99, 1, 100]);
  assert.equal(rows("Sold costs").find((x) => x[11] === "RETURN")[10], -350);
  assert.equal(rows("Purchase basis").find((x) => x[4] === "E7")[5], "EDITION");
  assert.equal(
    rows("Publisher terms").find((x) => x[1] === "EDITION")[11],
    "APPROVED",
  );
});

test("mixed historical invoice needs proven SKU allocation, independent review and exact total", async () => {
  const invoice = await historicalSale(db);
  const desk = await admin("costDesk");
  assert.equal(
    desk.unallocated.find((x) => x.invoice === invoice).totalPaise,
    39000,
  );
  const propose = (reference, cost = 24000) =>
    admin("allocateLegacyCost", {
      invoice,
      reference,
      reason,
      lines: [
        { sku: "BK3", cost },
        { sku: "BK4", cost: 15000 },
      ],
    });
  await assert.rejects(propose("BAD-COST", 23000), {
    code: "COST_TOTAL_MISMATCH",
  });
  const first = await propose("ARCHIVE"),
    second = await propose("ARCHIVE2");
  const accept = (row, user = controller) =>
    user("reviewLegacyCost", { reason, approve: true }, row);
  await assert.rejects(accept(first, admin), { status: 403 });
  await accept(first);
  await assert.rejects(accept(second), { code: "NO_UNALLOCATED_COST" });
  assert.equal(
    (await read("select count(*) n from journal where source=$1", invoice)).n,
    "2",
  );
  assert.equal(
    (await admin("costDesk")).history.filter((x) => x.source === invoice)
      .length,
    2,
  );
});
