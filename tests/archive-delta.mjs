import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareArchives } from "../scripts/archive-delta.mjs";
const config = {
  source: "training export",
  fromWatermark: "101",
  toWatermark: "107",
  mappings: ["School A", "School-A"].map((alias) => ({
    alias,
    schoolId: "A",
    proposedBy: "Maker",
    reviewedBy: "Checker",
    reference: "TRAIN-1",
  })),
};
const row = {
  id: "1",
  school: "School A",
  date: "2026-12-01",
  qty: Array(12).fill(null),
  cash: "100.05",
  upi: "10.00",
  customer: "PRIVATE TEST NAME",
};
const run = (a, b, c = config) =>
  compareArchives(...[a, b, c].map((x) => JSON.stringify(x)));
test("read-only historical changes and totals across reviewed aliases are repeatable", () => {
  const a = [row, { ...row, id: 2 }],
    b = [
      { ...row, cash: "90.00" },
      { ...row, id: 3, school: "School-A", upi: 12 },
    ];
  const result = run(a, b);
  assert.deepEqual(result, run(a, b));
  assert.equal(result.postingAllowed, false);
  assert.deepEqual(
    result.changes.map((x) => x.kind),
    ["CHANGED", "REMOVED", "ADDED"],
  );
  assert.deepEqual(
    result.controls.map((x) => [x.method, x.delta]),
    [
      ["cashPaise", -1005],
      ["unverifiedUpiPaise", 200],
    ],
  );
  assert.equal(JSON.stringify(result).includes(row.customer), false);
  assert.deepEqual(run(a, a).changes, []);
});
test("duplicate, conflicting, malformed and unmapped sources cannot produce a delta", () => {
  for (const b of [
    [row, row],
    [row, { ...row, cash: 1 }],
    [{ ...row, school: "Unknown" }],
    [{ ...row, qty: [] }],
  ]) {
    const result = run([row], b);
    assert.equal(result.status, "RESOLVE_EXCEPTIONS");
    assert.equal(result.controls, null);
    assert.equal(result.changes, null);
  }
});
test("reject ambiguous alias decisions, self review and reused watermarks", () => {
  const m = config.mappings[0];
  for (const update of [
    { mappings: [m, m] },
    { mappings: [{ ...m, reviewedBy: " maker " }] },
    { toWatermark: "101" },
  ])
    assert.throws(() => run([], [], { ...config, ...update }));
});

test("CLI preserves isolated inputs, writes once and marks unresolved exceptions", () => {
  const dir = mkdtempSync(join(tmpdir(), "nbbh-training-"));
  const files = ["before", "after", "review", "output"].map((n) =>
    join(dir, n + ".json"),
  );
  const inputs = [[row], [{ ...row, cash: "75.00" }], config].map((data) =>
    JSON.stringify(data),
  );
  inputs.forEach((s, i) => writeFileSync(files[i], s));
  const invoke = () =>
    spawnSync(process.execPath, ["scripts/archive-delta.mjs", ...files], {
      encoding: "utf8",
    });
  assert.equal(invoke().status, 0);
  const first = readFileSync(files[3], "utf8");
  assert.equal(JSON.parse(first).controls[0].delta, -2505);
  assert.notEqual(invoke().status, 0);
  assert.equal(readFileSync(files[3], "utf8"), first);
  inputs.forEach((s, i) => assert.equal(readFileSync(files[i], "utf8"), s));
  files[3] = join(dir, "review-needed.json");
  files[1] = join(dir, "duplicate.json");
  writeFileSync(files[1], JSON.stringify([row, row]));
  assert.equal(invoke().status, 2);
  assert.equal(JSON.parse(readFileSync(files[3], "utf8")).controls, null);
});
