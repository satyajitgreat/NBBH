import { readFileSync } from "node:fs";
import { checkFamilyReceipt } from "./family-receipt.mjs";
import assert from "node:assert/strict";
import { call } from "../packages/api-client/index.ts";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
async function login(userId) {
  const { token } = await call(userId ? "login" : "guestSession", {
    base,
    body: userId ? { userId, password: users[userId] } : {},
  });
  return (op, body = {}, row = {}, query) =>
    call(op, { base, token, body, id: row.id, version: row.version, query });
}
const [family, reviewer, cashier, packer, admin] = await Promise.all(
  [null, "reviewer", "school", "packer", "admin"].map(login),
);
const school = { id: "A" };
async function checkFamilyBill(row, receiptId) {
  const bill = await family("guestBill", {}, row);
  assert.equal(bill.type, "application/pdf");
  checkFamilyReceipt(Buffer.from(await bill.arrayBuffer()), receiptId);
}
async function start() {
  const draft = await family("draft", { eventId: "A" });
  return family(
    "estimate",
    { recipeId: "A-6-Hindi-French", exclude: [] },
    draft,
  );
}
async function approve(quote) {
  const order = await family("submit", { quoteId: quote.quoteId }, quote);
  return reviewer("approve", {}, await reviewer("claim", {}, order));
}
const quote = await start(),
  order = quote.id;
