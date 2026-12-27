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
assert.equal(
  (await list({ scope: "collected", q: final.receipt.id })).rows[0].id,
  order,
);
const pdf = await admin("pdf", {}, { id: final.receipt.id });
checkFamilyReceipt(Buffer.from(await pdf.arrayBuffer()), final.receipt.id);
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
