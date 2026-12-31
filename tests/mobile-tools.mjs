import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validReturnUnits,
  counterRestriction,
  signAddress,
  matchesCounterScan,
  scanLeased,
  scanCode,
  receiptHTML,
} from "../packages/mobile-tools.ts";
test("online scans accept valid printed ISBN separators without fuzzy or proprietary matches", () => {
  const book = {skuId:"BK3",barcode:"978-0-306-40615-7"};
  assert(matchesCounterScan(book, "9780306406157"));
  assert(matchesCounterScan(book, "bk3"));
  assert(matchesCounterScan({...book, barcode:"0-8044-2957-X"}, "080442957x"));
  assert(!matchesCounterScan({...book, suggestion:true}, "9780306406157"));
  assert(!matchesCounterScan({...book, barcode:"978-0-306-40615-8"}, "9780306406158"));
  assert(!matchesCounterScan({...book, barcode:"Ab-123"}, "Ab123"));
  assert(!matchesCounterScan({...book, barcode:"Ab-123"}, "ab-123"));
  assert(!matchesCounterScan(book, "9780306406158"));
});
test("offline scans refuse ambiguous and duplicated seals, overflow and URLs", () => {
  const loose = { skuId: "SKU", remaining: 2, quantity: 2 },
    sealed = { skuId: "B", bagId: "BAG1", remaining: 1, quantity: 1 };
  const lines = [loose, sealed, { ...sealed, skuId: "C" }];
  assert.equal(scanCode(" 0012 "), "0012");
  assert.throws(() => scanCode("https://example.com"));
  const picked = scanLeased(lines, { 0: "1" }, "BAG1");
  assert.deepEqual(picked, { 0: "1", 1: "1", 2: "1" });
  assert.throws(() => scanLeased(lines, picked, "BAG1"));
  assert.throws(() => scanLeased([loose, loose], {}, "SKU"));
  assert.throws(() => scanLeased(lines, {}, "B"));
  assert.throws(() => scanLeased(lines, { 0: "2" }, "SKU"));
  assert.equal(scanLeased(lines, picked, "SKU")[0], "2");
});
test("receipt rendering checks status and net amount and escapes catalogue text", () => {
  const r = {
    receiptId: "R",
    invoiceNumber: "1",
    totalPaise: 90,
    changePaise: 10,
    paymentStatus: "PAID",
    groups: [
      {
        items: [
          {
            skuId: "1",
            title: "<img src=x>",
            quantity: 1,
            pricePaise: 100,
            netPaise: 90,
            disposition: "HAND_OVER",
          },
        ],
      },
    ],
  };
  const html = receiptHTML(r);
  assert.ok(!html.includes("<img") && html.includes("₹0.90"));
  assert.throws(() => receiptHTML({ ...r, totalPaise: 100 }));
  assert.throws(() => receiptHTML({ ...r, paymentStatus: "PENDING" }));
});

test("physical UPI sign scans extract only a single merchant address", () => {
  assert.equal(
    signAddress("upi://pay?pa=Books%40Test&pn=Shop&am=999"),
    "books@test",
  );
  for (const bad of [
    "https://test.invalid/?pa=acct@test",
    "upi://pay?pa=shop@test&PA=other@test",
    "upi://pay?%70a=ok@test&pa=ok@test",
    "upi://pay?pa=ok%ZZtest",
    "upi://pay?pa=x@y",
    "upi://pay?pa=shop@test#bad",
  ])
    assert.throws(() => signAddress(bad));
});

