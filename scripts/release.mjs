import { createHash, createPublicKey, verify } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  realpathSync,
  statSync,
  mkdirSync,
  existsSync,
} from "node:fs";
import { parseArgs } from "node:util";
import { execFileSync } from "node:child_process";
import { dirname, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { candidateDigests } from "./candidate-digests.mjs";
import { reviewJson } from "./review-json.mjs";
import { checkClose } from "./cutover.mjs";
import { checkEcsIngress } from "./check-ingress.mjs";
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
// Compare decimal values without expanding exponents. A number that loses
// precision in JSON.parse must not become a different signed control total.
function decimal(token) {
  const [mantissa, exponent = "0"] = token.toLowerCase().split("e");
  const [whole, fraction = ""] = mantissa.replace(/^-/, "").split(".");
  const digits = (whole + fraction).replace(/^0+/, "");
  if (!digits) return "0";
  const significant = digits.replace(/0+$/, "");
  const power =
    Number(exponent) - fraction.length + digits.length - significant.length;
  return (token.startsWith("-") ? "-" : "") + significant + "e" + power;
}

// Parse exactly the bytes covered by the protected digest. Refuse duplicate
// names even when they differ only in JSON escaping.
export function releaseJson(bytes) {
  return reviewJson(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    (key, value, context) => {
      if (
        typeof value === "number" &&
        (!Number.isFinite(value) ||
          decimal(context.source) !== decimal(String(value)) ||
          (Number.isInteger(value) && !Number.isSafeInteger(value)))
      )
        throw Error("INVALID_NUMBER");
      return value;
    },
  );
}
const digest = (f) => hash(readFileSync(f));
const hex = /^[a-f0-9]{64}$/;
const validId = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,90}$/;
const safe = (ok, key) => {
  if (!ok) throw new Error(key);
};
const text = (v) => typeof v === "string" && v.trim().length > 0;
const age = (t) => {
  if (
    typeof t !== "string" ||
    !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(
      t,
    )
  )
    return NaN;
  const day = new Date(t.slice(0, 10));
  if (
    !Number.isFinite(day.getTime()) ||
    day.toISOString().slice(0, 10) !== t.slice(0, 10)
  )
    return NaN;
  return Date.now() - Date.parse(t);
};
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
export function checkTaskRuntime(container, job, m, t) {
  const role = {
    api: "app",
    worker: "app",
    migrate: "migrate",
    report: "report",
  }[job];
  const env = {
    APP_ENV: t.environment,
    SERVICE: job,
    NBBH_RELEASE_ID: m.releaseId,
    STAFF_HOST: t.variables.staff,
    GUEST_HOST: t.variables.guest,
    CONTAINER: "yes",
    API_ORIGIN: "http://api.nbbh.internal:4100",
    NBBH_WEB_API: "http://api.nbbh.internal:4100",
  };
  const secrets = {};
  if (role) {
    Object.assign(env, {
      DB_ROLE: role,
      DB_PROVIDER: "ecs",
      DB_HOST: t.dbHost,
    });
    secrets.NBBH_ECS_CA = "db_ca";
    secrets.NBBH_ECS_PASSWORD = "password_" + role;
    if (job === "api") secrets.NBBH_ECS_MFA_KEY = "mfa_key";
    if (t.environment === "production") secrets.NBBH_ECS_APPROVAL = "approval";
  }
  const matches = (entries, expected, check) => {
    const remaining = new Set(Object.keys(expected));
    return (
      Array.isArray(entries) &&
      entries.every(
        (item) =>
          remaining.delete(item.name) && check(item, expected[item.name]),
      ) &&
      remaining.size === 0
    );
  };
  const prefix =
    "arn:aws:secretsmanager:" +
    t.region +
    ":" +
    t.account +
    ":secret:nbbh-" +
    t.environment +
    "/runtime/";
  safe(
    jobs.includes(job) &&
      container.name === job &&
      container.essential === true &&
      container.readonlyRootFilesystem === true &&
      !container.privileged &&
      !container.entryPoint?.length &&
      !container.command?.length &&
      !container.environmentFiles?.length &&
      !container.mountPoints?.length &&
      matches(
        container.environment,
        env,
        (item, value) => text(value) && item.value === value,
      ) &&
      matches(container.secrets ?? [], secrets, ({ valueFrom }, name) => {
        const path = prefix + name + "-";
        return (
          text(valueFrom) &&
          valueFrom.startsWith(path) &&
          /^[A-Za-z0-9]{6}$/.test(valueFrom.slice(path.length))
        );
      }),
    "TASK_RUNTIME_MISMATCH",
  );
}
function validReleaseId(id, target) {
  return (
    text(id) &&
    validId.test(id) &&
    (target.profile === "lightsail" ? id.length <= 81 : id !== "PREVIOUS_ID")
  );
}