const report = () => admin("familyReport", {}, school, { order });
const list = (query) => admin("familyRegister", {}, school, query);
await assert.rejects(report(), { status: 404 });
for (const other of [family, reviewer, cashier, packer]) {
  for (const op of ["familyReport", "familyRegister"])
    await assert.rejects(
      other(op, {}, school, op === "familyReport" ? { order } : {}),
      { status: 403 },
    );
}
let row = await approve(quote);
await assert.rejects(admin("familyReport", {}, { id: "B" }, { order }), {
  status: 404,
});
await assert.rejects(list({ page: "0" }), { status: 422 });
assert.equal(
  (await list({ grade: "6", q: order.slice(-8), scope: "open" })).rows[0].id,
  order,
);
assert.equal((await list({ grade: "5", q: order })).rows.length, 0);
const held = await report();
assert.equal(held.result, "Pending");
assert.equal(
  held.items.reduce((n, i) => n + i.held, 0),
  5,
);
assert.equal(held.history.find((x) => x.op === "submit").amount, 120000);
row = await family("tender", {}, row);
const { deviceId } = await cashier("me");
const shift = await cashier("openShift", {
  locationId: "A",
  deviceId,
  openingCashPaise: 30000,
});
row = await cashier("cash", { amountPaise: 150000 }, row);
const paid = await report();
assert.equal(paid.receipt.change, 30000);
assert.equal(paid.invoice, null);
assert.deepEqual(paid.ledger, {
  cash: 120000,
  advances: 120000,
  sales: 0,
  cost: 0,
});
row = await packer(
  "pack",
  { books: true, notebooks: true, stationery: true },
  row,
);
const inspect = (proof) => packer("inspectFamilyPickup", { proof });
const replaced = await family("proof", {}, row);
const oldTicket = await inspect(replaced.proof);
const first = await family("proof", {}, replaced);
await assert.rejects(inspect(replaced.proof), { status: 404 });
await assert.rejects(
  packer("handover", { proof: replaced.proof, skuIds: ["BK2"] }, oldTicket),
  { status: 412 },
);
const warehouse = await login("bags");
for (const other of [warehouse, cashier, reviewer, family]) {
  await assert.rejects(other("inspectFamilyPickup", { proof: first.proof }), {
    status: 403,
  });
}
await assert.rejects(inspect("0123456789abcdef"), { status: 422 });
const ticket = await inspect(" " + first.proof.toUpperCase() + " ");
assert.equal(ticket.id, first.id);
assert.equal(ticket.version, first.version);
assert.equal(ticket.totalPaise, 120000);
assert.equal(ticket.groups.length, 1);
assert.equal(ticket.groups[0].classLabel, "6");
assert.equal(
  ticket.groups[0].items.reduce((n, i) => n + i.quantity, 0),
  5,
);
assert(!JSON.stringify(ticket).includes(first.proof));
assert.doesNotMatch(
  JSON.stringify(ticket),
  /"(secret|owner|proof|cashier|seals|childBags)"\s*:/,
);
const safe = JSON.stringify(await report());
assert(!safe.includes(first.proof));
assert.doesNotMatch(
  safe,
  /"(secret|owner|actor|claimant|password|proof|digest|device|cashier|consent|previous)"\s*:/,
);
row = await packer("handover", { proof: first.proof, skuIds: ["BK2"] }, ticket);
await assert.rejects(inspect(first.proof), { status: 404 });
const partial = await report();
assert.equal(partial.result, "Pending");
assert.equal(partial.order.state, "PART_RELEASED");
assert.equal(partial.ledger.advances, 70000);
assert.equal(partial.ledger.sales, 50000);
assert.equal(
  partial.items.reduce((n, i) => n + i.held, 0),
  4,
);
await checkFamilyBill(row, paid.receipt.id);
const second = await family("proof", {}, row);
const nextTicket = await inspect(second.proof);
const rest = nextTicket.groups[0].items.map((i) => i.skuId);
assert.deepEqual(
  rest,
  second.items.filter((x) => !x.released).map((i) => i.skuId),
);
await assert.rejects(
  packer("handover", { proof: first.proof, skuIds: rest }, second),
  { status: 403 },
);
row = await packer(
  "handover",
  { proof: second.proof, skuIds: rest },
  nextTicket,
);
await assert.rejects(inspect(second.proof), { status: 404 });
assert.equal(row.state, "CLOSED");
assert.equal((await report()).result, "Pending");
await cashier(
  "closeShift",
  { countPaise: 150000, pieces: [{ quantity: 3, valuePaise: 50000 }] },
  shift,
);
assert.equal((await report()).result, "Pending");
const count = (await admin("cashDesk")).counts.find((c) => c.id === shift.id);
await admin(
  "signShift",
  {
    verified: true,
    proof: "TEST123",
    reason: "Checked cash and count",
    variancePaise: 0,
  },
  count,
);
const final = await report();
assert.equal(final.result, "Reconciled");
assert.equal(final.history.filter((e) => e.op === "handover").length, 2);
assert.equal(final.history.filter((e) => e.op === "proof").length, 3);
assert.equal(final.drawer.variance, 0);
assert.equal(final.invoice.total, 120000);
assert.equal(final.ledger.advances, 0);
assert.equal(final.ledger.sales, 120000);
assert(final.items.every((i) => i.held === 0 && i.out === i.quantity));
assert(final.checks.every((c) => c.status === "Match"));
// Exercise a bank correction without altering the shared browser fixture.
const { default: pg } = await import("pg");
const { sql } = await import("../dist/apps/api/core.js");
const { familyReport } = await import("../dist/apps/api/family-report.js");
const { signoffDriftSQL } = await import("../packages/shiftEvidence.ts");
const connection = new pg.Client({ connectionString: process.env.DATABASE_URL });
await connection.connect();
try {
  await connection.query("begin");
  const ctx = sql(connection);
  const append = (actor, action, offset = 0) => ctx.all(
    `insert into shift_reviews(shift,revision,actor,action,reason,proof,attempt,expected,counted)
     select id,version-attempt,$2,$3,'Private notes','PRIVATE_REFERENCE',attempt,expected,latest+$4
     from shift_control where id=$1`, shift.id, actor, action, offset);
  const reportAt = () => familyReport(ctx, "A", { order });
  const drift = async () => Number((await ctx.one(signoffDriftSQL)).count);
  // Keep the historical sale, stock and totals intact while checking consent.
  for (const patch of [{kind:"WRONG"}, {exclude:["BK2"]}, {quoteId:order}]) {
    await connection.query("savepoint before_quote");
    await connection.query("update orders set detail=detail || $2::jsonb where id=$1", [order,patch]);
    const mismatch = await reportAt();
    assert.equal(mismatch.result,"Review");
    assert.equal(mismatch.checks.find(c=>c.label==="Accepted quote").status,"Review");
    await connection.query("rollback to before_quote");
  }
  assert.equal((await reportAt()).result,"Reconciled");
  console.log("PASS accepted quote identity, classification and exclusions");
  await append("controller", "REOPEN");
  const reopened = await reportAt();
  assert.equal(reopened.result, "Pending");
  assert.equal(reopened.history.at(-1).op, "reopenShift");
  assert.equal(JSON.stringify(reopened.history).includes("PRIVATE_REFERENCE"), false);
  assert.equal(await drift(), 0);
  await connection.query("savepoint before_sign");
  await append("controller", "SIGN", 100);
  assert.equal(await drift(), 1);
  assert.equal((await reportAt()).result, "Review");
  await connection.query("rollback to before_sign");
  await append("controller", "TAKE");
  await append("admin", "TAKE");
  await append("controller", "SIGN");
  assert.equal(await drift(), 1);
  await connection.query("rollback to before_sign");
  await append("admin", "SIGN");
  const reviewed = await reportAt();
  assert.equal(reviewed.result, "Reconciled");
  assert.deepEqual(reviewed.history.slice(-3).map((e) => e.op), ["signShift", "reopenShift", "signShift"]);
  assert.equal(await drift(), 0);
  console.log("PASS reopened drawer, independent sign-off and historical count checks");
} finally {
  await connection.query("rollback");
  await connection.end();
}

