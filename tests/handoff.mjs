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
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";

test("linked local results reject stale contracts, missing restores, wrong sample counts and duplicate proposals", () => {
  const version = JSON.parse(readFileSync("packages/contracts/openapi.yaml"))
    .info.version;
  const evidence = "evidence/v9-verification-" + version + ".txt";
  const summary = "evidence/v9-local-summary-" + version + ".json";
  if (!readFileSync(evidence, "utf8").includes(summary)) return;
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
      "NBBH-Progress-V9.md",
      ...readdirSync("database")
        .filter((name) => /^\d{3}\.sql$/.test(name))
        .map((name) => "database/" + name),
    ]) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      copyFileSync(file, join(dir, file));
    }
    const baseline = run();
    assert.equal(baseline.status, 0, baseline.stderr);
    for (const change of [
      (s) => (s.contractSha256 = "0".repeat(64)),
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
