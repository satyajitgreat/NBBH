import { test } from "node:test";
import assert from "node:assert/strict";
import { routes } from "../packages/contracts/index.ts";
import {
  checkTender,
  checkoutRejected,
  claimCheckout,
  clearCheckout,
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
