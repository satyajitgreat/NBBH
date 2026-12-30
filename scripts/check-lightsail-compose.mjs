// Offline structural check only. Real release approvals still use the host's
// exact Compose JSON and Caddyfile digests in lightsail.mjs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { shopHosts } from "./shop-hosts.mjs";
import { jobs } from "./release.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const services = [...jobs, "caddy"].sort();
const roles = { api: "app", worker: "app", report: "report", migrate: "migrate" };
const networks = {
  admin: ["frontend"], customer: ["frontend"], api: ["frontend", "outbound"],
  worker: ["outbound"], report: ["outbound"], migrate: ["outbound"],
  caddy: ["edge", "frontend"],
};

export function fixture(stage) {
  const { staffHost, guestHost } = shopHosts(stage);
  const sample = parseEnv(readFileSync(join(root, ".env.example"), "utf8"));
  const inputs = {
    GUEST_HOST: guestHost, STAFF_HOST: staffHost,
    DB_HOST: "database.example.invalid", NBBH_RELEASE_ID: "offline-check",
    SECRET_DIR: resolve(root, ".local", "offline-check", stage),
  };
  for (const service of services) {
    const key = service.toUpperCase() + "_IMAGE";
    assert.match(sample[key], /@sha256:[a-f0-9]{64}$/, key + " needs a pinned sample digest");
    inputs[key] = sample[key];
  }
  return inputs;
}

