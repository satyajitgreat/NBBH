import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign, createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import {
  guardReleaseFiles,
  checkFrozenRelease,
  requireDrained,
  checkTaskRuntime,
  releaseJson,
  validate,
  payload,
  required,
  pilot,
  jobs,
} from "./release.mjs";
test("release input changes invalidate approval even when the manifest is unchanged", () => {
  const paths = [
    "manifest",
    "target",
    "compose",
    "Caddyfile",
    "image.pub",
    "approved",
  ];
  const source = new Map(paths.map((p) => [p, Buffer.from(p)]));
  const guard = guardReleaseFiles(paths, (p) => source.get(p));
  guard.get("target").fill(0);
  assert.equal(guard.get("target").toString(), "target");
  assert.throws(() => guard.get("other"), /UNREVIEWED_RELEASE_FILE/);
  for (const p of paths) {
    source.get(p)[0] ^= 1;
    assert.throws(() => guard.recheck(), /RELEASE_INPUT_CHANGED/);
    source.set(p, Buffer.from(p));
    guard.recheck();
  }
  source.delete("image.pub");
  assert.throws(() => guard.recheck());
});

test("task preflight binds each runtime to its target and only its own secrets", () => {
  for (const environment of ["staging", "production"])
    for (const job of jobs) {
      const t = {
        environment,
        account: "123456789012",
        region: "ap-south-1",
        dbHost: "db.ap-south-1.rds.amazonaws.com",
        variables: { staff: "staff.nbbh.shop", guest: "nbbh.shop" },
      };
      const m = { releaseId: "v938" };
      const role = {
        api: "app",
        worker: "app",
        migrate: "migrate",
        report: "report",
      }[job];
      const { staff, guest } = t.variables;
      const env = {
        APP_ENV: environment,
        SERVICE: job,
        NBBH_RELEASE_ID: "v938",
        STAFF_HOST: staff,
        GUEST_HOST: guest,
        CONTAINER: "yes",
        API_ORIGIN: "http://api.nbbh.internal:4100",
        NBBH_WEB_API: "http://api.nbbh.internal:4100",
      };
      const secrets = [];
      const secret = (key, path) =>
        secrets.push({
          name: "NBBH_ECS_" + key,
          valueFrom:
            "arn:aws:secretsmanager:ap-south-1:123456789012:secret:nbbh-" +
            environment +
            "/runtime/" +
            path +
            "-aBC123",
        });
      if (role) {
        Object.assign(env, {
          DB_PROVIDER: "ecs",
          DB_HOST: t.dbHost,
          DB_ROLE: role,
        });
        secret("PASSWORD", "password_" + role);
        secret("CA", "db_ca");
        if (job === "api") secret("MFA_KEY", "mfa_key");
        if (environment === "production") secret("APPROVAL", "approval");
      }
      const container = {
        name: job,
        essential: true,
        readonlyRootFilesystem: true,
        environment: Object.entries(env).map(([name, value]) => ({
          name,
          value,
        })),
        secrets,
      };
      const check = (patch) =>
        checkTaskRuntime({ ...container, ...patch }, job, m, t);
      check({});
      for (const patch of [
        { privileged: true },
        { command: ["other"] },
        { environmentFiles: [{}] },
        {
          environment: [
            ...container.environment,
            { name: "DATABASE_URL", value: "url" },
          ],
        },
        { environment: [...container.environment, container.environment[0]] },
        { secrets: [...secrets, { name: "DATABASE_URL" }] },
      ])
        assert.throws(() => check(patch), /TASK_RUNTIME/);
      assert.throws(
        () => checkTaskRuntime(container, job, { releaseId: "other" }, t),
        /TASK_RUNTIME/,
      );
      if (role) {
        assert.throws(
          () => check({ secrets: secrets.slice(1) }),
          /TASK_RUNTIME/,
        );
        assert.throws(
          () =>
            checkTaskRuntime(container, job, m, {
              ...t,
              account: "000000000000",
            }),
          /TASK_RUNTIME/,
        );
        assert.throws(
          () => checkTaskRuntime(container, job, m, { ...t, dbHost: "other" }),
          /TASK_RUNTIME/,
        );
        secrets[0].valueFrom = secrets[1].valueFrom;
        assert.throws(() => check({}), /TASK_RUNTIME/);
      }
    }
});
test("production migration requires drained services and live comparison before and after", () => {
  const idle = ["api", "worker"].map((job) => ({
    serviceName: "nbbh-production-" + job,
    status: "ACTIVE",
    desiredCount: 0,
    runningCount: 0,
    pendingCount: 0,
  }));
  const drained = (services = idle) =>
    requireDrained({ failures: [], services }, "nbbh-production");
  drained();
  for (const patch of [
    { desiredCount: 1 },
    { runningCount: 1 },
    { pendingCount: 1 },
    { status: "DRAINING" },
    { serviceName: "other" },
  ])
    assert.throws(
      () => drained([idle[0], { ...idle[1], ...patch }]),
      /WRITERS/,
    );
  const digest = "d".repeat(64);
  const runs = [];
  const once = (job, expected) => {
    assert.equal(expected, job === "report" ? digest : undefined);
    runs.push(job);
  };
  checkFrozenRelease("deploy", () => digest, drained, once);
  checkFrozenRelease("rollback", () => digest, drained, once);
  assert.deepEqual(runs, ["report", "migrate", "report", "report"]);
  runs.length = 0;
  let n = 0;
  assert.throws(
    () =>
      checkFrozenRelease(
        "deploy",
        () => digest,
        () => {
          if (++n === 2) throw Error("restarted");
        },
        once,
      ),
    /restarted/,
  );
  assert.deepEqual(runs, ["report"]);
  assert.throws(
    () =>
      checkFrozenRelease(
        "deploy",
        () => digest,
        drained,
        () => {
          throw Error("mismatch");
        },
      ),
    /mismatch/,
  );
  assert.throws(
    () => checkFrozenRelease("rollback", () => undefined, drained, once),
    /MISSING_CONTROL/,
  );
  n = 0;
  assert.throws(
    () =>
      checkFrozenRelease(
        "deploy",
        () => (++n === 1 ? digest : "a".repeat(64)),
        drained,
        once,
      ),
    /CUTOVER_CHANGED/,
  );
  assert.deepEqual(runs, ["report", "report"]);
  runs.length = 0;
  let host = "original";
  const target = guardReleaseFiles(["target"], () => Buffer.from(host));
  assert.throws(
    () =>
      checkFrozenRelease(
        "deploy",
        () => {
          target.recheck();
          return digest;
        },
        drained,
        (name) => {
          runs.push(name);
          host = "changed";
        },
      ),
    /RELEASE_INPUT_CHANGED/,
  );
  assert.deepEqual(runs, ["report"]);
});
const hash = (data) => createHash("sha256").update(data).digest("hex");
import { candidateDigests } from "./candidate-digests.mjs";
import { counts, closeRecord } from "./cutover.mjs";
function setup(ctx, production = false, empty = false, releaseId = "test") {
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
    releaseId,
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
    target.hostId = m.hostId = "fixture-host";
    target.dbHost = "db.ap-south-1.rds.amazonaws.com";
    const timestamp = new Date(Date.now() - 10000).toISOString();
    const report = closeRecord(
      {
        ok: true,
        bank_reconciled: true,
        controlDigest: hash("snapshot"),
        physical: {
          consistentCounts: true,
          attempts: 3,
          originals: 2,
          rejections: 1,
          inTransit: 0,
          acknowledged: 2,
          verified: 2,
          replacementsReceived: 1,
          awaitingReturn: 0,
          awaitingReplacement: 0,
          quarantined: 0,
          missing: 0,
          inspecting: 0,
          publisherCases: 0,
          cartons: 2,
          unchecked: 0,
          openCartons: 0,
          openCopies: 0,
          toPlace: 0,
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
test("release checks use the selected host and profile ID limits", (ctx) => {
  const { m, target, dir } = setup(ctx, true, false, "a".repeat(81));
  assert.equal(validate(m, target, dir).status, "PASS");
  for (const hostId of [undefined, " ", "other-host", 17]) {
    assert.throws(
      () => validate(m, { ...target, hostId }, dir),
      /LIGHTSAIL_TARGET_MISMATCH/,
    );
  }
  const tooLong = "x".repeat(82);
  assert.throws(
    () => validate({ ...m, releaseId: tooLong }, target, dir),
    /BAD_REVISION/,
  );
  assert.throws(
    () => validate({ ...m, previousRelease: tooLong }, target, dir),
    /PRIOR_REQUIRED/,
  );
  const ecs = setup(ctx, false, false, "b".repeat(91));
  assert.equal(validate(ecs.m, ecs.target, ecs.dir).status, "PASS");
  assert.throws(
    () => validate({ ...ecs.m, releaseId: "PREVIOUS_ID" }, ecs.target, ecs.dir),
    /BAD_REVISION/,
  );
});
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
test("production accounting evidence applies to the separate ECS profile", (ctx) => {
  const { m, target, dir } = setup(ctx, true);
  delete target.profile;
  assert.equal(validate(m, target, dir).status, "PASS");
  m.checks.pop();
  assert.throws(() => validate(m, target, dir), /MISSING_CHECK/);
});
test("release evidence rejects ambiguous JSON and invalid encodings", () => {
  assert.throws(
    () =>
      releaseJson(
        Buffer.from(String.raw`{"status":"HOLD","sta\u0074us":"APPROVED"}`),
      ),
    /Duplicate JSON/,
  );
  assert.throws(() => releaseJson(Buffer.from([34, 255, 34])));
  assert.throws(
    () => releaseJson(Buffer.from('{"cost":1e999}')),
    /INVALID_NUMBER/,
  );
  for (const token of ["4.25", "4.2500", "425e-2"])
    assert.equal(
      releaseJson(Buffer.from('{"budget":' + token + "}")).budget,
      4.25,
    );
  for (const token of ["1e-500", "1.00000000000000001", "4.25000000000000001"])
    assert.throws(
      () => releaseJson(Buffer.from('{"budget":' + token + "}")),
      /INVALID_NUMBER/,
    );
});
test("evidence requires a nonempty regular file even when its hash matches", (ctx) => {
  const { m, target, dir } = setup(ctx);
  const evidence = m.checks[0];
  writeFileSync(dir + "/" + evidence.path, "");
  evidence.digest = hash("");
  assert.throws(() => validate(m, target, dir), /EVIDENCE_DIGEST/);
});
test("explicit release checks match the requested environment and release ID", (ctx) => {
  const { m, target, dir } = setup(ctx);
  target.variables = {
    guest: "staging.nbbh.shop",
    staff: "staff.staging.nbbh.shop",
  };
  writeFileSync(dir + "/target.json", JSON.stringify(target));
  writeFileSync(dir + "/manifest.json", JSON.stringify(m));
  const run = (env, id) =>
    JSON.parse(
      spawnSync(
        process.execPath,
        [
          "scripts/release.mjs",
          "release-check",
          "--manifest",
          dir + "/manifest.json",
          "--env",
          env,
          "--release",
          id,
        ],
        { env: { NBBH_TARGET: dir + "/target.json" }, encoding: "utf8" },
      ).stdout,
    );
  assert.equal(run("staging", m.releaseId).status, "PASS");
  assert.equal(run("production", m.releaseId).reason, "BAD_ENVIRONMENT");
  assert.equal(run("staging", "other").reason, "WRONG_RELEASE");
  m.simulated = 0;
  assert.throws(() => validate(m, target, dir), /EVIDENCE_TYPE/);
  delete m.simulated;
  m.checks[0].simulated = null;
  assert.throws(() => validate(m, target, dir), /CHECK_FAILED/);
});
test("evidence rejects invalid clock and offset fields before signature review", (ctx) => {
  const { m, target, dir } = setup(ctx);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  for (const suffix of ["T24:00:00Z", "T12:00:00+20:00", "T12:00:00+14:01"]) {
    m.checks[0].timestamp = yesterday + suffix;
    assert.throws(() => validate(m, target, dir), /STALE_CHECK/);
  }
});
test("approval timestamps require an explicit timezone", (ctx) => {
  const { m, target, dir } = setup(ctx);
  m.approvals[0].timestamp = m.approvals[0].timestamp.slice(0, -1);
  assert.throws(() => validate(m, target, dir), /APPROVAL_INVALID/);
});
test("release signatures must be canonical base64", (ctx) => {
  const { m, target, dir } = setup(ctx);
  m.approvals[0].signature += "!";
  assert.throws(() => validate(m, target, dir), /BAD_SIGNATURE/);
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
