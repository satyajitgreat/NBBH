// Local, synthetic sorting stress test. No database or service required.
// Use the same computer for comparisons. CI checks correctness without a time limit.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { allocate } from "../packages/sorting.ts";

function measure(count, inbound) {
  const day = "2027-01-04";
  const bins = Array.from({ length: count }, (_, i) => ({
    id: "B" + i,
    label: String(i + 1).padStart(6, "0"),
    due: day,
    school: "School " + i,
    variant: "5",
    recipeId: "R",
    active: true,
    sets: 1,
    items: [{ skuId: "A", title: "Reader", edition: "2027", quantity: 1, placed: 0, sent: 0 }],
  }));
  const stacks = inbound
    ? []
    : bins.map(b => ({ carton: "C" + b.id, skuId: "A", units: 1 }));
  const supply = [{
    skuId: "A",
    publisher: "P",
    free: 0,
    incoming: inbound ? bins.map(() => ({ quantity: 1, eta: day })) : [],
  }];
  const start = performance.now();
  const plan = allocate(bins, stacks, supply, day);
  const elapsed = performance.now() - start;
  assert.equal(plan.needs[0].gap, 0);
  assert.equal(plan.needs[0].timely, inbound ? count : 0);
  assert.equal(plan.needs[0].dock, inbound ? 0 : count);
  assert.equal(plan.surplus.length, 0);
  assert.equal(plan.routes.length, inbound ? 0 : count);
  assert.equal(plan.coverage.length, count);
  for (const [i, target] of plan.coverage.entries()) {
    assert.equal(target.available, inbound ? 0 : 1);
    assert.equal(target.forecast, 1);
    if (!inbound) assert.equal(plan.routes[i].carton, "C" + target.id);
  }
  return Math.round(elapsed);
}

console.table([300, 2000, 4000, 8000].map(bins => ({
  bins,
  cartonMs: measure(bins, false),
  inboundMs: measure(bins, true),
})));
