import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, rmdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import assert from "node:assert/strict";
import {healthSignals} from "./health-signals.mjs";
import {checkIngress,certificateSignals} from "./check-ingress.mjs";
import {checkShopHosts} from "./shop-hosts.mjs";
import { applyClose, frozenActivation } from "./cutover.mjs";
import { guardReleaseFiles, checkLightsailTarget, jobs, releaseJson, validate } from "./release.mjs";

const [, , action, stage, release] = process.argv;
assert(["plan","deploy","rollback","health"].includes(action));
assert(["staging","production"].includes(stage));
assert(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,80}$/.test(release ?? ""));
const root = "/etc/nbbh/" + stage;
const file = resolve(root, "releases", release, "manifest.json");
const compose = "compose." + stage + ".yml";
const targetFile = root + "/target.json";
const approvalFile = resolve(dirname(file), "approved");
const changing = action === "deploy" || action === "rollback";
const inputs = guardReleaseFiles([
  file, targetFile, compose, "Caddyfile",
  ...(changing ? [root + "/image.pub"] : []),
  ...(changing && stage === "production" ? [approvalFile] : []),
]);
const t = releaseJson(inputs.get(targetFile));
checkShopHosts(stage,t);
const manifestBytes = inputs.get(file);
const m = releaseJson(manifestBytes);
assert(m.environment === stage && m.account === t.account && m.region === t.region);
assert(t.environment === stage && t.region === "ap-south-1" && t.profile === "lightsail");
assert(m.releaseId === release);
checkLightsailTarget(m,t);
if (action === "health" || action === "plan") assert(["deploy","rollback"].includes(m.purpose));
else assert(m.purpose === action);
const env = {
  PATH: "/usr/local/bin:/usr/bin:/bin", HOME: process.env.HOME,
  COMPOSE_DISABLE_ENV_FILE: "1", SECRET_DIR: root, NBBH_RELEASE_ID: release,
  STAFF_HOST: t.staffHost, GUEST_HOST: t.guestHost, DB_HOST: t.dbHost,
  CADDY_IMAGE: t.caddy,
};
for (const job of jobs) env[job.toUpperCase()+"_IMAGE"] = m.artifacts[job];
assert(/^docker\.io\/library\/caddy@sha256:[a-f0-9]{64}$/.test(t.caddy));
for (const name of [t.staffHost,t.guestHost,t.dbHost])
  assert(/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/.test(name ?? ""));
assert(t.staffHost !== t.guestHost && t.dbHost.endsWith(".ap-south-1.rds.amazonaws.com"));
const run = (...args) => execFileSync("docker", ["compose","-f",compose,...args], { env, encoding:"utf8", timeout:300000 });
const plan = run("--profile","ops","config","--format","json");
const hash = s => createHash("sha256").update(s).digest("hex");
const digests = { planDigest: hash(plan), configDigest: hash(inputs.get("Caddyfile")) };
inputs.recheck();
if (action === "plan") {
  console.log(JSON.stringify(digests));
  process.exit(0);
}
function checkApproval() {
  inputs.recheck();
  assert(process.env.NBBH_APPROVED_MANIFEST === hash(manifestBytes), "Approval digest mismatch");
}
checkApproval();
if (action !== "health") validate(m,t,dirname(file));
assert(m.planDigest === digests.planDigest && m.configDigest === digests.configDigest);
if (action !== "health") {
  if (stage === "production") {
    const approved = inputs.get(approvalFile).toString("utf8").trim();
    assert.equal(approved, ["lightsail",t.guestHost,t.dbHost,release,m.revision].join(" "));
  }
  run("--profile","ops","pull");
  for (const job of jobs)
    execFileSync("cosign",["verify","--key",root+"/image.pub",m.artifacts[job]],{env,stdio:"ignore"});
  checkApproval();
  validate(m,t,dirname(file));
  if (stage === "production") {
    const evidence = m.checks.find(c => c.id === "cutover");
    const bytes = readFileSync(resolve(dirname(file),evidence.path));
    assert.equal(hash(bytes), evidence.digest, "Accounting evidence changed");
    const signed = releaseJson(bytes);
    const lock = root + "/deployment.lock";
    await frozenActivation({
      acquire:()=>mkdirSync(lock,{mode:0o700}),
      release:()=>rmdirSync(lock),
      stop:()=>run("stop","--timeout","45","caddy","api","worker","report"),
      running:()=>run("ps","--status","running","--services","api","worker","report","caddy").trim(),
      activate:async()=>{
        checkApproval();
        validate(m,t,dirname(file));
        run("up","-d","--no-build","--wait","--wait-timeout","220");
        await verifyActivation();
        checkApproval();
      },
      close:()=>applyClose({
        manifest:m, target:t, signed,
        report:()=>JSON.parse(run("run","--rm","--no-deps","-T","report","scripts/reconcile.mjs","--cutover")),
        migrate:()=>run("run","--rm","--no-deps","migrate"),
        revalidate:()=>{checkApproval(); validate(m,t,dirname(file));},
      }),
    });
  } else if (action === "deploy") run("run","--rm","--no-deps","migrate");
  if(stage !== "production") {
    checkApproval();
    validate(m,t,dirname(file));
    run("up","-d","--no-build","--wait","--wait-timeout","220");
  }
}
async function verifyActivation(){
  for (const service of [...jobs.filter(x=>x!=="migrate"),"caddy"]) {
    const row = JSON.parse(run("ps","--format","json",service).trim());
    assert(row.Health === "healthy" && /^[0-9a-f]{12,64}$/.test(row.ID));
    const image = execFileSync("docker",["inspect","--format","{{.Config.Image}}",row.ID],{env,encoding:"utf8"}).trim();
    assert(image === env[service.toUpperCase()+"_IMAGE"]);
  }
  await checkIngress(t.staffHost,t.guestHost);
}
if(action==="health"||stage!=="production")await verifyActivation();
if(action==="health"){
 const text=run("exec","-T","api","node","--input-type=module","-e",
   "const r=await fetch('http://127.0.0.1:4100/metrics',{signal:AbortSignal.timeout(10000)});if(!r.ok)process.exit(1);process.stdout.write(await r.text())");
 const signals=[...healthSignals(text),...await certificateSignals(t.staffHost,t.guestHost)];
 if(signals.length){
   console.log(signals.join(","));
   process.exit(3);
 }
}
checkApproval();
console.log(JSON.stringify({stage,release,action,healthy:true}));
