import { test } from "node:test";
import assert from "node:assert/strict";
import { target } from "../database/target.mjs";
import { sourceRecoveryDigest } from "../scripts/recovery-controls.mjs";
import {
  frozenActivation,
  counts,
  closeRecord,
  checkClose,
  blockers,
} from "../scripts/cutover.mjs";
test("a local restore requires a successful, drained source with record evidence", () => {
  const report = { ok: true, pending: "0", controlDigest: "a".repeat(64) };
  assert.equal(sourceRecoveryDigest(report), report.controlDigest);
  for (const change of [
    { ok: false },
    { pending: "1" },
    { pending: undefined },
    { controlDigest: undefined },
    { controlDigest: ["a".repeat(64)] },
    { controlDigest: "g".repeat(64) },
    { controlDigest: "0".repeat(63) },
  ]) {
    assert.throws(() => sourceRecoveryDigest({ ...report, ...change }), /Rerun/);
  }
});
const env = {
  APP_ENV: "production",
  NODE_ENV: "production",
  CONTAINER: "yes",
  DB_PROVIDER: "lightsail",
  DB_HOST: "db.ap-south-1.rds.amazonaws.com",
  GUEST_HOST: "nbbh.shop",
  STAFF_HOST: "staff.nbbh.shop",
  NBBH_RELEASE_ID: "v938",
  NBBH_RELEASE: "a".repeat(40),
  DB_ROLE: "app",
};
const secret = (path) => {
  if (path.endsWith("production_approval"))
    return "lightsail nbbh.shop " + env.DB_HOST + " v938 " + env.NBBH_RELEASE;
  if (path.endsWith("db_ca")) return "-----BEGIN CERTIFICATE-----";
  assert.equal(path, "/run/secrets/db_password");
  return "x".repeat(32);
};
test("production database roles require matching release, host, TLS and isolated secrets", () => {
  for (const role of ["app", "report", "migrate"]) {
    const { config } = target({ ...env, DB_ROLE: role }, secret);
    assert.equal(config.user, "nbbh_production_" + role);
    assert.equal(config.host, env.DB_HOST);
    assert.equal(config.ssl.rejectUnauthorized, true);
  }
  for (const bad of [
    { DB_PROVIDER: "" },
    { DB_HOST: "other.ap-south-1.rds.amazonaws.com" },
    { DB_ROLE: "admin" },
    { NBBH_RELEASE_ID: "another" },
    { NBBH_RELEASE: "b".repeat(40) },
    { GUEST_HOST: "staging.nbbh.shop" },
    { CONTAINER: "no" },
    { PGHOST: "127.0.0.1" },
    { APP_ENV: "staging" },
    { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
    { NBBH_DRILL: "disposable" },
  ])
    assert.throws(() => target({ ...env, ...bad }, secret));
  for (const missing of ["db_ca", "production_approval", "db_password"])
    assert.throws(() =>
      target(env, (p) => (p.endsWith(missing) ? "" : secret(p))),
    );
});
test("ECS hosted credentials stay bound to the service, isolated stage and approved revision", () => {
  const ecs = {
    ...env,
    DB_PROVIDER: "ecs",
    AWS_EXECUTION_ENV: "AWS_ECS_FARGATE",
    SERVICE: "api",
    NBBH_ECS_PASSWORD: "x".repeat(32),
    NBBH_ECS_CA: secret("db_ca"),
    NBBH_ECS_APPROVAL: secret("production_approval").replace(
      "lightsail",
      "ecs",
    ),
  };
  for (const [SERVICE, DB_ROLE] of Object.entries({
    api: "app",
    worker: "app",
    report: "report",
    migrate: "migrate",
  })) {
    assert.deepEqual(
      target({ ...ecs, SERVICE, DB_ROLE }),
      target({ ...env, DB_ROLE }, secret),
    );
  }
  const staging = {
    ...ecs,
    APP_ENV: "staging",
    STAFF_HOST: "staff.staging.nbbh.shop",
    GUEST_HOST: "staging.nbbh.shop",
    NBBH_ECS_APPROVAL: undefined,
  };
  assert.equal(target(staging).config.database, "nbbh_staging");
  assert.throws(() =>
    target({ ...staging, NBBH_ECS_APPROVAL: ecs.NBBH_ECS_APPROVAL }),
  );
  for (const bad of [
    { AWS_EXECUTION_ENV: "" },
    { SERVICE: "admin" },
    { DB_ROLE: "migrate" },
    { NBBH_ECS_CA: "" },
    { NBBH_ECS_PASSWORD: "" },
    { NBBH_RELEASE_ID: "old" },
    { DB_HOST: "other.ap-south-1.rds.amazonaws.com" },
    { NBBH_RELEASE: "b".repeat(40) },
    { NBBH_ECS_APPROVAL: secret("production_approval") },
    { SERVICE: "worker", NBBH_ECS_MFA_KEY: "abc" },
    { PGOPTIONS: "x" },
    { DATABASE_URL: "url" },
  ])
    assert.throws(() => target({ ...ecs, ...bad }, secret));
});
const clean = {
  ok: true,
  bank_reconciled: true,
  controlDigest: "d".repeat(64),
  physical: {
    attempts: 3, originals: 2, rejections: 1, inTransit: 0, acknowledged: 2,
    verified: 2, replacementsReceived: 1, awaitingReturn: 0, awaitingReplacement: 0,
    quarantined: 0, missing: 0, inspecting: 0, publisherCases: 0, cartons: 2,
    unchecked: 0, openCartons: 0, openCopies: 0, toPlace: 0,
    consistentCounts: true,
    handoverComplete: true,
    returnsClear: true,
    dockClear: true,
  },
  ...Object.fromEntries(counts.map((k) => [k, "0"])),
};
test("unassigned sibling issues block strict close until reconciled", () => {
  assert.ok(counts.includes("unassigned_sibling_issues"));
  assert.deepEqual(blockers({...clean, unassigned_sibling_issues: "1"}), ["unassigned_sibling_issues"]);
});
test("pending independent family access review blocks cutover", () => {
  const key = "open_guest_access_reviews";
  assert.ok(counts.includes(key));
  assert.deepEqual(blockers({ ...clean, [key]: "1" }), [key]);
  const record = closeRecord(
    { ...clean, [key]: "1" },
    new Date().toISOString(),
    env,
  );
  assert.equal(record.cleared, false);
  assert.deepEqual(record.blocked, [key]);
});
test("strict close rejects each unresolved condition and incomplete reports", () => {
  assert.deepEqual(blockers(clean), []);
  assert.deepEqual(blockers({
    ...clean, physical: { ...clean.physical, attempts: 4, rejections: 2 },
  }), []);
  for (const key of counts) {
    for (const v of [1, "1", undefined, null, false, ""])
      assert.deepEqual(blockers({ ...clean, [key]: v }), [key]);
  }
  for (const key of ["consistentCounts","handoverComplete","returnsClear","dockClear"])
    assert.deepEqual(
      blockers({ ...clean, physical: { ...clean.physical, [key]: false } }),
      [key],
    );
  for (const change of [
    {attempts:4},{verified:1},{originals:0},{replacementsReceived:0},{replacementsReceived:2},{openCopies:1},
    {missing:1},{quarantined:-1},{inspecting:null},{cartons:undefined},{unchecked:"0"}
  ]) assert.ok(blockers({...clean,physical:{...clean.physical,...change}}).includes("physicalEvidence"));
  assert.deepEqual(blockers({ ...clean, ok: false, bank_reconciled: false }), [
    "consistency",
    "bank",
  ]);
});
test("close evidence cannot be transferred between builds, databases, environments or windows", () => {
  const now = Date.now(),
    record = closeRecord(clean, new Date(now).toISOString(), env);
  const verify = (r) =>
    checkClose(
      r,
      {
        environment: "production",
        revision: env.NBBH_RELEASE,
        releaseId: "v938",
      },
      { environment: "production", dbHost: env.DB_HOST },
      now,
    );
  assert.equal(verify(record), clean.controlDigest);
  for (const change of [
    { environment: "test" },
    { host: "another" },
    { revision: "b".repeat(40) },
    { cutoff: new Date(now - 3600000).toISOString() },
    { cutoff: new Date(now + 1).toISOString() },
    { controlDigest: "invalid" },
    { releaseId: "other" },
    { cutoff: [record.cutoff] },
    { cutoff: record.cutoff.replace("T", " ") },
    { noShipments: true },
    { cleared: false },
    { blocked: ["bank"] },
    { unsigned_shifts: "1" },
    { bank_reconciled: false },
  ])
    assert.throws(() => verify({ ...record, ...change }));
});

import { auditSinks } from "../scripts/audit-relay.mjs";
test("production audit destinations are independent and release-specific", () => {
  const config = {
    environment: "production",
    releaseId: env.NBBH_RELEASE_ID,
    alert: {
      url: "https://alerts.example.invalid/alert",
      token: "x".repeat(32),
    },
    archive: {
      url: "https://archive.example.invalid/archive",
      token: "y".repeat(32),
    },
  };
  assert.deepEqual(Object.keys(auditSinks(config, env)), ["alert", "archive"]);
  for (const patch of [
    { environment: "staging" },
    { releaseId: "prior" },
    { alert: { ...config.alert, token: config.archive.token } },
    { alert: { ...config.alert, token: [config.alert.token] } },
    { archive: { ...config.archive, url: config.alert.url } },
  ])
    assert.throws(() => auditSinks({ ...config, ...patch }, env));
});

import { applyClose } from "../scripts/cutover.mjs";
test("deploy rechecks cutoff after migration and rollback skips migration", () => {
  const signed = closeRecord(clean, new Date().toISOString(), env);
  const calls = [];
  const options = {
    manifest: {
      purpose: "deploy",
      environment: "production",
      revision: env.NBBH_RELEASE,
      releaseId: "v938",
    },
    target: { environment: "production", dbHost: env.DB_HOST },
    signed,
    report: () => {
      calls.push("read");
      return signed;
    },
    migrate: () => calls.push("migrate"),
    revalidate: () => calls.push("approve"),
  };
  applyClose(options);
  assert.deepEqual(calls, ["read", "approve", "migrate", "read", "approve"]);
  calls.length = 0;
  applyClose({
    ...options,
    manifest: { ...options.manifest, purpose: "rollback" },
  });
  assert.deepEqual(calls, ["read", "approve"]);
  for (const before of [true, false]) {
    calls.length = 0;
    assert.throws(
      () =>
        applyClose({
          ...options,
          report: () =>
            before || calls.includes("migrate")
              ? { ...signed, controlDigest: "e".repeat(64) }
              : signed,
        }),
      /snapshot changed/,
    );
    assert.equal(calls.includes("migrate"), !before);
  }
});

test("production activation stops writers and leaves failed deployments locked", async () => {
  for (const failure of ["", "drain", "close", "restart", "activate"]) {
    const log = [];
    const step = (name) => () => {
      log.push(name);
      if (name === failure) throw Error(name);
    };
    const run = () =>
      frozenActivation({
        acquire: step("lock"),
        release: step("release"),
        stop: step("stop"),
        running: () =>
          failure === "drain" ||
          (failure === "restart" && log.includes("close"))
            ? "api"
            : "",
        close: step("close"),
        activate: step("activate"),
      });
    if (!failure) {
      await run();
      assert.deepEqual(log, ["lock", "stop", "close", "activate", "release"]);
    } else {
      await assert.rejects(run);
      assert.equal(log.at(-1), "stop");
      assert.ok(!log.includes("release"));
      if (failure !== "activate") assert.ok(!log.includes("activate"));
    }
  }
});

import { createHash } from "node:crypto";
import { compareGceClose } from "../scripts/cutover.mjs";
test("socket pilot requires exact approved bytes, current cluster, build and frozen business controls", () => {
  const now = Date.now();
  const socket = {
    APP_ENV:"production", DB_PROVIDER:"gce-socket",
    NBBH_RELEASE:"a".repeat(40), NBBH_GCE_CLUSTER:"7512345678901234567",
  };
  const saved = closeRecord(clean, new Date(now-5000).toISOString(), socket);
  const live = closeRecord(clean, new Date(now).toISOString(), socket);
  const bytes = Buffer.from(JSON.stringify(saved)+"\n");
  socket.APPROVED_CLOSE_SHA256 = createHash("sha256").update(bytes).digest("hex");
  compareGceClose(bytes,live,socket,now);
  const ambiguous = Buffer.from(bytes.toString().replace('"cleared":true','"cleared":false,"cleared":true'));
  assert.throws(()=>compareGceClose(ambiguous, live, {...socket,
    APPROVED_CLOSE_SHA256:createHash("sha256").update(ambiguous).digest("hex")},now),/Duplicate JSON/);
  assert.throws(() => compareGceClose(bytes.subarray(0,-1),live,socket,now));
  assert.throws(() => compareGceClose(bytes,live,socket,now+3600000));
  for (const change of [
    {APPROVED_CLOSE_SHA256:undefined}, {APP_ENV:"staging"}, {DB_PROVIDER:"lightsail"},
    {NBBH_GCE_CLUSTER:"7512345678901234568"}, {NBBH_GCE_CLUSTER:""},
    {NBBH_RELEASE:"b".repeat(40)},
  ]) assert.throws(() => compareGceClose(bytes,live,{...socket,...change},now));
  for (const change of [
    {controlDigest:"c".repeat(64)}, {unsigned_shifts:"1"}, {cleared:false},
    {physical:{...live.physical,attempts:4}},
    {cutoff:new Date(now-6000).toISOString()},
  ]) assert.throws(() => compareGceClose(bytes,{...live,...change},socket,now));
});
