import { test } from "node:test";
import assert from "node:assert/strict";
import {
  recoverCheckout,
  counterPaise,
} from "../packages/checkout-recovery.ts";
test("cash input stays inside the checkout contract before storage", () => {
  assert.equal(counterPaise("0.01"), 1);
  assert.equal(counterPaise("12.3"), 1230);
  assert.equal(counterPaise("10000000000.00"), 1e12);
  for (const s of ["1.001", "10000000000.01", "-1", "9".repeat(400)])
    assert.throws(() => counterPaise(s));
});
const unseen = async () => ({ state: "NOT_SEEN" });
const posted = { state: "SUCCEEDED", result: { invoiceNumber: "S-1" } };
const reject = (code, status) => async () => {
  throw Object.assign(Error(code), { code, status });
};
test("lost reply recovers original receipt without a second checkout", async () => {
  assert.deepEqual(
    await recoverCheckout(
      async () => posted,
      () => assert.fail(),
    ),
    { receipt: posted.result },
  );
  let calls = 0;
  assert.deepEqual(
    await recoverCheckout(
      async () => (calls++ ? posted : unseen()),
      reject("QUOTE_EXPIRED", 409),
    ),
    { receipt: posted.result },
  );
});
test("only terminal refusals with a second command check allow cash return", async () => {
  for (const [code, status] of [
    ["QUOTE_EXPIRED", 409],
    ["STALE_VERSION", 412],
    ["SHIFT_REQUIRED", 403],
    ["MODE_MISMATCH", 422],
  ]) {
    let reads = 0;
    assert.deepEqual(
      await recoverCheckout(
        async () => {
          reads++;
          return unseen();
        },
        reject(code, status),
      ),
      { refusal: code },
    );
    assert.equal(reads, 2);
  }
  for (const replay of [
    async () => { throw { code: "SHIFT_REQUIRED", status: 403, retryable: true }; },
    async () => { throw { code: "QUOTE_CHANGED", status: 409, retryable: true }; },
    reject("ALREADY_POSTED", 409),
    reject("NETWORK"),
    reject("QUOTE_CHANGED", 503),
    reject("SERVICE_PAUSED", 503),
  ])
    await assert.rejects(recoverCheckout(unseen, replay));
  let calls = 0;
  await assert.rejects(
    recoverCheckout(
      async () => (calls++ ? reject("OFFLINE")() : unseen()),
      reject("QUOTE_EXPIRED", 409),
    ),
    /OFFLINE/,
  );
});
