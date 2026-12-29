import { test } from "node:test";
import assert from "node:assert/strict";
import { seasonal } from "../packages/seasonal.ts";
test("compares annual repetition against last week and reports the unused final 13 weeks", () => {
  const history = Array.from({ length: 104 }, (_, i) => (i % 52) + 1);
  const result = seasonal(history);
  assert.equal(result.lagWeeks, 52);
  assert.equal(result.nextWeek, 1);
  assert.equal(result.validationMAE, 0);
  history.fill(39, 91);
  const degraded = seasonal(history);
  assert.equal(degraded.lagWeeks, 52);
  assert.equal(degraded.reason, "WORSE_THAN_BASELINE");
  assert.equal(degraded.nextWeek, null);
});
test("ties select baseline and sparse years, missing and invalid counts are withheld", () => {
  const flat = Array(104).fill(9);
  assert.equal(seasonal(flat).lagWeeks, 1);
  assert.equal(seasonal(flat).nextWeek, 9);
  assert.equal(seasonal(flat.fill(0, 0, 45)).reason, "SPARSE");
  assert.throws(() => seasonal(flat.slice(1)));
  assert.throws(() => seasonal(flat.fill(-1)));
  for (const index of [0, 52, 91, 103]) {
    const missing = Array(104).fill(9);
    delete missing[index];
    assert.throws(() => seasonal(missing), /104 complete weekly/);
  }
});
