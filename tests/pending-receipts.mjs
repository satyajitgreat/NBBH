import assert from "node:assert/strict";
import { test } from "node:test";
import {
  prepareCash,
  queueClaim,
  reconnectLedger,
  refreshAllocation,
  restartLedger,
  acknowledge,
  confirmOfflineReceipt,
  confirmOfflineReturn,
  startReturn,
  basket,
} from "../packages/offline.ts";

const time = Date.parse("2030-02-01T01:00:00Z");
const grant = {
  id: "G",
  deviceId: "D",
  shiftId: "S",
  locationId: "A",
  skuId: "H",
  title: "Hindi",
  pricePaise: 10000,
  quantity: 6,
  remaining: 6,
  nextSequence: 1,
  state: "OPEN",
  issuedAt: "2030-02-01T00:00:00Z",
  expiresAt: "2030-02-01T02:00:00Z",
};
function restart(book) {
  const g = book.grant;
  const ticket = {
    userId: "cash",
    base: "site",
    deviceId: g.deviceId,
    grantId: g.id,
    shiftId: g.shiftId,
    locationId: g.locationId,
    expiresAt: g.expiresAt,
  };
  return restartLedger(
    ticket,
    "site",
    "cash",
    book,
    { id: g.id, sequence: g.nextSequence, time: time + 1000 },
    time + 2000,
  );
}
const first = prepareCash({ grant, pending: [] }, 1, 15000, time, "sale-1");
const second = prepareCash(first, 2, 50000, time + 20, "sale-2");
test("phone confirms the invoice, original copies and change before removing a sale", () => {
  const receipt = {
    commandId: "sale-1", receiptId: "r1", invoiceId: "i1", invoiceNumber: "BILL-1",
    totalPaise: 10000, changePaise: 5000, paymentStatus: "PAID", fulfilmentStatus: "FULFILLED",
    offlineNumber: "G-1", groups: basket([grant], [1]).groups,
  };
  for (const patch of [
    { changePaise: 4999 }, { invoiceNumber: "" }, { receiptId: null },
    { fulfilmentStatus: "RESERVED" }, { groups: [] }, { commandId: "sale-2" },
    { groups: basket([{ ...grant, skuId: "Other" }], [1]).groups },
  ]) assert.throws(() => confirmOfflineReceipt(second, { ...receipt, ...patch }), /mismatch/);
  assert.equal(second.pending.length, 2);
  assert.deepEqual(confirmOfflineReceipt(second, receipt).pending, [second.pending[1]]);
});
test("reconnect requires an explicit allocation status before closing stock", async () => {
  const book = startReturn({grant, pending: []}, 6, "original");
  const page = async () => ({ nextCursor: "later", items: [], resetRequired: false });
  for (const reply of [{}, {grant: false}, {grant: {}}, {grant: {...grant, id: ""}},
    {grant: {...grant, lines: null}}, {grant: {...grant, expiresAt: 0}},
    {grant: {...grant, id: "new", remaining: -1}}]) {
    await assert.rejects(reconnectLedger(book, page, async () => reply), /allocation status/i);
    assert.equal(book.closing, "original");
    assert.equal(book.grant.remaining, 6);
  }
  assert.equal((await reconnectLedger(book, page, async () => ({grant: null}))).closing, "CLOSED");
});

