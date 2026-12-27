import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign, createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { validate, payload, required, pilot, jobs } from "./release.mjs";
const hash = (data) => createHash("sha256").update(data).digest("hex");
import { candidateDigests } from "./candidate-digests.mjs";
import { counts, closeRecord } from "./cutover.mjs";
function setup(ctx, production = false, empty = false) {
  const dir = mkdtempSync(tmpdir() + "/nbbh-test-");
  ctx.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = {
    environment: production ? "production" : "staging",
    region: "ap-south-1",
    account: "000000000000",
    features: ["cash"],
  };
  const m = {
    ...target,
    status: "APPROVED",
    purpose: "pilot",
    previousRelease: null,
    releaseId: "test",
    revision: "a".repeat(40),
    risks: [],
    evidenceMode: "measured",
    artifacts: { mobile: "sha256:" + hash("mobile") },
    checks: [],
    approvals: [],
  };
  for (const name of ["contract", "config", "migration", "plan"])
    m[name + "Digest"] = hash(name);
  for (const k of jobs)
    m.artifacts[k] =
      target.account +
      ".dkr.ecr." +
      target.region +
      ".amazonaws.com/nbbh-" +
      target.environment +
      "-" +
      k +
      "@sha256:" +
      hash(k);
  for (const id of [...required, ...pilot]) {
    writeFileSync(dir + "/" + id, id);
    m.checks.push({
      id,
      expected: "OK",
      observed: "OK",
      path: id,
      status: "PASS",
      role: "review",
      digest: hash(id),
      timestamp: new Date(Date.now() - 10000).toISOString(),
    });
  }
  if (production) {
    Object.assign(m, candidateDigests());
    target.profile = "lightsail";
    target.dbHost = "db.ap-south-1.rds.amazonaws.com";
    const timestamp = new Date(Date.now() - 10000).toISOString();
    const report = closeRecord(
      {
        ok: true,
        bank_reconciled: true,
        controlDigest: hash("snapshot"),
        physical: {
          consistentCounts: true,
          handoverComplete: !empty,
          ...(empty
            ? {
                attempts: 0,
                originals: 0,
                rejections: 0,
                inTransit: 0,
                acknowledged: 0,
                verified: 0,
                replacementsReceived: 0,
                awaitingReturn: 0,
                awaitingReplacement: 0,
              }
            : {}),
          returnsClear: true,
          dockClear: true,
        },
        ...Object.fromEntries(counts.map((k) => [k, "0"])),
      },
      timestamp,
      {
        APP_ENV: m.environment,
        NBBH_RELEASE_ID: m.releaseId,
        NBBH_RELEASE: m.revision,
        DB_HOST: target.dbHost,
      },
    );
    const raw = JSON.stringify(report);
    writeFileSync(dir + "/cutover", raw);
    m.checks.push({
      id: "cutover",
      path: "cutover",
      role: "accounting",
      expected: "Clear",
      observed: empty ? "No school shipments at cutoff" : "Clear",
      status: "PASS",
      digest: hash(raw),
      timestamp,
    });
  }
  target.reviewers = {};
  for (const role of ["technical", "operator", "accounting"]) {
    const signer = role + "-test";
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    target.reviewers[role] = {
      signer,
      publicKey: publicKey.export({ type: "spki", format: "pem" }),
    };
    const a = {
      role,
      signer,
      timestamp: new Date().toISOString(),
      expires: new Date(Date.now() + 3600000).toISOString(),
    };
    a.signature = sign(null, payload(m, a), privateKey).toString("base64");
    m.approvals.push(a);
  }
  return { m, target, dir };
}
test("Lightsail production requires signed, unchanged accounting close evidence", (ctx) => {
  const { m, target, dir } = setup(ctx, true);
  assert.equal(validate(m, target, dir).status, "PASS");
  for (const name of ["contractDigest", "migrationDigest"])
    assert.throws(
      () => validate({ ...m, [name]: hash("stale") }, target, dir),
      /CUTOVER_BUILD_MISMATCH/,
    );
  const close = m.checks.pop();
  assert.throws(() => validate(m, target, dir), /MISSING_CHECK/);
  m.checks.push(close);
  writeFileSync(dir + "/cutover", "{}");
  assert.throws(() => validate(m, target, dir), /EVIDENCE_DIGEST/);
});
test("empty shipment scope requires explicit accounting acknowledgement", (ctx) => {
  const { m, target, dir } = setup(ctx, true, true);
  assert.equal(validate(m, target, dir).status, "PASS");
  m.checks.find((c) => c.id === "cutover").observed = "Clear";
  assert.throws(() => validate(m, target, dir), /EMPTY_HANDOVER_REVIEW/);
});
test("verifier only • independently signed fixture", (ctx) => {
  const { m, target, dir } = setup(ctx);
  assert.equal(validate(m, target, dir).status, "PASS");
});
for (const [name, edit] of Object.entries({
  forgedTarget: (m) => (m.account = "111111111111"),
  missingEvidence: (m, dir) => rmSync(dir + "/restore"),
  changedEvidence: (m, dir) => writeFileSync(dir + "/restore", "other"),
  expired: (m) => (m.approvals[0].expires = new Date(0).toISOString()),
  skippedMobile: (m) => (m.checks = m.checks.filter((c) => c.id !== "devices")),
  failedRestore: (m) =>
    (m.checks.find((c) => c.id === "restore").status = "FAIL"),
  revisionChanged: (m) => (m.revision = "b".repeat(40)),
  simulated: (m) => (m.checks[0].simulated = true),
  changedPlan: (m) => (m.planDigest = hash("other")),
  badSignature: (m) => (m.approvals[0].signature = "bad"),
  changedFeature: (m) => (m.features = ["other"]),
  blankMobile: (m) => delete m.artifacts.mobile,
  stale: (m) => (m.checks[0].timestamp = new Date(0).toISOString()),
  duplicate: (m) => m.checks.push(m.checks[0]),
  held: (m) => (m.status = "BLOCKED"),
})) {
  test("reject " + name, (ctx) => {
    const { m, target, dir } = setup(ctx);
    edit(m, dir);
    assert.throws(() => validate(m, target, dir));
  });
}
for (const op of [
  "plan",
  "deploy",
  "smoke",
  "rollback",
  "reconcile",
  "release-check",
]) {
  test(op + " fails closed without protected target", () => {
    const r = spawnSync(
      process.execPath,
      ["scripts/release.mjs", op, "--env", "staging", "--release", "v1.0.0"],
      { encoding: "utf8", env: {} },
    );
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).reason, "PROTECTED_TARGET_REQUIRED");
  });
}
