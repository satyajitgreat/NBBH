import { test } from "node:test";
import assert from "node:assert/strict";
import { routes } from "../packages/contracts/index.ts";
import {
  checkTender,
  checkoutRejected,
  claimCheckout,
  clearCheckout,
  matchesCounterQuote,
  matchesCheckoutReceipt,
  checkoutLookup,
  readPending,
} from "../apps/admin/pendingCheckout.ts";

const slot = "nbbh:pending:cashier:counter";
const request = (key) => ({
  key,
  version: 1,
  body: {
    shiftId: "shift",
    saleIntentId: "cart",
    quoteId: "quote",
    tenders: [{ kind: "CASH", amountPaise: 120000 }],
    handoverConfirmed: true,
  },
  lines: [],
  bags: [],
});
function store(raw = null) {
  return {
    getItem: () => raw,
    setItem: (_, value) => {
      raw = value;
    },
    removeItem: () => {
      raw = null;
    },
  };
}

test("simultaneous claims preserve one pending entry and stale cleanup leaves a newer checkout alone", async () => {
  const storage = store();
  const outcomes = await Promise.all(
    ["left", "right"].map((key) => claimCheckout(slot, request(key), storage)),
  );
  assert.equal(outcomes.filter(Boolean).length, 1);
  const first = readPending(slot, storage).key;
  assert.equal(await clearCheckout(slot, first, storage), true);
  assert.equal(await claimCheckout(slot, request("later"), storage), true);
  assert.equal(await clearCheckout(slot, first, storage), false);
  assert.deepEqual(readPending(slot, storage), request("later"));
});

test("unreadable recovery records stay in place, blocked storage cannot authorize a new checkout", async () => {
  for (const raw of ["{", "null", "{}", '{"key":"old","body":{}}']) {
    const storage = store(raw);
    assert.equal(readPending(slot, storage), undefined);
    assert.equal(await claimCheckout(slot, request("new"), storage), false);
    assert.equal(await clearCheckout(slot, "old", storage), false);
    assert.equal(storage.getItem(), raw);
  }
  const blocked = {
    getItem() {
      throw Error("unavailable");
    },
  };
  assert.equal(readPending(slot, blocked), undefined);
  await assert.rejects(
    claimCheckout(slot, request("new"), blocked),
    /No request was sent/,
  );
});

test("recovery keeps the original cash command and ignores unrecognized request options", () => {
  const original = request("original");
  const storage = store(JSON.stringify({ ...original, extra: "ignore" }));
  assert.deepEqual(readPending(slot, storage), original);
});

test("damaged or contradictory payments never become replay instructions", async () => {
  const original = request("first");
  for (const patch of [
    { saleIntentId: ".." }, { shiftId: " " }, { quoteId: "" },
    { tenders: [null] }, { tenders: [{ kind: "CARD", amountPaise: 1 }] },
    { tenders: [{ kind: "CARD", amountPaise: 1, reference: "bad slip" }] },
    { tenders: [{ kind: "CASH", amountPaise: -1 }] },
    { tenders: [...original.body.tenders, ...original.body.tenders] },
    { reservationConfirmed: true }, { handoverConfirmed: false },
  ]) {
    const raw = JSON.stringify({ ...original, body: { ...original.body, ...patch } });
    const storage = store(raw);
    assert.equal(readPending(slot, storage), undefined);
    assert.equal(await clearCheckout(slot, original.key, storage), false);
    assert.equal(storage.getItem(), raw);
  }
  const damaged = store();
  const save = damaged.setItem;
  damaged.setItem = (k, v) => save(k, v.replace("120000", "110000"));
  assert.equal(await claimCheckout(slot, original, damaged), false);
});