test("wrong or incomplete return responses preserve the original stock return", () => {
  const book = { grant, pending: [] };
  const returning = startReturn(book, 6, "original");
  const closed = { id: "G", status: "CLOSED" };
  for (const reply of [undefined, {}, { id: "G", status: "OPEN" }, { ...closed, id: "other" }])
    assert.throws(() => confirmOfflineReturn(returning, reply), /not confirmed/);
  assert.equal(startReturn(returning, 6, "next").closing, "original");
  assert.throws(() => confirmOfflineReturn(book, closed));
  assert.equal(confirmOfflineReturn(returning, closed).grant.remaining, 0);
  assert.equal(book.grant.remaining, 6);
});
function paused(book, snapshot) {
  const before = structuredClone(book);
  const result = refreshAllocation(book, snapshot);
  assert.equal(result.grant.state, "QUARANTINED");
  assert.deepEqual(result.pending, before.pending);
  assert.deepEqual(book, before);
  assert.throws(() => restart(book), /mismatch/);
}
function ack(book) {
  const e = book.pending[0];
  return acknowledge(book, {
    commandId: e.saleIntentId,
    totalPaise: e.totalPaise,
    paymentStatus: "PAID",
    offlineNumber: book.grant.id + "-" + e.sequence,
  });
}
test("A receipt that lost its acknowledgement is checked even when already included in server stock", () => {
  for (const snapshot of [grant, first.grant, second.grant]) {
    const checked = refreshAllocation(second, snapshot);
    assert.equal(checked.grant.state, "OPEN");
    assert.equal(restart(checked).grant.remaining, 3);
    assert.equal(checked.pending.length, 2);
    assert.equal(checked.latest.tenderPaise - checked.latest.totalPaise, 30000);
    for (const change of [
      { totalPaise: 1 },
      { tenderPaise: 9999 },
      { tenderPaise: 20000.2 },
      { tenderPaise: 1e12 + 1 },
      { handoverConfirmed: false },
      { quantities: [1] },
      { shiftId: "wrong" },
      { saleIntentId: "" },
      { saleIntentId: "sale-2" },
      { sequence: 0 },
      { soldAt: "2030-01-31T23:59:59.000Z" },
      { soldAt: grant.expiresAt },
      { soldAt: new Date(time + 100).toISOString() },
    ]) {
      const corrupted = structuredClone(second);
      Object.assign(corrupted.pending[0], change);
      paused(corrupted, snapshot);
    }
  }
});
test("Restart rejects contradictory last receipts, empty sales and quantities above the original grant", () => {
  const wrong = JSON.parse(JSON.stringify(second));
  wrong.latest.tenderPaise += 100;
  paused(wrong, second.grant);
  const missing = structuredClone(second);
  delete missing.latest;
  paused(missing, second.grant);
  for (const change of [
    { quantity: 0, totalPaise: 0 },
    { quantity: 1.5, totalPaise: 15000 },
    { quantity: 4, totalPaise: 40000, tenderPaise: 40000 },
  ]) {
    const wrong = structuredClone(second);
    Object.assign(wrong.pending[0], change);
    paused(wrong, second.grant);
  }
  const lost = structuredClone(second);
  lost.grant.remaining = 4;
  paused(lost, lost.grant);
  const complete = ack(ack(second));
  assert.deepEqual(restart(complete), complete);
  assert.equal(refreshAllocation(complete, complete.grant).grant.state, "OPEN");
});
test("A full discounted bag, a split bag and a previously opened bag replay across every acknowledged prefix", () => {
  const line = (skuId, bagId) => ({
    skuId,
    bagId,
    recipeId: "Class5",
    rateBps: 1000,
    opened: false,
    pricePaise: 10000,
    title: skuId,
    quantity: 1,
    remaining: 1,
  });
  const mixed = {
    ...grant,
    pricePaise: 0,
    lines: [
      line("H", "1"),
      line("B", "1"),
      line("H", "2"),
      line("B", "2"),
      line("H", "3"),
      line("B", "3"),
    ],
  };
  const split = prepareCash(
    { grant: mixed, pending: [] },
    [1, 0, 0, 0, 0, 0],
    10000,
    time,
    "split",
  );
  const full = prepareCash(split, [0, 0, 1, 1, 0, 0], 20000, time + 1, "full");
  assert.equal(full.latest.totalPaise, 18000);
  const both = prepareCash(full, [0, 1, 0, 0, 0, 0], 10000, time + 2, "loose");
  let queued = both;
  const states = [mixed, split.grant, full.grant, both.grant];
  for (let i = 0; i < states.length; i++) {
    for (const snapshot of states.slice(i)) {
      const checked = restart(refreshAllocation(queued, snapshot));
      assert.equal(checked.grant.state, "OPEN");
      assert.deepEqual(
        checked.grant.lines.map((x) => x.remaining),
        [0, 0, 0, 0, 1, 1],
      );
      assert.deepEqual(checked.pending, queued.pending);
    }
    if (queued.pending.length) queued = ack(queued);
  }
  for (const change of [
    { totalPaise: 20000 },
    { tenderPaise: 17999 },
    { quantities: [0, 1, 1, 0, 0, 0] },
    { quantity: 1 },
  ]) {
    const wrong = structuredClone(both);
    Object.assign(wrong.pending[1], change);
    paused(wrong, both.grant);
  }
  const sealed = structuredClone(both);
  sealed.grant.lines[1].opened = false;
  paused(sealed, sealed.grant);
});
test("The 100-copy queue restores its final balance without reissuing stock", () => {
  const initial = { ...grant, quantity: 100, remaining: 100 };
  let book = { grant: initial, pending: [] };
  for (let i = 0; i < 100; i++)
    book = prepareCash(book, 1, 10000, time + i, "sale-" + i);
  const restored = restart(refreshAllocation(book, initial));
  assert.equal(restored.grant.nextSequence, 101);
  assert.equal(restored.grant.remaining, 0);
  assert.equal(restored.grant.state, "OPEN");
  assert.equal(restored.pending.length, 100);
});
test("Only the matching server boundary can restore the local counter", () => {
  for (const snapshot of [
    { ...first.grant, remaining: 6 },
    { ...first.grant, nextSequence: 2.25 },
    { ...second.grant, nextSequence: 4 },
    { ...grant, nextSequence: 0 },
  ]) {
    const held = refreshAllocation(second, snapshot);
    assert.equal(held.grant.state, "QUARANTINED");
    assert.deepEqual(held.pending, second.pending);
  }
  const partial = ack(second);
  assert.equal(refreshAllocation(partial, grant).grant.state, "QUARANTINED");
  assert.equal(refreshAllocation(partial, first.grant).grant.state, "OPEN");
});
test("Unverified reports check the original shift, time, ID and no-handover flag at restart", () => {
  const one = queueClaim(second, "000123456789", 20000, time + 24, "claim-1");
  const two = queueClaim(one, "000123456788", 20000, time + 25, "claim-2");
  assert.deepEqual(restart(two), two);
  for (const change of [
    { claimId: "" },
    { claimId: "claim-2" },
    { claimId: "CLAIM-2" },
    { shiftId: "other" },
    { noHandover: false },
    { amountPaise: 0 },
    { amountPaise: 1.5 },
    { reference: "000123456788" },
    { reference: 123456789012 },
    { observed: grant.expiresAt },
  ]) {
    const bad = structuredClone(two);
    Object.assign(bad.claims[0], change);
    paused(bad, first.grant);
    assert.deepEqual(refreshAllocation(bad, first.grant).claims, bad.claims);
  }
});
