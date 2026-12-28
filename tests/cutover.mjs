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
const clean = {
  ok: true,
  bank_reconciled: true,
  controlDigest: "d".repeat(64),
  physical: {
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
  for (const key of counts) {
    for (const v of [1, "1", undefined, null, false, ""])
      assert.deepEqual(blockers({ ...clean, [key]: v }), [key]);
  }
  for (const key of Object.keys(clean.physical))
    assert.deepEqual(
      blockers({ ...clean, physical: { ...clean.physical, [key]: false } }),
      [key],
    );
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

test("production activation stops writers and leaves failed deployments locked",async()=>{
  for(const failure of ["","drain","close","restart","activate"]){
    const log=[];
    const step=name=>()=>{log.push(name);if(name===failure)throw Error(name)};
    const run=()=>frozenActivation({acquire:step("lock"),release:step("release"),stop:step("stop"),
      running:()=>failure==="drain"||failure==="restart"&&log.includes("close")?"api":"",
      close:step("close"),activate:step("activate")});
    if(!failure){await run();assert.deepEqual(log,["lock","stop","close","activate","release"])}
    else{await assert.rejects(run);assert.equal(log.at(-1),"stop");assert.ok(!log.includes("release"));
      if(failure!=="activate")assert.ok(!log.includes("activate"))}
  }
});