import {
  queueClaim,
  acknowledgeClaim,
  startReturn,
  refreshAllocation,
  prepareCash,
} from "../packages/offline.ts";
test("UPI reports survive restart and grant changes without issuing stock or a receipt", () => {
  const now = Date.now(),
    book = {
      grant: {
        id: "A",
        deviceId: "device",
        shiftId: "shift",
        issuedAt: new Date(now - 1000).toISOString(),
        expiresAt: new Date(now + 10000).toISOString(),
        remaining: 4,
        quantity: 4,
        pricePaise: 1000,
        nextSequence: 1,
        state: "OPEN",
      },
      pending: [],
    };
  for (const invalid of [
    "0123456789",
    "1234567890123",
    "abc",
    "upi://pay",
    "123-56789012",
  ])
    assert.throws(() => queueClaim(book, invalid, 1000, now, "1"));
  assert.throws(() => queueClaim(book, "000000012345", 0, now, "1"));
  assert.throws(() => queueClaim(book, "000000012345", 1000, now + 20000, "1"));
  const queued = queueClaim(book, "000000012345", 1000, now, "1");
  assert.deepEqual(book.grant, queued.grant);
  assert.deepEqual(queued.pending, []);
  assert.equal(queued.latest, undefined);
  assert.throws(() => queueClaim(queued, "000000012345", 1000, now, "2"));
  assert.throws(() => startReturn(queued, 4, "return"));
  const saved = JSON.parse(JSON.stringify(queued));
  for (const next of [null, { ...book.grant, id: "B" }]) {
    const held = refreshAllocation(saved, next);
    assert.equal(held.grant.state, "QUARANTINED");
    assert.equal(held.claims[0].claimId, "1");
  }
  const synced = refreshAllocation(saved, book.grant);
  assert.throws(() => acknowledgeClaim(synced, { id: "1", state: "PAID" }));
  assert.throws(() =>
    acknowledgeClaim(synced, { id: "2", state: "UNVERIFIED" }),
  );
  const second = queueClaim(synced, "000000012346", 1000, now + 1, "2");
  const otherSale = prepareCash(second, 1, 1000, now + 2, "sale");
  assert.equal(otherSale.claims.length, 2);
  const rest = acknowledgeClaim(otherSale, { id: "1", state: "UNVERIFIED" });
  assert.equal(rest.claims[0].claimId, "2");
  assert.equal(rest.pending.length, 1);
  assert.equal(rest.grant.remaining, 3);
});

import { exchangeCash } from "../packages/exchange-cash.ts";
test("exchange tender and change must both be countable", () => {
  assert.deepEqual(exchangeCash("300.50", 29950), {
    cashReceivedPaise: 30050,
    changePaise: 100,
  });
  assert.equal(exchangeCash("300.10", 29999), null);
  assert.equal(exchangeCash("300.10", 30000), null);
  assert.equal(exchangeCash("300", 29999), null);
  for (const input of [
    "-1",
    "1.001",
    "1e3",
    "299.98",
    "10000000000.01",
    "0",
    "",
  ])
    assert.equal(exchangeCash(input, 30000), null);
  assert.equal(exchangeCash("500", 0), null);
  assert.equal(exchangeCash("500", -100), null);
});

test("an observed service stop survives offline restart until a fresh open signal", async () => {
  const cache = new Map(),
    store = {
      getItemAsync: async (k) => cache.get(k) ?? null,
      setItemAsync: async (k, v) => cache.set(k, v),
      deleteItemAsync: async (k) => cache.delete(k),
    };
  let mode,
    reads = 0;
  const read = async () => {
    reads++;
    if (!mode) throw TypeError("Network request failed");
    return { mode };
  };
  const first = counterRestriction(store, read);
  assert.equal(await first(), false);
  mode = "HOLD";
  assert.deepEqual(await Promise.all([first(), first()]), [true, true]);
  assert.equal(reads, 2);
  mode = null;
  const restarted = counterRestriction(store, read);
  assert.equal(await restarted(), true);
  mode = "PICKUP_ONLY";
  assert.equal(await restarted(), true);
  mode = "OPEN";
  assert.equal(await restarted(), false);
  mode = null;
  assert.equal(await counterRestriction(store, read)(), false);
});

test("an in-flight open probe cannot erase a newer transaction pause", async () => {
  const values = new Map(),
    store = {
      getItemAsync: async (k) => values.get(k) ?? null,
      setItemAsync: async (k, v) => values.set(k, v),
      deleteItemAsync: async (k) => values.delete(k),
    };
  const started = Promise.withResolvers(),
    response = Promise.withResolvers();
  const checking = counterRestriction(store, () => {
    started.resolve();
    return response.promise;
  });
  const earlier = checking();
  await started.promise;
  await checking.mark();
  response.resolve({ mode: "OPEN" });
  assert.equal(await earlier, true);
  const offline = counterRestriction(store, async () => {
    throw TypeError("offline");
  });
  assert.equal(await offline(), true);
  assert.equal(
    await counterRestriction(store, async () => ({ mode: "OPEN" }))(),
    false,
  );
  assert.equal(
    await counterRestriction(store, async () => {
      throw TypeError("offline");
    })(),
    false,
  );
});

test("return quantity must be whole, in contract range and still issued",()=>{
  for(const value of ["", "0", "-1", "+1", "1.0", "2e1", "0x10", " 1", "100001"])
    assert.equal(validReturnUnits(value, 200000),false);
  assert.ok(validReturnUnits("100000",100000));
  assert.ok(validReturnUnits("1",1));
  assert.equal(validReturnUnits("2",1),false);
  assert.equal(validReturnUnits("1",NaN),false);
});