test("a paid receipt must reconcile with the saved split, reservation and quote", () => {
  const original = request("first");
  original.totalPaise = 125000;
  original.body.tenders.push({ kind: "CARD", reference: "Ref-1", amountPaise: 10000 });
  const receipt = {
    commandId: "first", invoiceNumber: "25/1", invoiceId: "i", receiptId: "r",
    totalPaise: 125000, changePaise: 5000, tenders: original.body.tenders,
    groups: [{ items: [{ skuId: "BK1", quantity: 1, disposition: "HAND_OVER",
      title: "Book", pricePaise: 125000 }] }],
    fulfilmentStatus: "FULFILLED", paymentStatus: "PAID",
  };
  const saved = readPending(slot, store(JSON.stringify(original)));
  assert.deepEqual(saved, original);
  assert.equal(matchesCheckoutReceipt(saved, receipt), true);
  assert.equal(checkoutLookup({ state: "NOT_SEEN" }), undefined);
  assert.equal(checkoutLookup({ state: "SUCCEEDED", result: receipt }), receipt);
  for (const invalid of [null, {}, { state: "UNKNOWN" }, { state: "SUCCEEDED" },
    { state: "NOT_SEEN", result: receipt }, { result: receipt }]) {
    assert.throws(() => checkoutLookup(invalid));
  }
  for (const patch of [
    { commandId: "other" }, { changePaise: 1 }, { totalPaise: 124999, changePaise: 5001 },
    { paymentStatus: "PENDING" }, { invoiceId: "" }, { groups: [] },
    { tenders: [] }, { tenders: [null, null] }, { fulfilmentStatus: "RESERVED" },
    { tenders: [receipt.tenders[0], { ...receipt.tenders[1], reference: "Ref-2" }] },
  ]) assert.equal(matchesCheckoutReceipt(saved, { ...receipt, ...patch }), false);
  delete original.body.handoverConfirmed;
  original.body.reservationConfirmed = true;
  original.body.backorderConfirmed = true;
  const reserved = readPending(slot, store(JSON.stringify(original)));
  assert.equal(matchesCheckoutReceipt(reserved, { ...receipt, fulfilmentStatus: "RESERVED" }), true);
});

test("a same-value swap of books or bags does not confirm a quote or receipt", () => {
  const item = { skuId: "A", title: "Grammar", pricePaise: 1000, quantity: 1, disposition: "HAND_OVER" };
  const bags = [{ id: "B1", items: [item] }, { id: "B2", items: [item] }];
  const groups = bags.map((b, i) => ({ groupId: "C" + i, bagId: b.id, items: b.items }));
  const body = { cartRevision: 1, fulfilmentMode: "IMMEDIATE", groups };
  const quote = { version: 1, fulfilmentMode: "IMMEDIATE", currency: "INR", quoteId: "q",
    expiresAt: "2030-02-01T10:00:00Z", serverTime: "2030-02-01T09:59:00Z", warnings: [],
    totalPaise: 2000, groups };
  const req = { ...request("ticket"), bags };
  const receipt = { ...quote, invoiceNumber: "I/1", invoiceId: "i", receiptId: "r", commandId: "ticket",
    paymentStatus: "PAID", fulfilmentStatus: "FULFILLED", changePaise: 118000, tenders: req.body.tenders };
  assert.equal(matchesCounterQuote(body, quote), true);
  assert.equal(matchesCheckoutReceipt(req, receipt), true);
  for (const changed of [[...groups].reverse(), [groups[0], { ...groups[1],
    items: [{ ...item, skuId: "B" }] }]]) {
    assert.equal(matchesCounterQuote(body, { ...quote, groups: changed }), false);
    assert.equal(matchesCheckoutReceipt(req, { ...receipt, groups: changed }), false);
  }
  for (const patch of [{ serverTime: "?" }, { expiresAt: null }, { version: 2 },
    { totalPaise: 3000 }, { warnings: null }, { currency: "USD" }])
    assert.equal(matchesCounterQuote(body, { ...quote, ...patch }), false);
  const bad = { ...req, bags: [{ ...bags[0], items: [null] }] };
  assert.equal(readPending(slot, store(JSON.stringify(bad))), undefined);
});