// Only render configuration. No engine, credential helpers, user context,
// project .env, registry resolution, builds, or changes to the caller's CLI.
export function render(stage, inputs, run = spawnSync) {
  const id = "nbbh-" + randomUUID();
  const win = process.platform === "win32";
  const config = join(tmpdir(), id);
  const env = {
    ...inputs, COMPOSE_DISABLE_ENV_FILE: "1", DOCKER_CONFIG: config,
    DOCKER_HOST: win ? "npipe:////./pipe/" + id : "unix://" + join(config, "docker.sock"),
    OTEL_SDK_DISABLED: "true", GOMAXPROCS: "2",
  };
  // Limit Windows thread scheduling overhead for this short-lived Go CLI
  // only. Leave the engine, application and release host settings untouched.
  if (win) env.GODEBUG = "asyncpreemptoff=1";
  for (const key of ["PATH", "SystemRoot", "WINDIR", "PATHEXT", "TEMP", "TMP", "HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "ProgramData", "ProgramFiles"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const options = {
    cwd: root, env, windowsHide: true, encoding: "utf8", timeout: 300_000,
    killSignal: "SIGKILL", maxBuffer: 1024 * 1024,
  };
  const args = ["-f", "compose." + stage + ".yml", "--profile", "ops", "config", "--format", "json"];
  // Docker Desktop bundles the standalone executable. Skip plugin discovery
  // there, and use the standard CLI plugin on Linux.
  let result = win && run("docker-compose.exe", args, options);
  if (!result || result.error?.code === "ENOENT")
    result = run("docker", ["compose", ...args], options);
  if (result.error?.code === "ETIMEDOUT")
    throw Error(stage + " Compose timed out after " + options.timeout / 1000 + "s. Check local resources and retry.");
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw Error(stage + " Compose failed (" + (result.signal ?? result.status) + ") " + result.stderr.trim().slice(0, 500));
  return JSON.parse(result.stdout);
}

export function validatePlan(stage, plan, inputs) {
  const { staffHost, guestHost } = shopHosts(stage);
  assert.equal(plan.name, "nbbh-" + stage);
  assert.deepEqual(Object.keys(plan.services).sort(), services);
  assert.deepEqual(Object.keys(plan.networks).sort(), ["edge", "frontend", "outbound"]);
  for (const [name, network] of Object.entries(plan.networks)) {
    assert.equal(network.name, plan.name + "_" + name, name + " network");
    assert(!network.external, name + " external network");
    assert.equal(network.internal ?? false, name === "frontend", name + " network visibility");
  }
  const files = {
    db_ca: "ca.pem", mfa_key: "mfa_key", app_password: "app",
    migrate_password: "migrate", report_password: "report",
  };
  if (stage === "production")
    files.production_approval = "releases/" + inputs.NBBH_RELEASE_ID + "/approved";
  assert.deepEqual(Object.keys(plan.secrets).sort(), Object.keys(files).sort());
  for (const [secret, file] of Object.entries(files))
    assert.equal(resolve(plan.secrets[secret].file), resolve(inputs.SECRET_DIR, file), secret + " file");
  for (const [name, service] of Object.entries(plan.services)) {
    assert.equal(service.image, inputs[name.toUpperCase() + "_IMAGE"], name + " image");
    assert.equal(service.read_only, true, name + " root filesystem");
    assert(!service.build && !service.privileged && !service.network_mode, name + " isolation");
    assert.deepEqual(Object.keys(service.networks ?? {}).sort(), networks[name], name + " networks");
    for (const [network, link] of Object.entries(service.networks)) {
      const aliases = name === "api" && network === "frontend" ? ["api.nbbh.internal"] : [];
      assert.deepEqual(link?.aliases ?? [], aliases, name + " network aliases");
    }
    assert.deepEqual(service.cap_drop, ["ALL"], name + " dropped capabilities");
    assert.deepEqual(service.cap_add ?? [], name === "caddy" ? ["NET_BIND_SERVICE"] : [],
      name + " added capabilities");
    assert(service.security_opt?.some(option => /^no-new-privileges[:=]true$/.test(option)),
      name + " no-new-privileges");
    assert.deepEqual(service.volumes_from ?? [], [], name + " inherited mounts");
    const volumes = service.volumes ?? [];
    if (name === "caddy") {
      const mount = volumes.find(v => v.target === "/etc/caddy/Caddyfile");
      assert.equal(volumes.length, 3, "Caddy mounts");
      assert(mount?.type === "bind" && mount.read_only === true &&
        resolve(mount.source) === resolve(root, "Caddyfile"), "Read-only Caddy configuration");
      for (const [source, target] of [["certs", "/data"], ["config", "/config"]])
        assert(volumes.some(v => v.type === "volume" && v.source === source && v.target === target),
          "Caddy " + source + " volume");
    } else assert.deepEqual(volumes, [], name + " unexpected mounts");
    const ports = (service.ports ?? []).map(p => p.published + "/" + p.target + "/" + p.protocol).sort();
    assert.deepEqual(ports, name === "caddy" ? ["443/443/tcp", "80/80/tcp"] : [], name + " published ports");
    assert.deepEqual(service.profiles ?? [], name === "migrate" ? ["ops"] : [], name + " profiles");
    if (name === "migrate") assert.equal(service.restart, "no");
    else {
      const probe = service.healthcheck?.test;
      assert(Array.isArray(probe) && probe[0] === "CMD" && probe.length >= 3 &&
        probe[1] === (name === "caddy" ? "wget" : "node") && !service.healthcheck.disable,
        name + " health check");
    }

    const env = service.environment ?? {};
    const role = roles[name];
    assert.equal(env.SERVICE, name === "api" || name === "worker" ? name : undefined, name + " service role");
    if (role || name === "caddy") {
      assert.equal(env.STAFF_HOST, staffHost, name + " staff host");
      assert.equal(env.GUEST_HOST, guestHost, name + " family host");
    }
    const secrets = [];
    if (role) {
      assert.equal(env.APP_ENV, stage);
      assert.equal(env.DB_HOST, inputs.DB_HOST);
      assert.equal(env.DB_ROLE, role);
      secrets.push("db_ca", role + "_password");
      if (name === "api") secrets.push("mfa_key");
      if (stage === "production") {
        assert.equal(env.DB_PROVIDER, "lightsail");
        assert.equal(env.NBBH_RELEASE_ID, inputs.NBBH_RELEASE_ID);
        secrets.push("production_approval");
      }
    }
    const mounts = service.secrets ?? [];
    assert.deepEqual(mounts.map(s => s.source).sort(), secrets.sort(), name + " secret sources");
    for (const { source, target } of mounts) {
      const expected = source.endsWith("_password") ? "db_password" : source;
      // Compose versions emit either the short name or its full Linux path.
      assert([expected, "/run/secrets/" + expected].includes(target ?? source), name + " secret target");
    }
  }
}

export function check(stage) {
  const inputs = fixture(stage);
  const plan = render(stage, inputs);
  validatePlan(stage, plan, inputs);
  return plan;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  for (const stage of ["staging", "production"]) {
    const start = Date.now();
    console.log("Checking " + stage + " Compose configuration offline…");
    check(stage);
    const { guestHost, staffHost } = shopHosts(stage);
    console.log("PASS " + guestHost + " and " + staffHost + " · 7 services · " + (Date.now() - start) + " ms");
  }
  console.log("Fixture checks only. Hosted acceptance and signed release evidence are still required.");
}
