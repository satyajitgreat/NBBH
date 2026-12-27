import { createHash, createPublicKey, verify } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  realpathSync,
  mkdirSync,
  existsSync,
} from "node:fs";
import { parseArgs } from "node:util";
import { execFileSync } from "node:child_process";
import { dirname, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { candidateDigests } from "./candidate-digests.mjs";
import { checkClose } from "./cutover.mjs";
import { checkShopHosts } from "./shop-hosts.mjs";

export const jobs = ["worker", "api", "admin", "customer", "migrate", "report"];
export const required = [
  "target",
  "local",
  "build",
  "security",
  "compatibility",
  "migration",
  "restore",
  "rollback",
  "cost",
  "backup",
  "runtime",
];
export const pilot = [
  "devices",
  "guest",
  "finance",
  "outage",
  "load",
  "operations",
  "optional",
  "accounting",
  "staging",
  "signoff",
];
const hash = (v) => createHash("sha256").update(v).digest("hex");
const json = (f) => JSON.parse(readFileSync(f, "utf8"));
const digest = (f) => hash(readFileSync(f));
const hex = /^[a-f0-9]{64}$/;
const validId = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,90}$/;
const safe = (ok, key) => {
  if (!ok) throw new Error(key);
};
const text = (v) => typeof v === "string" && v.trim().length > 0;
const age = (t) => Date.now() - Date.parse(t);
export const canonical = (x) =>
  JSON.stringify(x, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
export function payload(m, a) {
  const { approvals, ...body } = m;
  return Buffer.from(
    canonical({
      body,
      role: a.role,
      signer: a.signer,
      timestamp: a.timestamp,
      expires: a.expires,
    }),
  );
}
function targets(m, t) {
  safe(
    ["staging", "production"].includes(t.environment) &&
      /^\d{12}$/.test(t.account) &&
      /^[a-z]{2}-[a-z]+-\d$/.test(t.region),
    "TARGET_INVALID",
  );
  for (const key of ["environment", "account", "region"])
    safe(m[key] === t[key], "TARGET_MISMATCH");
  safe(
    validId.test(m.releaseId) &&
      text(m.releaseId) &&
      /^[a-f0-9]{40}$/.test(m.revision),
    "BAD_REVISION",
  );
  for (const key of ["contractDigest", "migrationDigest", "configDigest"])
    safe(hex.test(m[key]), "MISSING_DIGEST");
  safe(
    Array.isArray(m.features) &&
      new Set(m.features).size === m.features.length &&
      m.features.every(text) &&
      canonical(m.features) === canonical(t.features),
    "FEATURE_MISMATCH",
  );
  for (const job of jobs) {
    const base =
      t.account +
      ".dkr.ecr." +
      t.region +
      ".amazonaws.com/nbbh-" +
      t.environment +
      "-" +
      job +
      "@sha256:";
    const uri = m.artifacts?.[job];
    safe(
      text(uri) && uri.startsWith(base) && hex.test(uri.slice(base.length)),
      "ARTIFACT_MISMATCH",
    );
  }
  safe(/^sha256:[a-f0-9]{64}$/.test(m.artifacts.mobile), "MOBILE_REQUIRED");
}
export function validate(m, t, dir) {
  targets(m, t);
  safe(
    ["deploy", "rollback", "pilot"].includes(m.purpose) &&
      m.status === "APPROVED" &&
      Array.isArray(m.risks) &&
      m.risks.length === 0,
    "HOLD",
  );
  safe(
    hex.test(m.planDigest) && !m.simulated && m.evidenceMode === "measured",
    "EVIDENCE_TYPE",
  );
  safe(
    m.previousRelease === null ||
      (text(m.previousRelease) && validId.test(m.previousRelease)),
    "PRIOR_REQUIRED",
  );
  const all = m.environment === "production" || m.purpose === "pilot";
  const ids = [...required, ...(all ? pilot : [])];
  const strictClose =
    t.profile === "lightsail" && m.environment === "production";
  if (strictClose) ids.push("cutover");
  if (m.purpose === "rollback") ids.push("rollback-target");
  const checks = m.checks;
  safe(
    Array.isArray(checks) &&
      new Set(checks.map((x) => x.id)).size === checks.length &&
      ids.every((id) => checks.some((c) => c.id === id)),
    "MISSING_CHECK",
  );
  for (const c of checks) {
    safe(
      c.status === "PASS" &&
        !c.simulated &&
        [c.id, c.expected, c.observed, c.path, c.role].every(text) &&
        !/(simulat|mock|untested|skipped|placeholder)/i.test(c.observed),
      "CHECK_FAILED",
    );
    safe(
      age(c.timestamp) >= 0 &&
        age(c.timestamp) < (c.id === "backup" ? 3600 : 604800) * 1000,
      "STALE_CHECK",
    );
    const path = realpathSync(resolve(dir, c.path));
    safe(
      path.startsWith(realpathSync(dir) + sep) &&
        hex.test(c.digest) &&
        digest(path) === c.digest,
      "EVIDENCE_DIGEST",
    );
  }
  if (strictClose) {
    const inputs = candidateDigests();
    safe(
      m.contractDigest === inputs.contractDigest &&
        m.migrationDigest === inputs.migrationDigest,
      "CUTOVER_BUILD_MISMATCH",
    );
    const check = checks.find((c) => c.id === "cutover");
    const record = json(resolve(dir, check.path));
    safe(
      check.role === "accounting" && check.timestamp === record.cutoff,
      "CUTOVER_REVIEW",
    );
    if (record.noShipments || record.physical?.handoverComplete === false)
      safe(
        check.observed === "No school shipments at cutoff",
        "EMPTY_HANDOVER_REVIEW",
      );
    checkClose(record, m, t);
  }
  const roles = all
    ? ["technical", "operator", "accounting"]
    : ["technical", "operator"];
  const identities = new Set(),
    keys = new Set();
  safe(m.approvals?.length === roles.length, "APPROVALS_REQUIRED");
  for (const role of roles) {
    const a = m.approvals.find((v) => v.role === role);
    safe(
      a &&
        text(a.signer) &&
        a.signer === t.reviewers[role].signer &&
        age(a.timestamp) >= 0 &&
        age(a.timestamp) < 86400000 &&
        age(a.expires) < 0 &&
        Date.parse(a.expires) - Date.parse(a.timestamp) <= 86400000 &&
        checks.every((c) => Date.parse(c.timestamp) <= Date.parse(a.timestamp)),
      "APPROVAL_INVALID",
    );
    const key = createPublicKey(t.reviewers[role].publicKey);
    safe(
      key.asymmetricKeyType === "ed25519" &&
        verify(null, payload(m, a), key, Buffer.from(a.signature, "base64")),
      "BAD_SIGNATURE",
    );
    identities.add(a.signer);
    keys.add(key.export({ type: "spki", format: "pem" }));
  }
  safe(
    identities.size === roles.length && keys.size === roles.length,
    "SEPARATION_REQUIRED",
  );
  return {
    status: "PASS",
    releaseId: m.releaseId,
    purpose: m.purpose,
    environment: m.environment,
    checks: checks.length,
  };
}
// Keep provider output out of console and redacted evidence. Never invoke a shell.
function run(command, ...args) {
  try {
    return execFileSync(command, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 1800000,
      maxBuffer: 64 * 1024 * 1024,
    }).trim();
  } catch {
    throw new Error("COMMAND_FAILED_" + command.toUpperCase());
  }
}
function main() {
  process.umask(0o077);
  const [op, ...args] = process.argv.slice(2);
  const {
    values: { env, release, manifest, help },
  } = parseArgs({
    args,
    options: {
      env: { type: "string" },
      release: { type: "string" },
      manifest: { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (help)
    return {
      usage:
        "release-check --manifest PATH | plan/deploy/smoke/rollback --env staging --release ID | reconcile --env staging",
    };
  safe(
    [
      "release-check",
      "plan",
      "deploy",
      "smoke",
      "rollback",
      "reconcile",
    ].includes(op),
    "BAD_OPERATION",
  );
  safe(
    process.env.NBBH_TARGET && existsSync(process.env.NBBH_TARGET),
    "PROTECTED_TARGET_REQUIRED",
  );
  const t = json(process.env.NBBH_TARGET);
  checkShopHosts(
    t.environment,
    op === "release-check" && t.profile === "lightsail"
      ? t
      : { guestHost: t.variables?.guest, staffHost: t.variables?.staff },
  );
  for (const k of [
    "TF_CLI_ARGS",
    "TF_CLI_ARGS_apply",
    "TF_CLI_ARGS_init",
    "TF_CLI_ARGS_plan",
    "TF_WORKSPACE",
  ])
    safe(!process.env[k], "UNSAFE_TERRAFORM_OVERRIDE");

  if (op === "release-check") {
    safe(text(manifest), "MANIFEST_REQUIRED");
    return validate(json(manifest), t, dirname(manifest));
  }
  safe(
    ["staging", "production"].includes(env) && env === t.environment,
    "BAD_ENVIRONMENT",
  );
  safe(
    text(release ?? t.activeRelease) &&
      validId.test(release ?? t.activeRelease),
    "RELEASE_REQUIRED",
  );
  const id = release ?? t.activeRelease;
  if (op === "reconcile")
    safe(id === t.activeRelease, "ACTIVE_RELEASE_REQUIRED");
  safe(
    id !== "PREVIOUS_ID" && (op === "reconcile" || release),
    "EXACT_RELEASE_REQUIRED",
  );
  const dir = resolve("release", id),
    m = json(resolve(dir, "manifest.json"));
  safe(m.releaseId === id, "WRONG_RELEASE");
  targets(m, t);
  const aws = (...params) =>
    run(
      "aws",
      "--no-cli-pager",
      "--region",
      t.region,
      "--output",
      "json",
      ...params,
    );
  const data = (...params) => JSON.parse(aws(...params));
  safe(
    data("sts", "get-caller-identity").Account === t.account,
    "WRONG_ACCOUNT",
  );
  const tf = (...p) => run("terraform", "-chdir=infra", ...p);
  const work = resolve(".local/cloud", env, id);
  mkdirSync(work, { recursive: true });
  const plan = resolve(work, "plan.tfplan");
  const config = {
    ...t.variables,
    account: t.account,
    environment: env,
    region: t.region,
    release: id,
    images: Object.fromEntries(jobs.map((k) => [k, m.artifacts[k]])),
  };
  safe(hash(canonical(config)) === m.configDigest, "CONFIG_DRIFT");
  safe(
    /^[a-z0-9.-]{3,63}$/.test(t.stateBucket) && text(t.stateBucket),
    "STATE_BUCKET_REQUIRED",
  );
  process.env.TF_DATA_DIR = resolve(work, "tf");
  tf(
    "init",
    "-input=false",
    "-reconfigure",
    "-lockfile=readonly",
    "-backend-config=bucket=" + t.stateBucket,
    "-backend-config=key=nbbh/" + env + "/terraform.tfstate",
    "-backend-config=region=" + t.region,
    "-backend-config=expected_bucket_owner=" + t.account,
  );
  const backup = () => {
    const r = data(
      "rds",
      "describe-db-instances",
      "--db-instance-identifier",
      "nbbh-" + env,
    ).DBInstances[0];
    safe(
      r.StorageEncrypted &&
        r.BackupRetentionPeriod >= 7 &&
        r.DBInstanceStatus === "available" &&
        age(r.LatestRestorableTime) >= 0 &&
        age(r.LatestRestorableTime) < 300000,
      "RECOVERY_POINT_UNAVAILABLE",
    );
    return r.LatestRestorableTime;
  };
  const review = () => {
    const report = JSON.parse(tf("show", "-json", plan));
    safe(
      !report.errored &&
        report.applyable !== false &&
        report.complete !== false,
      "PLAN_INCOMPLETE",
    );
    for (const [k, v] of Object.entries(config)) {
      safe(
        canonical(report.variables?.[k]?.value) === canonical(v),
        "PLAN_CONFIG_MISMATCH",
      );
    }
    const changes = report.resource_changes ?? [];
    safe(
      !changes.some((r) => r.change.actions.includes("delete")),
      "DESTRUCTIVE_PLAN",
    );
    return changes
      .filter((c) => !c.change.actions.includes("no-op"))
      .map((c) => ({ resource: c.address, actions: c.change.actions }));
  };
  if (op === "plan") {
    const vars = resolve(work, "candidate.tfvars.json");
    writeFileSync(vars, canonical(config));
    tf("validate");
    tf(
      "plan",
      "-input=false",
      "-lock=false",
      "-var-file=" + vars,
      "-out=" + plan,
    );
    const changes = review();
    const first = changes.some(
      (c) =>
        c.resource === "aws_db_instance.db" && c.actions.includes("create"),
    );
    return {
      status: "REVIEW_REQUIRED",
      changes,
      planDigest: digest(plan),
      latestRestore: first ? "INITIAL_BOOTSTRAP_REQUIRED" : backup(),
      monthlyBudgetUSD: config.monthly_usd,
      requires: required,
    };
  }
  validate(m, t, dir);
  const changing = ["deploy", "rollback"].includes(op);
  if (changing) {
    safe(
      m.purpose === op &&
        process.env.NBBH_APPROVED_MANIFEST ===
          digest(resolve(dir, "manifest.json")),
      "PROTECTED_APPROVAL_REQUIRED",
    );
    safe(
      m.previousRelease === t.activeRelease &&
        t.runtimeCertified === true &&
        t.maintenance === true,
      "RUNTIME_OR_WINDOW_UNAPPROVED",
    );
    backup();
    if (op === "deploy") {
      safe(digest(plan) === m.planDigest, "PLAN_CHANGED");
      review();
      tf("apply", "-input=false", plan);
    }
  }
  const out = JSON.parse(tf("output", "-json", "rollout"));
  safe(
    out.cluster === "nbbh-" + env &&
      out.hosts.admin === config.staff &&
      out.hosts.customer === config.guest,
    "STATE_MISMATCH",
  );
  const tasks = m.purpose === "rollback" ? m.rollbackTasks : out.tasks;
  const ecs = (...p) => data("ecs", ...p);
  for (const k of jobs) {
    const d = ecs(
      "describe-task-definition",
      "--task-definition",
      tasks[k],
    ).taskDefinition;
    safe(
      d.taskDefinitionArn === tasks[k] &&
        d.family === out.cluster + "-" + k &&
        d.status === "ACTIVE" &&
        d.containerDefinitions.length === 1 &&
        d.containerDefinitions[0].image === m.artifacts[k],
      "TASK_DIGEST_MISMATCH",
    );
  }
  function once(name) {
    const r = ecs(
      "run-task",
      "--cluster",
      out.cluster,
      "--task-definition",
      tasks[name],
      "--network-configuration",
      JSON.stringify(out.network),
      "--launch-type",
      "FARGATE",
    );
    safe(!r.failures.length && r.tasks.length === 1, "START_FAILED");
    const arn = r.tasks[0].taskArn;
    aws(
      "ecs",
      "wait",
      "tasks-stopped",
      "--cluster",
      out.cluster,
      "--tasks",
      arn,
    );
    const task = ecs("describe-tasks", "--cluster", out.cluster, "--tasks", arn)
      .tasks[0];
    safe(task.containers[0].exitCode === 0, "TASK_FAILED_" + name);
    return arn;
  }
  function healthy(k) {
    const svc = ecs(
      "describe-services",
      "--cluster",
      out.cluster,
      "--services",
      out.services[k],
    ).services[0];
    safe(
      svc.taskDefinition === tasks[k] &&
        svc.desiredCount > 0 &&
        svc.runningCount === svc.desiredCount &&
        svc.deployments.length === 1 &&
        svc.deployments[0].rolloutState === "COMPLETED",
      "ROLLOUT_UNHEALTHY",
    );
  }
  if (changing) {
    if (op === "deploy") once("migrate");
    for (const k of ["worker", "api", "admin", "customer"]) {
      aws(
        "ecs",
        "update-service",
        "--cluster",
        out.cluster,
        "--service",
        out.services[k],
        "--task-definition",
        tasks[k],
        "--desired-count",
        env === "production" ? "2" : "1",
      );
      aws(
        "ecs",
        "wait",
        "services-stable",
        "--cluster",
        out.cluster,
        "--services",
        out.services[k],
      );
      healthy(k);
    }
  }
  if (op !== "reconcile") {
    for (const k of jobs.slice(0, 4)) healthy(k);
    for (const host of Object.values(out.hosts)) {
      safe(/^[a-z0-9.-]+$/.test(host), "INVALID_HOST");
      safe(
        run(
          "curl",
          "--proto",
          "=https",
          "--silent",
          "--max-time",
          "10",
          "--output",
          "/dev/null",
          "--write-out",
          "%{http_code}",
          "https://" + host + "/",
        ) === "200",
        "WEB_UNHEALTHY",
      );
    }
  }
  const report = once("report");
  if (op === "smoke" && env === "staging") {
    safe(
      text(t.syntheticRunner) &&
        hex.test(t.runnerDigest) &&
        digest(t.syntheticRunner) === t.runnerDigest,
      "STAGING_JOURNEY_REQUIRED",
    );
    run(
      "node",
      resolve(t.syntheticRunner),
      "--release",
      id,
      "--guest",
      config.guest,
      "--staff",
      config.staff,
    );
  }
  return {
    status: "COMMAND_COMPLETED",
    op,
    environment: env,
    releaseId: id,
    report,
    at: new Date().toISOString(),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    console.log(JSON.stringify(main()));
  } catch (e) {
    console.log(
      JSON.stringify({
        status: "BLOCKED",
        reason: /^[A-Z_]+$/.test(e.message)
          ? e.message
          : "INVALID_OR_MISSING_EVIDENCE",
      }),
    );
    process.exitCode = 1;
  }
}
