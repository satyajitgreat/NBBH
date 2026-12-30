import test from "node:test";
import assert from "node:assert/strict";
import { check, fixture, render, validatePlan } from "../scripts/check-lightsail-compose.mjs";

test("offline Compose isolates caller settings and rejects partial output on failure", t => {
  const inputs = fixture("production");
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = {
    ...process.env, DOCKER_CONTEXT: "remote", COMPOSE_FILE: "other.yml",
    COMPOSE_ENV_FILES: "other.env", AWS_SECRET_ACCESS_KEY: "unused",
    GUEST_HOST: "staging.nbbh.shop",
  };
  const invoke = response => render("production", inputs, (_, args, { env, timeout }) => {
    assert.deepEqual(args.slice(-7), ["-f", "compose.production.yml", "--profile", "ops", "config", "--format", "json"]);
    assert.equal(env.GUEST_HOST, "nbbh.shop");
    assert.equal(env.COMPOSE_DISABLE_ENV_FILE, "1");
    assert.match(env.DOCKER_HOST, /^(?:unix:\/\/|npipe:\/\/)/);
    for (const key of ["DOCKER_CONTEXT", "COMPOSE_FILE", "COMPOSE_ENV_FILES", "AWS_SECRET_ACCESS_KEY"])
      assert(!Object.hasOwn(env, key));
    assert(timeout > 0 && timeout <= 300_000);
    return { stdout: "{}", stderr: "", ...response };
  });
  assert.throws(() => invoke({ error: { code: "ETIMEDOUT" }, status: null }), /timed out/);
  assert.throws(() => invoke({ status: 1, stderr: "bad YAML" }), /bad YAML/);
  assert.throws(() => invoke({ status: null, signal: "SIGTERM" }), /SIGTERM/);
  assert.throws(() => invoke({ status: 0, stdout: "{" }), SyntaxError);
  assert.throws(() => fixture("local"), /Unknown web environment/);
});

for (const stage of ["staging", "production"]) {
  test(stage + " real Compose plan isolates staff, families, DB roles and migrations", () => {
    const plan = check(stage);
    const inputs = fixture(stage);
    const reject = mutate => {
      const copy = structuredClone(plan);
      mutate(copy.services);
      assert.throws(() => validatePlan(stage, copy, inputs), assert.AssertionError);
    };
    reject(s => { s.caddy.environment.STAFF_HOST = inputs.GUEST_HOST; });
    reject(s => { s.api.environment.DB_ROLE = "migrate"; });
    reject(s => { s.report.image = s.api.image; });
    reject(s => { delete s.migrate.profiles; });
    reject(s => { s.api.ports = [{ target: 4100, published: "4100", protocol: "tcp" }]; });
    reject(s => { s.customer.secrets = s.api.secrets; });
    reject(s => { s.worker.secrets = []; });
    reject(s => { s.worker.secrets[0].target = "/tmp/other"; });
    reject(s => { delete s.admin; });
    reject(s => { s.admin.networks.outbound = {}; });
    reject(s => { s.worker.networks.frontend = {}; });
    reject(s => { delete s.api.networks.frontend.aliases; });
    reject(s => { s.customer.networks.frontend = { aliases: ["api.nbbh.internal"] }; });
    reject(s => { s.api.environment.SERVICE = "worker"; });
    reject(s => { s.worker.healthcheck.test = ["NONE"]; });
    reject(s => { s.report.healthcheck.test = ["CMD", ""]; });
    reject(s => { delete s.worker.cap_drop; });
    reject(s => { s.customer.cap_add = ["NET_BIND_SERVICE"]; });
    reject(s => { s.api.security_opt = []; });
    reject(s => { s.caddy.volumes.find(v => v.type === "bind").read_only = false; });
    reject(s => { s.admin.volumes = s.caddy.volumes; });
    reject(s => { s.api.volumes_from = ["worker"]; });
    const shared = structuredClone(plan);
    shared.networks.outbound.name = "unrelated";
    assert.throws(() => validatePlan(stage, shared, inputs), /outbound network/);
    const swapped = structuredClone(plan);
    swapped.secrets.report_password.file = plan.secrets.app_password.file;
    assert.throws(() => validatePlan(stage, swapped, inputs), /report_password file/);
    if (stage === "production")
      reject(s => { s.api.secrets = s.api.secrets.filter(secret => secret.source !== "production_approval"); });
  });
}
