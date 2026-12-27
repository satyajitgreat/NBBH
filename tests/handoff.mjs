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

test("linked local results reject stale contracts, missing restores, wrong sample counts and duplicate proposals", () => {
  const version = JSON.parse(readFileSync("packages/contracts/openapi.yaml"))
    .info.version;
  const evidence = "evidence/v9-verification-" + version + ".txt";
  const summary = "evidence/v9-local-summary-" + version + ".json";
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
    const baseline = run();
    assert.equal(baseline.status, 0, baseline.stderr);
    for (const [path, from, to] of [
      ["docs/V9_PRODUCTION_READINESS.md", "v9-queue-pilots-123.json", "missing.json"],
      ["docs/V9_PRODUCTION_READINESS.md", "migration 123 trials", "migration 124 trials"],
      ["docs/V9_PRODUCTION_READINESS.md", "compares 44", "compares 39"],
      ["docs/ops/service-9.37.md", "070–124", "070–122"],
      ["docs/ops/external-validation.md", "apply through 124", "apply through 122"],
      ["evidence/v9-38-local-controls.json", '"fail": 0', '"fail": 1'],
      ["evidence/v9-38-local-controls.json", '"migrationDigest": "', '"migrationDigest": "stale'],
      ["evidence/v9-queue-smoke-124.json", '"pending": "0"', '"pending": "1"'],
      ["evidence/v9-queue-smoke-124.json", '"migration": 124', '"migration": 123'],
      [evidence, summary, "removed"],
    ]) {
      const before = readFileSync(path,"utf8");
      writeFileSync(join(dir,path),before.replaceAll(from,to));
      assert.notEqual(run().status,0,path);
      writeFileSync(join(dir,path),before);
    }
    for (const change of [
      (s) => (s.contractSha256 = "0".repeat(64)),
      ...(version === "9.37.0" ? [
        s => delete s.postMergeRecovery,
        s => s.postMergeRecovery.migration--,
        s => s.postMergeRecovery.pairs.pop(),
        s => s.postMergeRecovery.pairs[0].restored = "invalid",
      ] : []),
      (s) => (s.preMerge ?? s).recovery.suites.pop(),
      (s) => ((s.preMerge ?? s).recovery.suites[0].sourceAndRestoreMatch = false),
      (s) => (s.preMerge ?? s).pilot.sales++,
      (s) => (s.preMerge ?? s).planning.sweeps[0].duplicates++,
    ]) {
      const data = JSON.parse(readFileSync(summary));
      change(data);
      writeFileSync(join(dir, summary), JSON.stringify(data));
      const result = run();
      assert.equal(result.status, 1);
      assert.match(result.stderr, /AssertionError/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
