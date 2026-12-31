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
import { join, dirname, resolve, sep, relative } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { recoveryTableCount } from "../scripts/recovery-controls.mjs";
import { readEvidence, reviewJson } from "../scripts/review-json.mjs";
import { build } from "../apps/api/build.ts";
import { fingerprint } from "../packages/api-client/index.ts";

test("the API, generated client and operation registers match the 9.38.0 contract", () => {
  const source = readEvidence("packages/contracts/openapi.yaml");
  const { info, paths, components } = reviewJson(source, (_, value) => value);
  const ids = new Set();
  function checkReferences(node) {
    if (!node || typeof node !== "object") return;
    if (Object.hasOwn(node, "$ref")) {
      assert.match(node.$ref, /^#\/components\/(headers|schemas)\/[^/]+$/);
      const [, , group, key] = node.$ref.split("/");
      assert.ok(Object.hasOwn(components[group], key), node.$ref);
    }
    for (const child of Object.values(node)) checkReferences(child);
  }
  checkReferences(components);
  checkReferences(paths);
  for (const [path, methods] of Object.entries(paths)) {
    const names = Array.from(path.matchAll(/\{([^}]+)\}/g), m => m[1]).sort();
    for (const op of Object.values(methods)) {
      assert.ok(op.operationId && !ids.has(op.operationId), path);
      ids.add(op.operationId);
      const parameters = op.parameters ?? [];
      const keys = parameters.map(p => [p.in, p.in === "header" ? p.name.toLowerCase() : p.name].join(":"));
      assert.equal(new Set(keys).size, keys.length, op.operationId);
      const route = parameters.filter(p => p.in === "path");
      assert.deepEqual(route.map(p => p.name).sort(), names, op.operationId);
      for (const p of route) assert.equal(p.required, true, op.operationId);
      for (const rule of op.security) {
        for (const name of Object.keys(rule)) {
          assert.ok(Object.hasOwn(components.securitySchemes, name), op.operationId);
        }
      }
    }
  }
  assert.equal(info.version, "9.38.0");
  assert.equal(build.version, info.version);
  assert.equal(build.contract, createHash("sha256").update(source).digest("hex"));
  assert.equal(fingerprint, build.contract);
  const expected = Object.entries(paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, op]) => [
      op.tags[0], op.operationId, method, path.slice(1), op.description, info.version,
    ]),
  );
  const suites = new Map();
  for (const root of ["tests", "apps/admin"]) {
    for (const name of readdirSync(root).filter(name => name.endsWith(".mjs"))) {
      suites.set(name, [...(suites.get(name) ?? []), join(root, name)]);
    }
  }
  assert.match(
    readFileSync("README.md", "utf8"),
    new RegExp("\\b" + ids.size + " (?:registered )?(?:API )?operations\\b"),
    "README operation count",
  );
  for (const file of ["docs/backend/operations.csv", "docs/frontend/screens.csv"]) {
    const [header, ...lines] = readEvidence(file).trimEnd().split(/\r?\n/);
    const fields = file.endsWith("operations.csv") ? "status" : "screen,status,denial,recovery,test";
    assert.equal(header, "group,operationId,method,path,roles,revision," + fields, file);
    const rows = lines.map(row => row.split(","));
    assert.deepEqual(rows.map(row => row.slice(0, 6)).sort(), expected.sort(), file);
    for (const row of rows) {
      const label = file + " " + row[1];
      if (file.endsWith("operations.csv")) {
        assert.deepEqual(row.slice(6), ["contract"], label);
        continue;
      }
      assert.equal(row.length, 11, label);
      assert.ok(row.slice(6).every(value => value.trim()), label);
      const matches = suites.get(row[10]) ?? [];
      assert.equal(matches.length, 1, label + " requires a unique test file for " + row[10]);
      if (row[7] === "browser-exercised") {
        assert.match(readFileSync(matches[0], "utf8"), /playwright-core/, label);
      }
    }
  }
});