// Compose, Caddy and the signature verifier reopen files on disk. Keep the
// reviewed bytes stable across long pulls, migrations and activation checks.
export function guardReleaseFiles(paths, read = readFileSync) {
  const snapshots = new Map(
    paths.map((path) => [path, Buffer.from(read(path))]),
  );
  return {
    get(path) {
      safe(snapshots.has(path), "UNREVIEWED_RELEASE_FILE");
      return Buffer.from(snapshots.get(path));
    },
    recheck() {
      for (const [path, bytes] of snapshots)
        safe(bytes.equals(read(path)), "RELEASE_INPUT_CHANGED");
    },
  };
}

export function checkLightsailTarget(m, t) {
  safe(
    t.profile === "lightsail" &&
      t.region === "ap-south-1" &&
      text(t.hostId) &&
      t.hostId === t.hostId.trim() &&
      t.hostId === m.hostId,
    "LIGHTSAIL_TARGET_MISMATCH",
  );
  safe(validReleaseId(m.releaseId, t), "BAD_REVISION");
}

function targets(m, t) {
  if (t.profile === "lightsail") checkLightsailTarget(m, t);
  safe(
    text(t.account) &&
      text(t.region) &&
      ["staging", "production"].includes(t.environment) &&
      /^\d{12}$/.test(t.account) &&
      /^[a-z]{2}-[a-z]+-\d$/.test(t.region),
    "TARGET_INVALID",
  );
  for (const key of ["environment", "account", "region"])
    safe(m[key] === t[key], "TARGET_MISMATCH");
  safe(
    validReleaseId(m.releaseId, t) &&
      text(m.revision) &&
      /^[a-f0-9]{40}$/.test(m.revision),
    "BAD_REVISION",
  );
  for (const key of ["contractDigest", "migrationDigest", "configDigest"])
    safe(text(m[key]) && hex.test(m[key]), "MISSING_DIGEST");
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
  safe(
    text(m.artifacts.mobile) &&
      /^sha256:[a-f0-9]{64}$/.test(m.artifacts.mobile),
    "MOBILE_REQUIRED",
  );
}
export function validate(m, t, dir) {
  return verifiedRelease(m, t, dir).summary;
}
function verifiedRelease(m, t, dir) {
  targets(m, t);
  safe(
    ["deploy", "rollback", "pilot"].includes(m.purpose) &&
      m.status === "APPROVED" &&
      Array.isArray(m.risks) &&
      m.risks.length === 0,
    "HOLD",
  );
  safe(
    text(m.planDigest) &&
      hex.test(m.planDigest) &&
      (m.simulated === undefined || m.simulated === false) &&
      m.evidenceMode === "measured",
    "EVIDENCE_TYPE",
  );
  safe(
    m.previousRelease === null || validReleaseId(m.previousRelease, t),
    "PRIOR_REQUIRED",
  );
  const all = m.environment === "production" || m.purpose === "pilot";
  const ids = [...required, ...(all ? pilot : [])];
  const strictClose = m.environment === "production";
  if (strictClose) ids.push("cutover");
  if (m.purpose === "rollback") ids.push("rollback-target");
  const checks = m.checks;
  safe(
    Array.isArray(checks) &&
      new Set(checks.map((x) => x.id)).size === checks.length &&
      ids.every((id) => checks.some((c) => c.id === id)),
    "MISSING_CHECK",
  );
  let closeBytes, controlDigest;
  for (const c of checks) {
    safe(
      c.status === "PASS" &&
        (c.simulated === undefined || c.simulated === false) &&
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
        text(c.digest) &&
        hex.test(c.digest) &&
        statSync(path).isFile(),
      "EVIDENCE_DIGEST",
    );
    const bytes = readFileSync(path);
    safe(bytes.length > 0 && hash(bytes) === c.digest, "EVIDENCE_DIGEST");
    if (c.id === "cutover") closeBytes = bytes;
  }
  if (strictClose) {
    const inputs = candidateDigests();
    safe(
      m.contractDigest === inputs.contractDigest &&
        m.migrationDigest === inputs.migrationDigest,
      "CUTOVER_BUILD_MISMATCH",
    );
    const check = checks.find((c) => c.id === "cutover");
    const record = releaseJson(closeBytes);
    safe(
      check.role === "accounting" && check.timestamp === record.cutoff,
      "CUTOVER_REVIEW",
    );
    if (record.noShipments || record.physical?.handoverComplete === false)
      safe(
        check.observed === "No school shipments at cutoff",
        "EMPTY_HANDOVER_REVIEW",
      );
    controlDigest = checkClose(record, m, t);
  }
  const roles = all
    ? ["technical", "operator", "accounting"]
    : ["technical", "operator"];
  const identities = new Set(),
    keys = new Set();
  safe(
    Array.isArray(m.approvals) && m.approvals.length === roles.length,
    "APPROVALS_REQUIRED",
  );
  for (const role of roles) {
    const a = m.approvals.find((v) => v.role === role);
    safe(
      a &&
        text(a.signer) &&
        a.signer === a.signer.trim() &&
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
        text(a.signature) &&
        Buffer.from(a.signature, "base64").toString("base64") === a.signature &&
        verify(null, payload(m, a), key, Buffer.from(a.signature, "base64")),
      "BAD_SIGNATURE",
    );
    identities.add(a.signer.normalize("NFKC").toLowerCase());
    keys.add(key.export({ type: "spki", format: "pem" }));
  }
  safe(
    identities.size === roles.length && keys.size === roles.length,
    "SEPARATION_REQUIRED",
  );
  return {
    controlDigest,
    summary: {
      status: "PASS",
      releaseId: m.releaseId,
      purpose: m.purpose,
      environment: m.environment,
      checks: checks.length,
    },
  };
}