test("posted items can arrive in stock order, with every scanned line accounted for once", () => {
  const items = ["B", "A"].map(skuId => ({
    skuId, title: skuId, quantity: 1, pricePaise: 500, disposition: "HAND_OVER",
  }));
  const req = { ...request("sorted"), totalPaise: 1000, lines: items };
  const posted = (lines) => ({
    invoiceId: "inv", invoiceNumber: "IN/1", receiptId: "receipt", commandId: req.key,
    paymentStatus: "PAID", fulfilmentStatus: "FULFILLED", tenders: req.body.tenders,
    totalPaise: 1000, changePaise: 119000, groups: [{ groupId: "G1", items: lines }],
  });
  assert.equal(matchesCheckoutReceipt(req, posted(items.toReversed())), true);
  assert.equal(matchesCheckoutReceipt(req, posted([items[0], items[0]])), false);
  assert.equal(matchesCheckoutReceipt(req, posted([items[1], items[1]])), false);
  const body = { cartRevision: 1, fulfilmentMode: "SEPARATE", groups: [
    { groupId: "G1", items: [items[0], { ...items[1], disposition: "LATER" }] },
  ] };
  const quote = { version: 1, fulfilmentMode: "SEPARATE", currency: "INR", quoteId: "q",
    expiresAt: "2030-02-01T10:00:00Z", serverTime: "2030-02-01T09:59:00Z", warnings: [],
    totalPaise: 1000, groups: body.groups };
  assert.equal(matchesCounterQuote(body, quote), false, "Missing prepaid backorder notice");
  assert.equal(matchesCounterQuote(body, { ...quote, warnings: [" "] }), false);
  assert.equal(matchesCounterQuote(body, { ...quote, warnings: ["A on backorder"] }), true);
});

test("only explicit checkout rejections return the draft to the cashier", () => {
  for (const code of [
    "CARD_SLIP_USED",
    "PROOF_USED",
    "SAMPLE_PENDING",
    "WRONG_REPLACEMENT_ROUTE",
    "STOCK_CONFLICT",
    "QUOTE_EXPIRED",
    "QUOTE_CHANGED",
    "BAG_CONFLICT",
  ]) {
    assert.ok(checkoutRejected({ status: 409, code }));
    assert.equal(checkoutRejected({ status: 500, code }), false);
    assert.equal(checkoutRejected({ code }), false);
  }
  assert.ok(checkoutRejected({ status: 412, code: "STALE_VERSION" }));
  assert.ok(checkoutRejected({ status: 422, code: "MODE_MISMATCH" }));
  for (const error of [
    null,
    new Error("Offline"),
    { status: 500, code: "OUTCOME_UNKNOWN" },
    { status: 409, code: "KEY_REUSED" },
    { status: 409, code: "ALREADY_POSTED" },
    { status: 422, code: "INVALID_INPUT" },
    { status: 409, code: "DUPLICATE" },
    { status: 401, code: "UNAUTHENTICATED" },
    { status: 403, code: "FORBIDDEN" },
  ]) {
    assert.equal(checkoutRejected(error), false);
  }
});

test("counter reference and amount validation match the checkout schema before storage", () => {
  const body = request("attempt").body;
  const allowed = (amountPaise, reference) => {
    const payment =
      reference === undefined
        ? { kind: "CASH", amountPaise }
        : { kind: "CARD", amountPaise, reference };
    const expected = routes.checkout[3].safeParse({
      ...body,
      tenders: [payment],
    }).success;
    if (expected)
      assert.doesNotThrow(() => checkTender(amountPaise, reference));
    else assert.throws(() => checkTender(amountPaise, reference));
    return expected;
  };
  for (const reference of ["Slip_0.1-a", "X".repeat(100)])
    assert.ok(allowed(1, reference));
  for (const reference of ["", " ", "A 1", "A/1", "A!", "X".repeat(101)])
    assert.ok(!allowed(1, reference));
  assert.ok(allowed(1));
  assert.ok(allowed(1e12));
  for (const amount of [0, -1, 1.1, 1e12 + 1, Infinity, NaN]) {
    assert.ok(!allowed(amount));
    assert.ok(!allowed(amount, "A-5"));
  }
});
