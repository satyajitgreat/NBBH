// Validate current release identifiers independently of historical evidence blocks.
import { readFileSync, readdirSync } from "node:fs";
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
// Check the consistency of a linked local report. It cannot grant deployment approval.
if (read(evidence).includes(localSummary)) {
  const current = JSON.parse(read(localSummary));
  assert.equal(current.candidate, version);
  assert.equal(current.contractSha256, hash);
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
  console.log("PASS linked local evidence", names.length, "recovery pairs");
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
