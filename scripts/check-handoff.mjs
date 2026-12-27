// Validate current release identifiers independently of historical evidence blocks.
import { candidateDigests } from "./candidate-digests.mjs";
import { recoveryTableCount } from "./recovery-controls.mjs";
import { resolve, sep } from "node:path";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const read = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const source = read("packages/contracts/openapi.yaml");
const contract = JSON.parse(source);
const version = contract.info.version;
const hash = createHash("sha256").update(source).digest("hex");
const operations = Object.values(contract.paths).flatMap((path) =>
  Object.values(path).map((o) => o.operationId),
);
const paths = Object.keys(contract.paths).length;
assert.equal(
  new Set(operations).size,
  operations.length,
  "Repeated operation ID",
);
const files = readdirSync("database")
  .filter((name) => /^\d{3}\.sql$/.test(name))
  .sort();
files.forEach((file, index) =>
  assert.equal(
    file,
    String(index + 1).padStart(3, "0") + ".sql",
    "Migration sequence gap",
  ),
);
const migration = files.at(-1).slice(0, 3);
const evidence = "evidence/v9-verification-" + version + ".txt";
const localSummary = "evidence/v9-local-summary-" + version + ".json";
assert.ok(read("docs/ops/external-validation.md").includes("apply through " + migration + "."), "External validation migration mismatch");
const readiness = read("docs/V9_PRODUCTION_READINESS.md");
const controlPath = "evidence/v9-38-local-controls.json";
assert.ok(readiness.includes("../"+controlPath), "Missing controls report");
const local = JSON.parse(read(controlPath));
assert.equal(local.api,version);
assert.equal(local.migration,Number(migration));
assert.equal(local.integration.contractDigest,hash);
assert.equal(local.integration.operations,operations.length);
assert.equal(local.integration.paths,paths);
assert.match(local.contractDigest, /^[a-f0-9]{64}$/);
assert.equal(local.migrationDigest,candidateDigests().migrationDigest);
assert.equal(local.decision,"HOLD");
for (const suite of [local.full,local.targeted,local.localStaging,local.isolatedProductionProfileAndExternal]) {
  assert.ok(Number.isInteger(suite.tests) && suite.tests > 0);
  assert.equal(suite.tests,suite.pass);
  assert.equal(suite.fail,0);
  assert.equal(suite.skipped,0);
}
assert.ok(readiness.includes("../evidence/"+local.smoke));
assert.equal(local.full.ordinaryReconciliation.ok,true);
assert.ok(readiness.includes("compares " + recoveryTableCount + " financial and operational tables"), "Recovery scope mismatch");
assert.ok(read("docs/ops/service-9.37.md").includes("070–" + migration + " after 069"), "Stale operator migration range");
for (const [, label, href] of readiness.matchAll(/\[([^\]]+)\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
  if (/^https?:\/\//.test(href)) continue;
  const file = resolve("docs", href);
  assert.ok(file.startsWith(resolve(".") + sep) && statSync(file).isFile(), "Missing readiness link " + href);
  const trial = /v9-(?:queue-pilots|queue-smoke|soak)-(\d+)\.json$/.exec(href);
  if (trial) {
    const data = JSON.parse(read(file));
    const actual = data.migration;
    if (href.includes("queue-smoke-")) {
      const {setup,result,afterDrain,latency} = data;
      assert.ok(label.includes("smoke") && setup.rounds === 1 && setup.sessions === 25, "Smoke scope mismatch");
      assert.equal(data.contract,version);
      assert.equal(result.failures,0);
      assert.equal(result.sales,9);
      assert.equal(result.orders,8);
      assert.equal(afterDrain.ok,true);
      assert.equal(afterDrain.pending,"0");
      assert.equal(afterDrain.stockDrift,"0");
      assert.equal(afterDrain.invoices,String(result.sales+result.orders));
      assert.equal(afterDrain.receipts,afterDrain.invoices);
      assert.deepEqual(latency.map(x=>x.operation).sort(),["approval","checkout","guest","queue"]);
      for (const metric of latency)
        assert.equal(metric.count,metric.operation==="checkout"?result.sales:result.orders);
    }
    assert.equal(actual, Number(trial[1]), "Trial migration mismatch");
    assert.ok(actual <= Number(migration) && label.includes("migration " + actual), "Trial label mismatch");
  }
}
assert.ok(read(evidence).includes(localSummary), "Missing local evidence reference");
// Check the consistency of a linked local report. It cannot grant deployment approval.
{
  const current = JSON.parse(read(localSummary));
  assert.equal(current.candidate, version);
  assert.equal(current.contractSha256, hash);
  assert.equal(current.preIntegrationContract,local.contractDigest);
  assert.ok(read(evidence).includes(local.contractDigest));
  assert.equal(current.migration, Number(migration));
  const report = current.preMerge ?? current;
  if (current.preMerge) {
    assert.equal(report.candidate,version);
    assert.ok(report.migration < current.migration);
    assert.ok(read(evidence).includes(report.contractSha256));
    assert.deepEqual(current.upgradeFixtures,["school","erp","shop","merged","bookshop","local37"]);
  }
  const names = report.recovery.suites.map((s) => s.suite);
  assert.ok(names.length && new Set(names).size === names.length);
  assert.equal(report.groups.recovery.reconciliationReports, 2 * names.length);
  assert.ok(
    report.recovery.suites.every((s) => s.sourceAndRestoreMatch === true),
  );
  if (current.preMerge && version === "9.37.0") {
    const pairs = current.postMergeRecovery?.pairs;
    assert.ok(Array.isArray(pairs), "Missing post-merge restore evidence");
    assert.equal(current.postMergeRecovery.migration, Number(migration));
    assert.deepEqual(pairs.map(p => p.suite).sort(), [...names, "controls"].sort());
    for (const pair of pairs) {
      assert.match(pair.source, /^[a-f0-9]{64}$/);
      assert.equal(pair.restored, pair.source, "Restore mismatch for " + pair.suite);
    }
  }
  const { pilot, planning } = report;
  assert.equal(pilot.failures, 0);
  assert.equal(pilot.resources.pending, 0);
  const counts = new Map(pilot.latency.map((s) => [s.operation, s.count]));
  assert.equal(counts.get("checkout"), pilot.sales);
  for (const op of ["approval", "guest", "queue"])
    assert.equal(counts.get(op), pilot.orders);
  assert.ok(planning.sweeps.length > 0);
  for (const sweep of planning.sweeps) {
    assert.equal(sweep.eligible, sweep.generated);
    for (const key of ["missed", "incorrect", "duplicates"])
      assert.equal(sweep[key], 0);
  }
  console.log("PASS linked local evidence", current.postMergeRecovery?.pairs.length ?? names.length, "recovery pairs");
}
for (const file of [
  "docs/backend/handoff.md",
  "docs/frontend/progress.md",
  evidence,
  "docs/V9_PRODUCTION_READINESS.md",
  "NBBH-Progress-V9.md",
]) {
  const header = read(file).split("\n").slice(0, 6).join("\n");
  assert.ok(header.includes(version), file + " release mismatch");
  if (
    file === "docs/backend/handoff.md" ||
    file === "docs/frontend/progress.md" ||
    file === evidence
  )
    assert.ok(header.includes(hash), file + " fingerprint mismatch");
  if (file !== "docs/frontend/progress.md")
    assert.match(
      header,
      new RegExp("(?:through (?:migration )?|001–)" + migration + "\\b"),
      file + " migration mismatch",
    );
  if (file === "docs/backend/handoff.md" || file === evidence) {
    assert.ok(
      header.includes(operations.length + " operations"),
      file + " operation count mismatch",
    );
    assert.ok(header.includes(paths + " paths"), file + " path count mismatch");
  }
}
console.log(
  "PASS handoff",
  version,
  migration,
  operations.length,
  "operations",
  paths,
  "paths",
);
