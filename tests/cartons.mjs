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
import { verifyPacked } from "./openings.mjs";
const bags = await session("bags"),
  reason = "Supplier and stock checked",
  approve = { approve: true, reason };
const days = (n) => new Date(Date.now() + 86400000 * n).toISOString(),
  expires = days(2);
const line = (skuId, quantity, unitPaise = 10000) => ({
  skuId,
  quantity,
  unitPaise,
  costPaise: 7000,
});
const terms = {
  channel: "WHOLESALE",
  debtor: "Bookseller-A",
  authority: "NONE",
  dueDate: days(20).slice(0, 10),
};
async function accept(reference, lines, extra = {}) {
  const draft = await admin("quoteCredit", {
    ...terms,
    ...extra,
    reference,
    lines,
    reason,
    expires,
  });
  const approved = await controller("quoteDecision", approve, draft);
  return admin(
    "acceptCreditQuote",
    { customerOrder: "PO-" + reference, reason },
    approved,
  );
}
const lookup = async (row) =>
  (await admin("creditQuotes")).items.find((x) => x.id === row.id);
const stock = async () =>
  read("select units,held from stock where loc='shop' and sku='BK1'");
const post = async (row) =>
  controller("tradeConfirm", {}, { id: row.invoiceId, version: 1 });
const qty = (skuId, quantity = 1) => ({ skuId, quantity });
const reserve = (row, ...lines) =>
  admin("reserveCredit", { reason, lines }, row);
test("partial stock consumes full credit and cannot borrow another order's allocation", async () => {
  const a = await accept("SCARCE", [line("BK1", 4), line("BK5", 2)]);
  const held = await reserve(a, qty("BK1"));
  const r = await lookup(a);
  assert.equal(r.reservedPaise, 60000);
  assert.equal(r.stockHolds.find((x) => x.skuId === "BK1").unallocated, 3);
  const sheet = await cells(await admin("creditPickExcel", {}, a));
  assert.equal(sheet.find((row) => row[1] === "BK1")[3], 1);
  assert.ok(!sheet.flat().includes("BK5"));
  await assert.rejects(
    admin(
      "deliverCreditQuote",
      { reference: "OVER", proof: "OVER", lines: [qty("BK1", 2)] },
      held,
    ),
    { code: "UNRESERVED_STOCK" },
  );
  await assert.rejects(reserve(held, qty("BK1", 4)), {
    code: "OVER_RESERVATION",
  });
  const other = await accept("OTHER", [line("BK1", 1)]);
  const race = await Promise.allSettled([
    reserve(held, qty("BK1")),
    reserve(other, qty("BK1")),
  ]);
  assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(
    race.find((x) => x.status === "rejected").reason.code,
    "STOCK_CONFLICT",
  );
  assert.equal((await stock()).held, 2);
  for (const x of [a, other])
    await admin("releaseCredit", { reason }, await lookup(x));
  assert.equal((await stock()).held, 0);
});
const request = (row, amountPaise, until = expires) =>
  admin("requestCreditException", { reason, amountPaise, expires: until }, row);