assert.equal(
  (await list({ scope: "collected", q: final.receipt.id })).rows[0].id,
  order,
);
const pdf = await admin("pdf", {}, { id: final.receipt.id });
checkFamilyReceipt(Buffer.from(await pdf.arrayBuffer()), final.receipt.id);
await checkFamilyBill(row, final.receipt.id);
console.log("PASS family invoices at partial and final pickup agree with staff cash tender and change");
// Inline and attachment requests must have identical access controls.
for (const query of [{}, { download: "1" }]) {
  await assert.rejects(reviewer("pdf", {}, { id: final.receipt.id }, query), {
    status: 404,
  });
  await assert.rejects(call("pdf", { base, id: final.receipt.id, query }), {
    status: 401,
  });
}

// Multiple re-approvals of the same SKU must not collide with earlier releases.
let changed = await approve(await start());
for (const sku of ["BK4", "BK3"]) {
  const revision = await family("amend", { remove: [sku] }, changed);
  changed = await approve(revision);
}
await family("withdraw", { reason: "Family no longer needs set" }, changed);
const stopped = await admin("familyReport", {}, school, { order: changed.id });
assert.equal(stopped.result, "Cancelled");
assert(stopped.items.every((i) => i.held === 0 && i.out === 0));
console.log(
  "PASS family register, permissions, split pickup, shift sign-off, PDF change and repeated amendments",
);

const reason = "Verified collection desk and cash records";
async function closeAndSign(drawer, proof, quantity) {
  await cashier("closeShift", {countPaise:quantity*20000, pieces:[{quantity,valuePaise:20000}]},drawer);
  const counted = (await admin("cashDesk")).counts.find(c=>c.id===drawer.id);
  await admin("signShift",{verified:true,proof,reason,variancePaise:0},counted);
}
const newDrawer = openingCashPaise=>cashier("openShift",{locationId:"A",deviceId,openingCashPaise});
const collecting = await newDrawer(0);
const tender = await family("tender",{},await approve(await start()));
const sale = await cashier("cash",{amountPaise:120000},tender);
await closeAndSign(collecting,"COLLECT-01",6);
const returning = await newDrawer(140000);
const request = await family("guestRefund",{reason},sale);
const authorized = await reviewer("decideGuestRefund",{approve:true,reason},request);
const code = await family("refundProof",{},authorized);
await cashier("payGuestRefund",{verified:true,amountPaise:120000,reference:"PAID-02",recipientCode:code.proof},code);
const payoutReport = ()=>admin("familyReport",{},school,{order:sale.id});
const unpaidCount = await payoutReport();
assert.equal(unpaidCount.drawer.status,"SIGNED");
assert.equal(unpaidCount.ledger.advances,0);
assert.equal(unpaidCount.ledger.refunded,120000);
assert.equal(unpaidCount.result,"Pending",JSON.stringify(unpaidCount.checks));
assert.equal(unpaidCount.checks.find(c=>c.label==="Refund shift counts and sign-off").status,"Pending");
await closeAndSign(returning,"RETURN-02",1);
assert.equal((await payoutReport()).result,"Reconciled");
console.log("PASS refund reconciliation waits for both selling and payout shift sign-offs");

const merchandiseDrawer=await newDrawer(70000);
const refund=await cashier("refund",{receiptId:final.receipt.id,invoiceId:row.invoiceId,skuId:"BK2",quantity:1,reason});
await admin("authorize",{},refund);
assert.equal((await report()).result,"Review");
await cashier("confirmReturnPayment",{reference:"CASH-RETURN-03",verified:true,amountPaise:50000},refund);
const stock=await login("bags");
const inspection=await stock("isolateStock",{skuId:"BK2",quantity:1,returnId:refund.id,condition:"GOOD",
  origin:"CUSTOMER_RETURN",reference:"RETURN-BK2-03",reason});
await closeAndSign(merchandiseDrawer,"RETURN-03",1);
const pendingInspection=await report();
assert.equal(pendingInspection.result,"Pending");
assert.equal(pendingInspection.returns[0].pendingInspection,1);
await admin("decideInspection",{outcome:"RESTOCK",reason},inspection);
const settled=await report();
assert.equal(settled.result,"Reconciled",JSON.stringify(settled.checks));
assert.equal(settled.returns[0].cashPaise,-50000);
assert.equal(settled.returns[0].reconciliation,"Match");
assert.deepEqual(settled.ledger,final.ledger);
await checkFamilyBill(row, final.receipt.id);
assert.deepEqual(settled.adjusted,{merchandiseCredits:50000,replacementSales:0,netCash:70000,netSales:70000});
console.log("PASS post-handover return needs payment evidence, signed payout shift and completed inspection");
