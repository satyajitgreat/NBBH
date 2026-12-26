import test from "node:test";
import assert from "node:assert/strict";
import {
  choices,
  simulate,
  startScenario,
} from "../packages/checkout-rehearsal.ts";
const begin = () => startScenario(80000, 5000);
function next(s, action) {
  const event = {
    action,
    id: "event-" + s.history.length,
    attempt: s.attempt,
    amountPaise: s.due,
  };
  const result = simulate(s, event);
  assert.equal(simulate(result, event), result);
  return result;
}
test("Payment and courier replay is idempotent across delivery and retry", () => {
  const result = [
    "start",
    "decline",
    "retry",
    "capture",
    "pack",
    "dispatch",
    "fail",
    "redispatch",
    "deliver",
  ].reduce(next, begin());
  assert.equal(result.step, "DELIVERED");
  assert.equal(result.charged - result.refunded, 85000);
  assert.equal(result.attempt, 2);
  assert.deepEqual(choices(result), []);
  assert.equal(simulate(result, result.history[3]), result);
});
test("Cancellation or a checked courier return refunds exactly once including the test fee", () => {
  for (const path of [
    ["cancel"],
    ["pack", "cancel"],
    ["pack", "dispatch", "fail", "return", "inspect"],
  ]) {
    const result = ["start", "capture", ...path, "refund"].reduce(
      next,
      begin(),
    );
    assert.equal(result.step, "REFUNDED");
    assert.equal(result.charged, result.refunded);
    assert.equal(result.refunded, 85000);
    assert.throws(() => next(result, "refund"));
  }
});
test("Reject stale attempts, incorrect values, conflicting events and early release or refund", () => {
  const s = ["start", "decline", "retry"].reduce(next, begin());
  for (const event of [
    { action: "pack" },
    { action: "refund" },
    { action: "capture", amountPaise: 5 },
    { action: "capture", attempt: 1 },
    { action: "capture", id: s.history[0].id },
  ])
    assert.throws(() =>
      simulate(s, {
        id: "evt",
        attempt: s.attempt,
        amountPaise: s.due,
        ...event,
      }),
    );
  assert.throws(() => startScenario(500, -1));
  assert.throws(() => startScenario(Number.MAX_SAFE_INTEGER, 1));
  const returning = ["capture", "pack", "dispatch", "fail", "return"].reduce(
    next,
    s,
  );
  assert.throws(() => next(returning, "refund"));
});
