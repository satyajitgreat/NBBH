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
    [row, { ...row, id: " 1 " }],
    [{ ...row, id: "  " }],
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

import { readEvidence, reviewJson } from "../scripts/review-json.mjs";
import { dryRun } from "../scripts/history.mjs";
test("duplicate evidence fields and rounded control amounts cannot pass review", () => {
  const raw = JSON.stringify([row]);
  const configText = JSON.stringify(config);
  assert.throws(() => compareArchives(raw, raw.replace('"cash":', '"c\\u0061sh":0,"cash":'), configText), /Duplicate JSON/);
  assert.throws(() => compareArchives(raw, raw, configText.replace('"source":','"source":"old","source":')), /Duplicate JSON/);
  assert.throws(() => reviewJson('{"paise":100.0000000000000001}'), /integer control/);
  assert.throws(() => reviewJson('{"paise":1e-500}'), /integer control/);
  assert.deepEqual(reviewJson('\ufeff[{"a":"\\"a\\":{}"},{"a":1.00}]'), [{a:'"a":{}'},{a:1}]);
  for (const amount of ["1e-500", "1.0000000000000001", "9007199254740992"]) {
    const result = dryRun(raw.replace("null", amount));
    assert.equal(result.accepted.length, 0);
    assert.deepEqual(result.issues[0].fields, ["qty.0"]);
  }
  assert.equal(dryRun(raw.replace("null","10.00")).accepted.length,1);
});

test("legacy comparison detects changes in numeric metadata without rounding or replacing values", () => {
  const raw = JSON.stringify([{...row, notes:[0.25,-7], extra:"VALUE"}]);
  const source = raw.replace('"VALUE"', "9007199254740993");
  const original = dryRun(source).accepted[0].original;
  assert.equal(JSON.stringify([original]), source);
  for (const revised of [source.replace("0.25","0.75"),source.replace("0993","0992")]) {
    const result = compareArchives(source,revised,JSON.stringify(config));
    assert.equal(result.status,"REVIEW_ONLY");
    assert.equal(result.changes[0].kind,"CHANGED");
    assert.ok(result.controls.every(c=>c.delta===0));
  }
  assert.equal(dryRun(raw.replace("2026-","0000-")).accepted.length,0);
});

test("input decoding preserves the BOM for file digests and refuses malformed UTF-8", () => {
  const dir = mkdtempSync(join(tmpdir(), "nbbh-archive-"));
  const input = join(dir,"input.json");
  const text = "\ufeff" + JSON.stringify([row]);
  writeFileSync(input,text);
  assert.equal(readEvidence(input),text);
  writeFileSync(input,Buffer.concat([Buffer.from('["'),Buffer.from([0xff]),Buffer.from('"]')]));
  assert.throws(()=>readEvidence(input),/utf-8/i);
});
