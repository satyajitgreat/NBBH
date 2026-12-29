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
import { verifyPacked } from "./openings.mjs";
const bags = await session("bags"),
  reason = "Supplier and stock checked",
  approve = { approve: true, reason };
const days = (n) => new Date(Date.now() + 86400000 * n).toISOString(),
  expires = days(2);
test("approved plans reduce the shared budget once per title across a group", async () => {
  const approved = [];
  for (const [i, recipeId] of [
    "A-6-Hindi-French",
    "A-6-Bengali-French",
  ].entries()) {
    const row = await bags("requestPacking", {
      reference: "BUDGET-" + i,
      recipeId,
      target: 40,
      reason,
      expires,
    });
    approved.push(await admin("packingDecision", approve, row));
  }
  const plans = ["A-5-Hindi", "A-5-Bengali"].map((recipeId) => ({
    recipeId,
    target: 11,
  }));
  await assert.rejects(
    bags("requestPacking", { plans, reason, expires, reference: "EXCESS" }),
    { code: "STOCK_CONFLICT" },
  );
  for (const row of approved) await bags("cancelPacking", { reason }, row);
});
test("grouped recipes share one component budget and every label keeps its recipe", async () => {
  const plans = ["A-5-Hindi", "A-5-Bengali"].map((recipeId) => ({
    recipeId,
    target: 2,
  }));
  const body = { plans, expires, reference: "GROUP-1", reason };
  await assert.rejects(
    bags("requestPacking", { ...body, plans: [plans[0], plans[0]] }),
    { code: "DUPLICATE_RECIPE" },
  );
  await assert.rejects(
    bags("requestPacking", {
      ...body,
      plans: [plans[0], { ...plans[1], target: 49 }],
    }),
    { code: "PACK_LIMIT" },
  );
  const request = await bags("requestPacking", body);
  await assert.rejects(
    bags("requestPacking", {
      ...plans[1],
      expires,
      reference: "OTHER",
      reason,
    }),
    { code: "OPEN_PACKING_REQUEST" },
  );
  const approved = await admin("packingDecision", approve, request);
  const row = (await bags("packingRequests")).items[0];
  assert.equal(
    row.detail.components.find((c) => c.skuId === "BK2").required,
    4,
  );
  const batch = await bags("fulfilPacking", { checked: true }, approved);
  assert.equal(batch.items.length, 4);
  await verifyPacked(admin, ...batch.items.map((x) => x.id));
  const sheet = await cells(await admin("packingSlipExcel", {}, {...approved,id:approved.id.toUpperCase()}));
  for (const plan of plans)
    assert.equal(sheet.filter((r) => r[2] === plan.recipeId).length, 2);
});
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
test("failed second title rolls back all holds and credit", async () => {
  const a = await accept("SHORT", [line("BK1", 2), line("BK5", 2)]);
  await assert.rejects(admin("reserveCredit", { reason }, a), {
    code: "STOCK_CONFLICT",
  });
  assert.equal((await stock()).held, 0);
  assert.equal((await lookup(a)).reservedPaise, 0);
});
test("credit and stock remain protected through partial posting and unused balance release", async () => {
  const a = await accept("PART", [line("BK1", 2), line("BK5", 1)]);
  await assert.rejects(warehouse("reserveCredit", { reason }, a), {
    status: 403,
  });
  const h = await admin("reserveCredit", { reason }, {...a,id:a.id.toUpperCase()});
  assert.equal(h.id,a.id);
  assert.ok(await read("select from moves where source=$1","credit-hold:"+a.id+":"+a.version));
  assert.equal((await stock()).held, 2);
  const other = await admin("tradeDraft", {
    ...terms,
    reference: "OTHER",
    proof: "OTHER",
    lines: [line("BK1", 1)],
  });
  await assert.rejects(controller("tradeConfirm", {}, other), {
    code: "STOCK_CONFLICT",
  });
  const payload = {
    reference: "SHIP1",
    proof: "POD1",
    lines: [{ skuId: "BK1", quantity: 1 }],
  };
  await assert.rejects(
    admin(
      "deliverCreditQuote",
      { ...payload, lines: [{ skuId: "BK1", quantity: 3 }] },
      h,
    ),
    { code: "OVER_DELIVERY" },
  );
  await assert.rejects(
    admin(
      "deliverCreditQuote",
      { ...payload, lines: [...payload.lines, ...payload.lines] },
      h,
    ),
    { code: "DUPLICATE_SKU" },
  );
  const key = randomUUID(),
    send = () => admin("deliverCreditQuote", payload, h, key);
  const [one, two] = await Promise.all([send(), send()]);
  assert.equal(one.invoiceId, two.invoiceId);
  assert.equal((await lookup(one)).reservedPaise, 30000);
  await assert.rejects(admin("releaseCredit", { reason }, one), {
    code: "POST_PENDING_DELIVERY",
  });
  await assert.rejects(
    admin("deliverCreditQuote", { ...payload, reference: "SHIP2" }, one),
    { status: 409 },
  );
  await post(one);
  const row = await lookup(one);
  assert.equal(row.reservedPaise, 20000);
  assert.equal(row.deliveries.length, 1);
  assert.deepEqual(await stock(), { units: 1, held: 1 });
  const book = new Excel.Workbook();
  await book.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  const rows = (name) =>
    book
      .getWorksheet(name)
      .getSheetValues()
      .filter((r) => r?.[1] === terms.debtor);
  assert.deepEqual(
    rows("Credit balances")[0].slice(2, 6),
    [500000, 100, 200, 499700],
  );
  assert.equal(rows("Party statements")[0][8], 100);
  assert.deepEqual(
    rows("Backorders").map((r) => [r[3], r[4], r[7]]),
    [
      ["SHORT", "ACCEPTED", 2],
      ["SHORT", "ACCEPTED", 2],
      ["PART", "PARTIAL", 1],
      ["PART", "PARTIAL", 1],
    ],
  );
  const short = (await admin("creditQuotes")).items.find(
    (x) => x.reference === "SHORT",
  );
  await admin("releaseCredit", { reason }, short);
  assert.equal((await lookup(short)).state, "RELEASED");
  assert.deepEqual(await stock(), { units: 1, held: 1 });
  const pick = await cells(await admin("creditPickExcel", {}, {...one,id:one.id.toUpperCase()}));
  assert.equal(pick.find((r) => r[1] === "BK1")[3], 1);
  const slip = await cells(
    await admin("challanExcel", {}, { id: one.invoiceId.toUpperCase() }),
  );
  assert.equal(slip.find((r) => r[1] === "Total units")[3], 1);
  for(const [lang,list,challan] of [["hi","माल निकालने की सूची","डिलीवरी चालान"],["bn","পণ্য তোলার তালিকা","ডেলিভারি চালান"]]){
    const translated=await cells(await admin("creditPickExcel",{},{...one,query:{lang}}));
    const delivery=await cells(await admin("challanExcel",{},{id:one.invoiceId,query:{lang}}));
    assert.equal(translated[0][2],list);
    assert.equal(delivery[0][2],challan);
    assert.equal(translated.find(r=>r[1]==="BK1")[3],1);
    assert.ok(!delivery.flat().includes("BK5")&&!delivery.flat().includes(100));
  }
  assert.ok(!slip.flat().includes("BK5") && !slip.flat().includes(100));
  const closed = await admin("releaseCredit", { reason }, {...one,id:one.id.toUpperCase()});
  assert.equal(closed.id,one.id);
  assert.ok(await read("select from moves where source=$1","credit-release:"+one.id));
  assert.equal((await lookup(one)).reservedPaise, 0);
  assert.deepEqual(await stock(), { units: 1, held: 0 });
  await assert.rejects(admin("deliverCreditQuote", payload, closed), {
    status: 409,
  });
});
test("concurrent shipments cannot allocate one physical order twice and the final delivery consumes only its own hold", async () => {
  const a = await accept("SPLIT", [line("BK1", 1), line("BK5", 1)]);
  const send = (reference) =>
    admin(
      "deliverCreditQuote",
      { reference, proof: reference, lines: [{ skuId: "BK1", quantity: 1 }] },
      a,
    );
  const results = await Promise.allSettled([send("SPLIT-A"), send("SPLIT-B")]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(results.find((x) => x.status === "rejected").reason.status, 412);
  const first = results.find((x) => x.status === "fulfilled").value;
  const proof = { reference: "SPLIT-C", proof: "POD-C" };
  await assert.rejects(
    admin(
      "deliverCreditQuote",
      { ...proof, lines: [{ skuId: "BK1", quantity: 1 }] },
      first,
    ),
    { code: "OVER_DELIVERY" },
  );
  const last = await admin("deliverCreditQuote", proof, first);
  await post(last);
  assert.deepEqual(await stock(), { units: 1, held: 1 });
  assert.equal((await lookup(last)).reservedPaise, 10000);
  await post(first);
  assert.deepEqual(await stock(), { units: 0, held: 0 });
  assert.equal((await lookup(last)).reservedPaise, 0);
  assert.equal((await lookup(last)).state, "DELIVERED");
});
test("routed reservations serialize against each other and standalone credit with no stock movement", async () => {
  const route = { debtor: "School-A", channel: "ROUTED" };
  const lines = [line("BK9", 4, 10000000)];
  const orders = await Promise.all(
    ["A", "B"].map((x) => accept("ROUTE-" + x, lines, route)),
  );
  const results = await Promise.allSettled(
    orders.map((a) => admin("reserveCredit", { reason }, a)),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    results.find((r) => r.status === "rejected").reason.code,
    "CREDIT_LIMIT",
  );
  const h = results.find((r) => r.status === "fulfilled").value;
  const draft = await admin("tradeDraft", {
    ...terms,
    ...route,
    lines,
    reference: "ROUTE-X",
    proof: "POD-X",
  });
  await assert.rejects(controller("tradeConfirm", {}, draft), {
    code: "CREDIT_LIMIT",
  });
  const partial = await admin(
    "deliverCreditQuote",
    {
      reference: "ROUTE-1",
      proof: "R1",
      lines: [{ skuId: "BK9", quantity: 1 }],
    },
    h,
  );
  const done = await admin(
    "deliverCreditQuote",
    { reference: "ROUTE-2", proof: "R2" },
    partial,
  );
  await post(done);
  assert.equal((await lookup(h)).reservedPaise, 10000000);
  await post(partial);
  const row = await lookup(h);
  assert.equal(row.state, "DELIVERED");
  assert.equal(row.reservedPaise, 0);
  assert.deepEqual(
    row.deliveries.map((d) => d.lines[0].quantity),
    [1, 3],
  );
  assert.equal(
    (
      await read("select count(*) n from moves where source=any($1)", [
        "credit-hold:" + h.id,
        partial.invoiceId,
        done.invoiceId,
      ])
    ).n,
    "0",
  );
});

test("leave one unposted shipment and one backordered copy for recovery", async () => {
  const accepted = await accept("RECOVERY-PO", [line("BK9", 2)], {
    debtor: "School-A",
    channel: "ROUTED",
  });
  const shipment = await admin(
    "deliverCreditQuote",
    {
      reference: "RECOVERY-DEL",
      proof: "RECOVERY-POD",
      lines: [{ skuId: "BK9", quantity: 1 }],
    },
    accepted,
  );
  const row = await lookup(shipment);
  assert.equal(row.state, "PARTIAL");
  assert.equal(row.reservedPaise, 20000);
  assert.equal(row.deliveries[0].confirmed, false);
});