test("exception limits, maker separation, expiry, rejection and retry", async () => {
  const a = await accept("LIMIT", [line("BK1", 1, 50000200)]);
  await assert.rejects(request(a, 200, days(-1)), {
    code: "INVALID_EXCEPTION",
  });
  const r = await request(a, 200);
  await assert.rejects(admin("reviewCreditException", approve, r), {
    status: 403,
  });
  await assert.rejects(warehouse("reviewCreditException", approve, r), {
    status: 403,
  });
  await assert.rejects(admin("reserveCredit", { reason }, r), {
    code: "CUSTOMER_ORDER_REQUIRED",
  });
  const no = await controller(
    "reviewCreditException",
    { approve: false, reason },
    r,
  );
  await assert.rejects(admin("reserveCredit", { reason }, no), {
    code: "CREDIT_LIMIT",
  });
  const small = await controller(
    "reviewCreditException",
    approve,
    await request(no, 100),
  );
  await assert.rejects(admin("reserveCredit", { reason }, small), {
    code: "CREDIT_LIMIT",
  });
  const until = new Date(Date.now() + 1800).toISOString();
  const short = await controller(
    "reviewCreditException",
    approve,
    await request(small, 200, until),
  );
  await new Promise((resolve) => setTimeout(resolve, 1900));
  await assert.rejects(admin("reserveCredit", { reason }, short), {
    code: "EXCEPTION_EXPIRED",
  });
  await admin("releaseCredit", { reason }, short);
  assert.equal((await stock()).held, 0);
});
test("mixed cartons match delivered SKU totals, use unique labels and retain separately posted credit", async () => {
  const a = await accept("BOOKSELLER", [
    line("BK1", 2, 25000000),
    line("BK5", 1),
  ]);
  const review = await request(a, 10000);
  const ok = await controller("reviewCreditException", approve, review);
  const held = await reserve(ok, qty("BK1"), qty("BK5"));
  const lines = [qty("BK1"), qty("BK5")];
  const body = {
    reference: "D1",
    proof: "SHIP1",
    lines,
    cartons: [{ reference: "case-01", lines }],
  };
  await assert.rejects(
    admin(
      "deliverCreditQuote",
      { ...body, cartons: [{ reference: "CASE-X", lines: [qty("BK1", 2)] }] },
      held,
    ),
    { code: "CARTON_MISMATCH" },
  );
  const key = randomUUID();
  const first = await admin("deliverCreditQuote", body, held, key);
  const replay = await admin("deliverCreditQuote", body, held, key);
  assert.equal(replay.invoiceId, first.invoiceId);
  assert.equal(replay.version, first.version);
  const pick = await cells(
    await admin("challanExcel", {}, { id: first.invoiceId }),
  );
  assert.ok(pick.flat().includes("CASE-01"));
  assert.equal((await lookup(a)).deliveries[0].cartons[0].lines.length, 2);
  await post(first);
  const updated = await reserve(first, qty("BK1"));
  const second = { reference: "D2", proof: "SHIP2", lines: [qty("BK1")] };
  await assert.rejects(
    admin(
      "deliverCreditQuote",
      { ...second, cartons: [{ reference: "CASE-01", lines: second.lines }] },
      updated,
    ),
    { status: 409 },
  );
  assert.equal((await lookup(a)).deliveries.length, 1);
  const done = await admin(
    "deliverCreditQuote",
    { ...second, cartons: [{ reference: "case-02", lines: second.lines }] },
    updated,
  );
  await post(done);
  assert.equal((await stock()).held, 0);
  assert.equal((await lookup(a)).reservedPaise, 0);
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  const rows = wb
    .getWorksheet("Carton contents")
    .getSheetValues()
    .filter((r) => r?.[3] === "CASE-01");
  assert.equal(rows.length, 2);
  assert.equal(
    wb
      .getWorksheet("Credit exceptions")
      .getSheetValues()
      .find((r) => r?.[1] === "BOOKSELLER")[10],
    100,
  );
  assert.equal((await lookup(a)).credit.excessPaise, 10000);
  const other = await accept("NO-TRANSFER", [line("BK5", 1)]);
  await assert.rejects(admin("reserveCredit", { reason }, other), {
    code: "CREDIT_LIMIT",
  });
  assert.equal(
    (await read("select amount from credit_relief where request_id=$1", a.id))
      .amount,
    "10000",
  );
  for (const [i, invoice, amountPaise] of [
    [1, first, 25010000],
    [2, done, 25000000],
  ]) {
    const payment = await admin(
      "collection",
      { reference: "PAY-" + i, kind: "BANK", proof: "BANK-" + i, amountPaise },
      { id: invoice.invoiceId, version: 2 },
    );
    await controller("verifyCollection", {}, payment);
  }
  assert.equal(
    (await read("select amount from credit_relief where request_id=$1", a.id))
      .amount,
    "0",
  );
  assert.equal((await lookup(a)).credit.usedPaise, 0);
});

test("one title may span multiple cartons and a duplicate carton rolls back the invoice and holds", async () => {
  const purchase = await admin("purchase", {
    reference: "RESTOCK-CARTONS",
    skuId: "BK1",
    quantity: 4,
    destination: "shop",
    publisher: "P2",
    expectedAt: days(2),
  });
  const signed = await controller("signPurchase", {}, purchase);
  await warehouse(
    "acceptGoods",
    { quantity: 4, reference: "RC-CARTONS" },
    signed,
  );
  const a = await accept("TWOBOX", [line("BK1", 4)]);
  const cartons = [
    { reference: "BOX-A", lines: [qty("BK1", 2)] },
    { reference: "box-a", lines: [qty("BK1", 2)] },
  ];
  const body = { reference: "DEL-BOX", proof: "POD-BOX", cartons };
  await assert.rejects(admin("deliverCreditQuote", body, a), { status: 409 });
  assert.equal((await stock()).held, 0);
  assert.equal((await lookup(a)).reservedPaise, 0);
  cartons[1].reference = "BOX-B";
  const order = await admin("deliverCreditQuote", body, a);
  await post(order);
  assert.equal((await lookup(order)).deliveries[0].cartons.length, 2);
  assert.deepEqual(await stock(), { units: 0, held: 0 });
});
