import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  copyFileSync,
  rmSync,
} from "node:fs";
import { join, dirname, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { recoveryTableCount } from "../scripts/recovery-controls.mjs";
import { build } from "../apps/api/build.ts";
import { fingerprint } from "../packages/api-client/index.ts";

test("the API, generated client and operation registers match the 9.38.0 contract", () => {
  const source = readFileSync("packages/contracts/openapi.yaml", "utf8");
  const { info, paths } = JSON.parse(source);
  assert.equal(info.version, "9.38.0");
  assert.equal(build.version, info.version);
  assert.equal(build.contract, createHash("sha256").update(source).digest("hex"));
  assert.equal(fingerprint, build.contract);
  const ids = Object.values(paths).flatMap(path => Object.values(path).map(op => op.operationId));
  assert.match(
    readFileSync("README.md", "utf8"),
    new RegExp("\\b" + ids.length + " (?:registered )?(?:API )?operations\\b"),
    "README operation count",
  );
  for (const file of ["docs/backend/operations.csv", "docs/frontend/screens.csv"]) {
    const rows = readFileSync(file, "utf8").trimEnd().split(/\r?\n/).slice(1);
    assert.deepEqual(rows.map(row => row.split(",")[1]).sort(), [...ids].sort(), file);
    for (const row of rows) assert.equal(row.split(",")[5], info.version, file);
  }
});

test("local shop, family and warehouse setup guides agree on the API and migration", () => {
  const latest = readdirSync("database")
    .filter((name) => /^\d{3}\.sql$/.test(name))
    .sort()
    .at(-1)
    .slice(0, 3);
  const guides = [
    "README.md",
    "docs/ops/nbbh-shop.md",
    "docs/ops/family-bookshop.md",
    "docs/ops/school-fulfilment.md",
    "docs/ops/carton-sorting.md",
  ];
  const stale = [];
  for (const file of guides) {
    const body = readFileSync(file, "utf8");
    // Historical checksum notes can refer to earlier migrations.
    const targets = Array.from(
      body.matchAll(/\b(?:schema through migration|migrations through) (\d{3})\b/gi),
      (match) => match[1],
    );
    if (!body.includes(build.version) || !targets.length || targets.some((n) => n !== latest))
      stale.push(file);
  }
  assert.deepEqual(stale, [], "Setup requires API " + build.version + " through migration " + latest);
});

test("linked local results reject stale contracts, missing restores, wrong sample counts and duplicate proposals", () => {
  const version = JSON.parse(readFileSync("packages/contracts/openapi.yaml"))
    .info.version;
  const evidence = "evidence/v9-verification-" + version + ".txt";
  const summary = "evidence/v9-local-summary-" + version + ".json";
  const baseline = "evidence/v9-local-summary-9.37.0.json";
  assert.ok(readFileSync(evidence, "utf8").includes(summary));
  const dir = mkdtempSync(join(tmpdir(), "nbbh-handoff-"));
  const run = () =>
    spawnSync(process.execPath, [resolve("scripts/check-handoff.mjs")], {
      cwd: dir,
      encoding: "utf8",
    });
  try {
    for (const file of [
      evidence,
      summary,
      baseline,
      "evidence/v9-verification-9.37.0.txt",
      "packages/contracts/openapi.yaml",
      "docs/backend/handoff.md",
      "docs/frontend/progress.md",
      "docs/V9_PRODUCTION_READINESS.md",
      "docs/ops/service-9.37.md",
      ...Array.from(readFileSync("docs/V9_PRODUCTION_READINESS.md","utf8")
        .matchAll(/\]\(([^)#]+)/g), ([,href]) => href)
        .filter(href => !/^https?:/.test(href)).map(href => join("docs",href)),
      "NBBH-Progress-V9.md",
      ...readdirSync("database")
        .filter((name) => /^\d{3}\.sql$/.test(name))
        .map((name) => "database/" + name),
    ]) {
      assert.ok(resolve(dir,file).startsWith(dir + sep), "Fixture path outside test directory");
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      copyFileSync(file, join(dir, file));
    }
    const initial = run();
    assert.equal(initial.status, 0, initial.stderr);
    for (const [path, from, to] of [
      ["docs/V9_PRODUCTION_READINESS.md", "v9-queue-pilots-123.json", "missing.json"],
      ["docs/V9_PRODUCTION_READINESS.md", "migration 123 trials", "migration 124 trials"],
      ["docs/V9_PRODUCTION_READINESS.md", "compares " + recoveryTableCount + " financial", "compares 0 financial"],
      ["docs/ops/service-9.37.md", "070–125", "070–122"],
      ["docs/ops/external-validation.md", "apply through 125", "apply through 122"],
      ["evidence/v9-38-local-controls.json", '"fail": 0', '"fail": 1'],
      ["evidence/v9-38-local-controls.json", '"milestone": "9.38"', '"milestone": "9.37"'],
      ["evidence/v9-38-local-controls.json", '"contractDigest": "', '"contractDigest": "stale'],
      [summary, '"contractSha256": "', '"contractSha256": "stale'],
      [summary, '"familyAccessContractSha256": "', '"familyAccessContractSha256": "stale'],
      [summary, '"tradeContractSha256": "', '"tradeContractSha256": "stale'],
      [summary, '"workContractSha256": "', '"workContractSha256": "stale'],
      [summary, '"staffContractSha256": "', '"staffContractSha256": "stale'],
      [summary, '"migrationDigest": "', '"migrationDigest": "stale'],
      [summary, '"returnsContractSha256": "', '"returnsContractSha256": "stale'],
      [summary, '"priorContractSha256": "', '"priorContractSha256": "stale'],
      [summary, '"stockContractSha256": "', '"stockContractSha256": "stale'],
      [summary, '"supplierLedgerContractSha256": "', '"supplierLedgerContractSha256": "stale'],
      [summary, '"supplierBankContractSha256": "', '"supplierBankContractSha256": "stale'],
      [summary, '"catalogueContractSha256": "', '"catalogueContractSha256": "stale'],
      [summary, '"quotationContractSha256": "', '"quotationContractSha256": "stale'],
      [summary, '"migration": 125', '"migration": 123'],
      [summary, baseline, "missing.json"],
      ["evidence/v9-queue-smoke-124.json", '"contract": "9.37.0"', '"contract": "9.38.0"'],
      ["evidence/v9-38-local-controls.json", '"migrationDigest": "', '"migrationDigest": "stale'],
      ["evidence/v9-queue-smoke-124.json", '"pending": "0"', '"pending": "1"'],
      ["evidence/v9-queue-smoke-124.json", '"migration": 124', '"migration": 123'],
      [evidence, summary, "removed"],
    ]) {
      const before = readFileSync(path,"utf8");
      assert.ok(before.includes(from), "Missing fixture token in " + path);
      writeFileSync(join(dir,path),before.replaceAll(from,to));
      assert.notEqual(run().status,0,path);
      writeFileSync(join(dir,path),before);
    }
    for (const change of [
      (s) => (s.contractSha256 = "0".repeat(64)),
      s => delete s.preMerge,
      s => delete s.postMergeRecovery,
      s => s.postMergeRecovery.migration--,
      s => s.postMergeRecovery.pairs.pop(),
      s => s.postMergeRecovery.pairs[0].restored = "invalid",
      s => s.preMerge.recovery.suites.pop(),
      s => s.preMerge.recovery.suites[0].sourceAndRestoreMatch = false,
      s => s.preMerge.pilot.sales++,
      s => s.preMerge.planning.sweeps[0].duplicates++,
    ]) {
      const data = JSON.parse(readFileSync(baseline));
      change(data);
      writeFileSync(join(dir, baseline), JSON.stringify(data));
      const result = run();
      assert.equal(result.status, 1);
      assert.match(result.stderr, /AssertionError/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