test("local guide links resolve with exact case and existing Markdown headings", () => {
  const guides = [
    ...readdirSync(".").filter(name => name.endsWith(".md")),
    ...readdirSync("docs", {recursive:true}).filter(name => name.endsWith(".md"))
      .map(name => join("docs", name)),
    "packages/print/fonts/README.md",
  ];
  const cache = new Map();
  const lines = file => {
    if (!cache.has(file)) cache.set(file, readEvidence(file).split(/\r?\n/));
    return cache.get(file);
  };
  for (const guide of guides) {
    for (const [index, line] of lines(guide).entries()) {
      for (const [, href] of line.matchAll(/\]\(([^)]+)\)/g)) {
        if (/^(https?:|mailto:)/i.test(href)) continue;
        const [path, anchor] = href.split("#");
        const file = path ? relative(".", resolve(dirname(guide), decodeURIComponent(path))) : guide;
        const label = guide + " line " + (index + 1) + " links to " + href;
        assert.ok(resolve(file).startsWith(process.cwd() + sep), label);
        let parent = ".";
        for (const part of file.split(sep)) {
          assert.ok(readdirSync(parent).includes(part), label);
          parent = join(parent, part);
        }
        if (anchor && file.endsWith(".md")) {
          const slug = decodeURIComponent(anchor);
          assert.ok(lines(file).some(text => /^#+ /.test(text) &&
            text.replace(/^#+ /, "").trim().toLowerCase()
              .replace(/[^\p{L}\p{N} _-]/gu, "").replaceAll(" ", "-") === slug), label);
        }
      }
    }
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
      "README.md",
      "evidence/v9-soak-123.json",
      "evidence/v9-soak-126.json",
      "database/schema.json",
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
      ["evidence/v9-soak-126.json", '"journal_cash": "534000000"', '"journal_cash": "534000001"'],
      ["evidence/v9-soak-126.json", '"archiveSha256": "', '"archiveSha256": "changed'],
      ["docs/V9_PERFORMANCE_REPORT.md", "1,863", "1,864"],
      ["README.md", "377 operations", "90 operations"],
      ["docs/V9_PERFORMANCE_REPORT.md", "1,838", "1,837"],
      ["database/schema.json", '"schemaDigest": "', '"schemaDigest": "stale'],
      ["docs/V9_PRODUCTION_READINESS.md", "v9-queue-pilots-123.json", "missing.json"],
      ["docs/V9_PRODUCTION_READINESS.md", "migration 123 trials", "migration 124 trials"],
      ["docs/V9_PRODUCTION_READINESS.md", "compares " + recoveryTableCount, "compares " + (recoveryTableCount - 1)],
      ["docs/V9_DISASTER_RECOVERY.md", "hashes of " + recoveryTableCount, "hashes of " + (recoveryTableCount - 1)],
      ["docs/ops/service-9.37.md", "070–126", "070–122"],
      ["docs/ops/external-validation.md", "apply through 126", "apply through 122"],
      ["evidence/v9-38-local-controls.json", '"fail": 0', '"fail": 1'],
      ["evidence/v9-38-local-controls.json", '"milestone": "9.38"', '"milestone": "9.37"'],
      ["evidence/v9-38-local-controls.json", '"contractDigest": "', '"contractDigest": "stale'],
      [evidence, "beforeOfflinePricingSha256 ", "obsoletePricingSha256 "],
      [evidence, "beforeStudyRecoverySha256 ", "obsoleteRecoverySha256 "],
      [evidence, "beforeStudyWalkthroughSha256 ", "obsoleteWalkthroughSha256 "],
      [evidence, "beforeStudySourcesSha256 ", "obsoleteSourcesSha256 "],
      [summary, '"beforeOfflinePricingSha256": "', '"beforeOfflinePricingSha256": "stale'],
      [summary, '"beforeStudyRecoverySha256": "', '"beforeStudyRecoverySha256": "stale'],
      [summary, '"beforeStudyWalkthroughSha256": "', '"beforeStudyWalkthroughSha256": "stale'],
      [summary, '"beforeStudySourcesSha256": "', '"beforeStudySourcesSha256": "stale'],
      [summary, '"beforeValidationSha256": "', '"beforeValidationSha256": "stale'],
      [summary, '"beforeTransportSha256": "', '"beforeTransportSha256": "stale'],
      [summary, '"contractSha256": "', '"contractSha256": "stale'],
      [summary, '"familyAccessContractSha256": "', '"familyAccessContractSha256": "stale'],
      [summary, '"tradeContractSha256": "', '"tradeContractSha256": "stale'],
      [summary, '"workContractSha256": "', '"workContractSha256": "stale'],
      [summary, '"staffContractSha256": "', '"staffContractSha256": "stale'],
      [summary, '"migrationDigest": "', '"migrationDigest": "stale'],
      [summary, '"beforeConflictTimeSha256": "', '"beforeConflictTimeSha256": "stale'],
      [summary, '"mergedContractSha256": "', '"mergedContractSha256": "stale'],
      [summary, '"quotationContractSha256": "', '"quotationContractSha256": "stale'],
      [summary, '"priorContractSha256": "', '"priorContractSha256": "stale'],
      [summary, '"quotationMigrationDigest": "', '"quotationMigrationDigest": "stale'],
      [summary, '"migration": 126', '"migration": 123'],
      [summary, '"returnsContractSha256": "', '"returnsContractSha256": "stale'],
      [summary, '"stockContractSha256": "', '"stockContractSha256": "stale'],
      [summary, '"supplierLedgerContractSha256": "', '"supplierLedgerContractSha256": "stale'],
      [summary, '"supplierBankContractSha256": "', '"supplierBankContractSha256": "stale'],
      [summary, '"catalogueContractSha256": "', '"catalogueContractSha256": "stale'],
      [summary, baseline, "missing.json"],
      [summary, '"decision": "HOLD"', '"decision": "RELEASE", "decision": "HOLD"'],
      [summary, '"migration": 126', '"migration": 126.000000000000001'],
      ["evidence/v9-queue-smoke-124.json", '"contract": "9.37.0"', '"contract": "9.38.0"'],
      ["evidence/v9-38-local-controls.json", '"migrationDigest": "', '"migrationDigest": "stale'],
      ["evidence/v9-queue-smoke-124.json", '"pending": "0"', '"pending": "1"'],
      ["evidence/v9-queue-smoke-124.json", '"migration": 124', '"migration": 123'],
      [evidence, summary, "removed"],
    ]) {
      const before = readFileSync(path,"utf8");
      assert.ok(before.includes(from), "Missing fixture token in " + path + " for " + from);
      writeFileSync(join(dir,path),before.replaceAll(from,to));
      const rejected = run();
      assert.equal(rejected.status,1,path);
      assert.match(rejected.stderr, path === "database/schema.json"
        ? /Migration bundle differs from the generated release/
        : /AssertionError|ENOENT|Duplicate JSON field|Expected exact integer/, path);
      writeFileSync(join(dir,path),before);
    }
    for (const change of [
      (s) => (s.contractSha256 = "0".repeat(64)),
      s => delete s.preMerge,
      s => s.decision = "RELEASE",
      s => s.preMerge.decision = "RELEASE",
      s => s.preMerge.migration++,
      s => delete s.recoveryAt123,
      s => s.recoveryAt123.migration++,
      s => s.recoveryAt123.pairs[0].restored = "invalid",
      s => s.recoveryAt123.pairs = s.postMergeRecovery.pairs,
      s => s.preMerge.pilot.latency.push(s.preMerge.pilot.latency[0]),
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