export function requireDrained(result, cluster) {
  safe(
    result.failures?.length === 0 &&
      result.services?.length === 2 &&
      ["api", "worker"].every((job) =>
        result.services.some(
          (s) =>
            s.serviceName === cluster + "-" + job &&
            s.status === "ACTIVE" &&
            s.desiredCount === 0 &&
            s.runningCount === 0 &&
            s.pendingCount === 0,
        ),
      ),
    "WRITERS_NOT_DRAINED",
  );
}

export function checkFrozenRelease(op, verify, drained, once) {
  const compare = () => {
    drained();
    const digest = verify();
    safe(text(digest) && hex.test(digest), "MISSING_CONTROL_DIGEST");
    once("report", digest);
    drained();
    safe(verify() === digest, "CUTOVER_CHANGED");
  };
  safe(["deploy", "rollback"].includes(op), "BAD_OPERATION");
  compare();
  if (op === "deploy") {
    once("migrate");
    compare();
  }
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
async function main() {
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
  const targetFiles = guardReleaseFiles([process.env.NBBH_TARGET]);
  const t = releaseJson(targetFiles.get(process.env.NBBH_TARGET));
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
    const candidateFiles = guardReleaseFiles([manifest]);
    const candidate = releaseJson(candidateFiles.get(manifest));
    safe(env === undefined || env === t.environment, "BAD_ENVIRONMENT");
    safe(
      release === undefined || release === candidate.releaseId,
      "WRONG_RELEASE",
    );
    const summary = validate(candidate, t, dirname(manifest));
    targetFiles.recheck();
    candidateFiles.recheck();
    return summary;
  }
  safe(manifest === undefined, "UNEXPECTED_MANIFEST");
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
    manifestPath = resolve(dir, "manifest.json"),
    manifestBytes = readFileSync(manifestPath),
    m = releaseJson(manifestBytes);
  safe(m.releaseId === id, "WRONG_RELEASE");
  targets(m, t);
  const recheckInputs = () => {
    targetFiles.recheck();
    safe(
      digest(manifestPath) === hash(manifestBytes),
      "PROTECTED_APPROVAL_REQUIRED",
    );
  };
  safe(
    t.region === "ap-south-1" &&
      text(t.dbHost) &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+ap-south-1\.rds\.amazonaws\.com$/.test(
        t.dbHost,
      ),
    "DATABASE_TARGET_REQUIRED",
  );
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
      r.Endpoint?.Address === t.dbHost &&
        r.Endpoint?.Port === 5432 &&
        !r.PubliclyAccessible &&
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
    recheckInputs();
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
      requires:
        env === "production" ? [...required, ...pilot, "cutover"] : required,
    };
  }
  recheckInputs();
  validate(m, t, dir);
  const ecs = (...p) => data("ecs", ...p);
  const cluster = "nbbh-" + env;
  const drained = () =>
    requireDrained(
      ecs(
        "describe-services",
        "--cluster",
        cluster,
        "--services",
        cluster + "-api",
        cluster + "-worker",
      ),
      cluster,
    );
  const changing = ["deploy", "rollback"].includes(op);
  if (changing) {
    safe(
      m.purpose === op &&
        process.env.NBBH_APPROVED_MANIFEST === hash(manifestBytes) &&
        digest(manifestPath) === hash(manifestBytes),
      "PROTECTED_APPROVAL_REQUIRED",
    );
    safe(
      m.previousRelease === t.activeRelease &&
        t.runtimeCertified === true &&
        t.maintenance === true,
      "RUNTIME_OR_WINDOW_UNAPPROVED",
    );
    backup();
    if (env === "production") drained();
    if (op === "deploy") {
      safe(digest(plan) === m.planDigest, "PLAN_CHANGED");
      review();
      safe(
        digest(plan) === m.planDigest &&
          digest(manifestPath) === hash(manifestBytes),
        "PLAN_CHANGED",
      );
      validate(m, t, dir);
      recheckInputs();
      tf("apply", "-input=false", plan);
    }
  }
  const out = JSON.parse(tf("output", "-json", "rollout"));
  safe(
    out.cluster === "nbbh-" + env &&
      out.database === out.cluster &&
      out.databaseHost === t.dbHost &&
      jobs
        .slice(0, 4)
        .every((job) => out.services[job] === cluster + "-" + job) &&
      out.hosts.admin === config.staff &&
      out.hosts.customer === config.guest,
    "STATE_MISMATCH",
  );
  const tasks = m.purpose === "rollback" ? m.rollbackTasks : out.tasks;
  for (const k of jobs) {
    const arnPrefix =
      "arn:aws:ecs:" +
      t.region +
      ":" +
      t.account +
      ":task-definition/" +
      cluster +
      "-" +
      k +
      ":";
    safe(
      text(tasks?.[k]) &&
        tasks[k].startsWith(arnPrefix) &&
        /^[1-9][0-9]*$/.test(tasks[k].slice(arnPrefix.length)),
      "TASK_ARN_MISMATCH",
    );
    const d = ecs(
      "describe-task-definition",
      "--task-definition",
      tasks[k],
    ).taskDefinition;
    safe(
      d.taskDefinitionArn === tasks[k] &&
        d.family === out.cluster + "-" + k &&
        d.status === "ACTIVE" &&
        d.networkMode === "awsvpc" &&
        d.executionRoleArn ===
          "arn:aws:iam::" + t.account + ":role/" + cluster + "-pull-" + k &&
        d.taskRoleArn ===
          "arn:aws:iam::" + t.account + ":role/" + cluster + "-run-" + k &&
        d.containerDefinitions.length === 1 &&
        d.containerDefinitions[0].image === m.artifacts[k],
      "TASK_DIGEST_MISMATCH",
    );
    checkTaskRuntime(d.containerDefinitions[0], k, m, t);
  }
  function once(name, controlDigest) {
    const overrides = controlDigest
      ? [
          "--overrides",
          JSON.stringify({
            containerOverrides: [
              {
                name: "report",
                command: ["scripts/reconcile.mjs", "--cutover"],
                environment: [
                  { name: "NBBH_SOURCE_CONTROL_SHA256", value: controlDigest },
                ],
              },
            ],
          }),
        ]
      : [];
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
      ...overrides,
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
    safe(
      task.taskArn === arn &&
        task.taskDefinitionArn === tasks[name] &&
        task.lastStatus === "STOPPED" &&
        task.containers.length === 1 &&
        task.containers[0].name === name &&
        task.containers[0].exitCode === 0,
      "TASK_FAILED_" + name.toUpperCase(),
    );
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
    recheckInputs();
    validate(m, t, dir);
    if (env === "production")
      checkFrozenRelease(
        op,
        () => {
          recheckInputs();
          return verifiedRelease(m, t, dir).controlDigest;
        },
        drained,
        once,
      );
    else if (op === "deploy") once("migrate");
    recheckInputs();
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
    try {
      await checkEcsIngress(out.hosts.admin, out.hosts.customer);
    } catch {
      throw new Error("WEB_UNHEALTHY");
    }
  }
  recheckInputs();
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
    console.log(JSON.stringify(await main()));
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
