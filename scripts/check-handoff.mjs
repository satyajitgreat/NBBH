// Validate current release identifiers independently of historical evidence blocks.
import { migrationPlan } from "../database/migrations.mjs";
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
const current = JSON.parse(read(localSummary));
assert.equal(current.candidate, version);
assert.equal(current.contractSha256, hash);
assert.equal(current.migration, Number(migration));
assert.equal(current.operations, operations.length);
assert.equal(current.paths, paths);
assert.equal(current.decision, "HOLD");
assert.equal(current.migrationDigest, candidateDigests().migrationDigest);

// Keep the recorded load, recovery and control results on the build that ran them.
// Check preview binding separately before comparing the quotation and historical contracts.
const baselineVersion = "9.37.0";
assert.equal(current.baseline, "evidence/v9-local-summary-" + baselineVersion + ".json");
const baseline = JSON.parse(read(current.baseline));
const baselineEvidence = read("evidence/v9-verification-" + baselineVersion + ".txt");
const prior = structuredClone(contract);
const freeze = prior.paths["/reports/statement-archive"].post.requestBody.content["application/json"];
const preview = prior.paths["/reports/party-statement"].get.responses[200].content["application/json"];
for (const {schema} of [freeze, preview]) {
  assert.deepEqual(schema.properties.previewDigest, {type:"string",pattern:"^[a-f0-9]{64}$"});
  assert.equal(schema.required.filter(k=>k==="previewDigest").length,1);
  delete schema.properties.previewDigest;
  schema.required=schema.required.filter(k=>k!=="previewDigest");
}
assert.match(freeze.example.previewDigest,/^[a-f0-9]{64}$/);
delete freeze.example.previewDigest;
assert.equal(createHash("sha256").update(JSON.stringify(prior,null,2)).digest("hex"),current.quotationContractSha256);
const additions = [
  ["/admin/school-quotations", "get", "schoolQuotations"],
  ["/admin/school-quotations/save", "post", "saveSchoolQuotation"],
  ["/admin/school-quotations/{id}/school.pdf", "get", "schoolQuotationPdf"],
];
for (const [path, method, id] of additions) {
  const route = prior.paths[path];
  assert.deepEqual(Object.keys(route), [method]);
  assert.equal(route[method].operationId, id);
  assert.equal(route[method].description, "ADMIN");
  delete prior.paths[path];
}
assert.equal(createHash("sha256").update(JSON.stringify(prior, null, 2)).digest("hex"), current.priorContractSha256);
const previous = { ...prior, info: { ...prior.info, version: baselineVersion } };
const previousHash = createHash("sha256").update(JSON.stringify(previous, null, 2)).digest("hex");
assert.equal(baseline.candidate, baselineVersion);
assert.equal(baseline.contractSha256, previousHash, "Unexpected changes to existing operations");
assert.equal(baseline.migration + 1, current.migration);
assert.ok(baselineEvidence.includes(previousHash));
assert.ok(baselineEvidence.includes(current.baseline));
assert.ok(read("docs/ops/external-validation.md").includes("apply through " + migration + "."), "External validation migration mismatch");
const readiness = read("docs/V9_PRODUCTION_READINESS.md");
assert.ok(readiness.includes("../" + evidence) && readiness.includes("../" + localSummary));
const controlPath = "evidence/v9-38-local-controls.json";
assert.ok(readiness.includes("../"+controlPath), "Missing controls report");
const local = JSON.parse(read(controlPath));
assert.equal(local.api,baselineVersion);
assert.equal(version, local.milestone + ".0");
assert.equal(local.migration,baseline.migration);
assert.equal(local.integration.contractDigest,previousHash);
assert.equal(local.integration.operations,operations.length - additions.length);
assert.equal(local.integration.paths,paths - additions.length);
assert.match(local.contractDigest, /^[a-f0-9]{64}$/);
const originalSQL = migrationPlan([]).slice(0,baseline.migration).map(({name,hash}) => [name,hash]);
assert.equal(local.migrationDigest,createHash("sha256").update(JSON.stringify(originalSQL)).digest("hex"));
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
      assert.equal(data.contract,baselineVersion);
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
  assert.equal(baseline.preIntegrationContract,local.contractDigest);
  assert.ok(baselineEvidence.includes(local.contractDigest));
  const report = baseline.preMerge;
  assert.ok(report, "Missing pre-merge results");
  assert.equal(report.candidate,baselineVersion);
  assert.ok(report.migration < baseline.migration);
  assert.ok(baselineEvidence.includes(report.contractSha256));
  assert.deepEqual(baseline.upgradeFixtures,["school","erp","shop","merged","bookshop","local37"]);
  const names = report.recovery.suites.map((s) => s.suite);
  assert.ok(names.length && new Set(names).size === names.length);
  assert.equal(report.groups.recovery.reconciliationReports, 2 * names.length);
  assert.ok(
    report.recovery.suites.every((s) => s.sourceAndRestoreMatch === true),
  );
  {
    const pairs = baseline.postMergeRecovery?.pairs;
    assert.ok(Array.isArray(pairs), "Missing post-merge restore evidence");
    assert.equal(baseline.postMergeRecovery.migration, baseline.migration);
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
  console.log("PASS linked local evidence", baselineVersion, baseline.postMergeRecovery.pairs.length, "recovery pairs");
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
