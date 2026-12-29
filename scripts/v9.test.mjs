import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { target } from "../database/target.mjs";
import { gcePlan } from "./gce-plan.mjs";
import {checkShopHosts, shopHosts} from "./shop-hosts.mjs";
import { createRequire } from "node:module";

test("Counter release profiles use the staff origin for their own environment",()=>{
  const req=createRequire(import.meta.url);
  const path=req.resolve("../apps/mobile/app.config.js");
  const profiles=req("../apps/mobile/eas.json").build;
  const before={...process.env};
  function build(channel,api) {
    delete req.cache[path];
    process.env.NBBH_CHANNEL=channel;
    process.env.EXPO_PUBLIC_API=api;
    return req(path);
  }
  try {
    delete process.env.EXPO_NO_CLIENT_ENV_VARS;
    for (const origin of ["http://10.0.2.2:4100", "https://test.example.invalid:4443"])
      assert.equal(build("development",origin).android.package,"in.nbbh.counter.development");
    for (const origin of ["http://staff.example.invalid", "https://staff.nbbh.shop", "https://staff.nbbh.shop.", "https://nbbh.shop", "https://test.example.invalid/api", "https://user@test.example.invalid"])
      assert.throws(()=>build("development",origin));
    process.env.EXPO_NO_CLIENT_ENV_VARS="1";
    assert.throws(()=>build("production","https://staff.nbbh.shop"), /address injection/);
    delete process.env.EXPO_NO_CLIENT_ENV_VARS;
    for(const channel of ["preview","production"]){
      const host=shopHosts(channel==="preview"?"staging":"production");
      const env=profiles[channel].env;
      assert.equal(env.NBBH_CHANNEL,channel);
      assert.equal(env.EXPO_PUBLIC_API,"https://"+host.staffHost);
      assert.equal(build(channel,env.EXPO_PUBLIC_API).updates.enabled,false);
      assert.throws(()=>build(channel,"https://"+host.guestHost));
      assert.throws(()=>build(channel,"https://"+host.staffHost+".example.org"));
      assert.throws(()=>build(channel,"http://"+host.staffHost));
    }
  } finally {
    delete req.cache[path];
    for(const key of ["NBBH_CHANNEL","EXPO_PUBLIC_API","EXPO_NO_CLIENT_ENV_VARS"]){
      if(before[key]===undefined)delete process.env[key];
      else process.env[key]=before[key];
    }
  }
});

test("The NBBH storefront and staff portal use distinct hosts under one registered domain",()=>{
  const live=shopHosts("production"),stage=shopHosts("staging");
  assert.equal(live.guestHost,"nbbh.shop");
  assert.equal(live.staffHost,"staff.nbbh.shop");
  checkShopHosts("production",live);
  checkShopHosts("staging",stage);
  assert.throws(()=>checkShopHosts("staging",live));
  assert.throws(()=>checkShopHosts("production",stage));
  assert.throws(()=>checkShopHosts("production",{...live,staffHost:live.guestHost}));
  assert.throws(()=>checkShopHosts("production",{...live,guestHost:"nbbh.shop.example.org"}));
  const sample=readFileSync(".env.example","utf8");
  for(const [label,name] of [["GUEST_HOST",stage.guestHost],["STAFF_HOST",stage.staffHost]])
    assert(sample.split(/\r?\n/).includes(label+"="+name));
});

const e = {
  APP_ENV: "staging", NODE_ENV: "production", DB_ROLE: "app",
  DB_HOST: "example.ap-south-1.rds.amazonaws.com",
  STAFF_HOST: "staff.staging.nbbh.shop", GUEST_HOST: "staging.nbbh.shop",
};
const read = p => p.endsWith("ca") ? "-----BEGIN CERTIFICATE-----" : "q".repeat(32);
test("hosted database requires TLS and scoped role", () => {
  const { config } = target(e, read);
  assert.equal(config.ssl.rejectUnauthorized,true);
  assert.equal(config.database,"nbbh_staging");
  assert.equal(config.user,"nbbh_staging_app");
  assert.throws(() => target(e, () => ""));
});
test("Hosted startup and release targets agree before reading a database password",()=>{
  const prod={...e,APP_ENV:"production",STAFF_HOST:"staff.nbbh.shop",GUEST_HOST:"nbbh.shop"};
  assert.throws(() => target(prod,read), /Invalid hosted target/);
  const fixture={...e,DB_HOST:"fixture.ap-south-1.rds.amazonaws.com",GUEST_HOST:"guest.example.invalid",STAFF_HOST:"staff.example.invalid"};
  assert.equal(target(fixture,read).config.database,"nbbh_staging");
  for(const bad of [
    {...prod,GUEST_HOST:"nbbh.shop.example.org"},
    {...prod,STAFF_HOST:e.STAFF_HOST},
    {...prod,APP_ENV:"staging"},
    {...fixture,APP_ENV:"production"},
    {...fixture,DB_HOST:e.DB_HOST},
    {...e,STAFF_HOST:"staff.example.org",GUEST_HOST:"guest.example.org"}
  ]){
    let reads=0;
    assert.throws(()=>target(bad,path=>{reads++;return read(path);}));
    assert.equal(reads,0);
  }
});
for (const [key,value] of Object.entries({
  DB_HOST:"localhost", DB_ROLE:"master", APP_ENV:"pilot", NODE_ENV:"development",
  STAFF_HOST:e.GUEST_HOST, GUEST_HOST:"*.example.org", NBBH_DRILL:"disposable",
  NODE_TLS_REJECT_UNAUTHORIZED:"0", DATABASE_URL:"postgres://postgres/nbbh_local", COMPOSE_LOCAL:"yes",
})) test("reject unsafe " + key, () => assert.throws(() => target({...e,[key]:value}, read)));
test("local target stays isolated", () => {
  const local = DATABASE_URL => target({APP_ENV:"local",DATABASE_URL});
  assert(!local("postgres://postgres/nbbh_local").hosted);
  for (const suffix of ["postgres/nbbh_production","remote/nbbh_local","postgres/nbbh_local?host=remote"])
    assert.throws(() => local("postgres://"+suffix));
});
test("staging mirrors production limits and routing", () => {
  const file = s => readFileSync("compose."+s+".yml","utf8");
  const production = file("production");
  assert.equal(production.match(/- production_approval/g)?.length, 4);
  assert.match(production, /DB_PROVIDER: lightsail/);
  assert.equal(production.replace(/^ +(DB_PROVIDER: lightsail|NBBH_RELEASE_ID: .+|- production_approval|production_approval: .+)\r?\n/gm,"")
    .replaceAll("production","staging"),file("staging"));
});

import { assistant } from "./ollama.mjs";
test("AI stays disabled by default and rejects unauthorised roles", async () => {
  const a = assistant(null);
  assert.equal((await a.suggest("CASHIER","pickup")).intent,null);
  await assert.rejects(a.suggest("GUEST","stock"));
});
test("model cannot escalate a cashier", async () => {
  const a = assistant("local",async () => new Response(JSON.stringify({response:JSON.stringify("reports")})));
  assert.equal((await a.suggest("CASHIER","reports")).intent,null);
  assert.equal((await a.suggest("ADMIN","reports")).intent,"reports");
});
test("malformed, oversized and out-of-scope navigation hints count as failures", async () => {
  const encoded = JSON.stringify({response:JSON.stringify("stock")});
  for (const body of [
    new Uint8Array([...new TextEncoder().encode(encoded), 0xe1]),
    JSON.stringify({response:JSON.stringify("stock"), padding:"ह".repeat(3000)}),
    JSON.stringify({response:JSON.stringify("reports")})
  ]) {
    const a = assistant("local", async () => new Response(body));
    for(let i=0;i<3;i++) assert.equal((await a.suggest("WAREHOUSE","stock")).intent,null);
    assert.equal(a.health().open,true);
  }
});
test("AI outage opens circuit and retries after a minute", async () => {
  let calls=0, clock=10;
  const a=assistant("local",async()=>{calls++;throw Error()},()=>clock);
  for(let i=0;i<4;i++) await a.suggest("ADMIN","stock");
  assert.equal(calls,3);
  assert(a.health().open);
  clock+=60001;
  await a.suggest("ADMIN","stock");
  assert.equal(calls,4);
});
test("AI accepts one pending request", async () => {
  let finish;
  const a=assistant("local",()=>new Promise(resolve=>{finish=resolve}));
  const first=a.suggest("ADMIN","stock");
  assert.equal((await a.suggest("ADMIN","stock")).intent,null);
  finish({ok:false});
  await first;
  assert(!a.health().busy);
});

import { costPlan } from "./cost-plan.mjs";
test("offline cost profiles keep pilot limits separate from production approval",()=>{
  const p=costPlan();
  assert.deepEqual(p.profiles.map(x=>x.totalINR),[5400,8100,21420]);
  assert.equal(p.profiles[0].databaseHA,false);
  assert.equal(p.profiles[1].headroomINR,-100);
  assert.equal(p.release,"HOLD");
  assert.deepEqual(p.alerts.map(x=>x.percent),[75,90,100]);
  assert.equal(costPlan({separateWorker:true}).profiles[1].totalUSD,114);
});
test("measured cost scenario flags currency and run rate risk without sending notifications",()=>{
  const p=costPlan(JSON.parse(readFileSync("demo/cost-scenario.json","utf8")));
  assert.equal(p.configuredLimitINR,8360);
  assert.equal(p.suggestedWholeDollarAlert,84);
  assert.equal(p.tracking.straightLineINR,9500);
  assert.deepEqual(p.tracking.actualAlerts,[75,90]);
  assert.equal(p.profiles[1].totalUSD,99.5);
  assert.throws(()=>costPlan({transferOverageUSD:-1}));
  assert.throws(()=>costPlan({inrperusd:100}));
  assert.throws(()=>costPlan({month:{actualUSD:55,elapsedDays:31,days:30}}));
});
test("GCE requires the production socket, approved SHA, isolated hosts and scoped credentials",()=>{
  const production = { APP_ENV:"production", NODE_ENV:"production", CONTAINER:"yes",
    GUEST_HOST:"nbbh.shop", STAFF_HOST:"staff.nbbh.shop", DB_PROVIDER:"gce-socket",
    DB_ROLE:"app", NBBH_RELEASE:"a".repeat(40) };
  const secret = path => {
    if(path==="/run/secrets/production_approval")return "nbbh.shop "+production.NBBH_RELEASE;
    assert.equal(path,"/run/secrets/db_password");
    return "b".repeat(64);
  };
  for(const role of ["app","migrate","report"]){
    const result=target({...production,DB_ROLE:role},secret);
    assert.equal(result.hosted,true);
    assert.equal(result.config.host,"/var/run/postgresql");
    assert.equal(result.config.database,"nbbh_production");
    assert.equal(result.config.user,"nbbh_production_"+role);
  }
  for(const overrides of [
    {NBBH_RELEASE:"b".repeat(40)},{NBBH_RELEASE:""},{CONTAINER:"no"},{DB_ROLE:"postgres"},
    {DB_HOST:"postgres"},{PGHOST:"localhost"},{PGOPTIONS:"-c search_path=other"},
    {DATABASE_URL:"postgres://postgres/nbbh_production"},{APP_ENV:"local"},
    {GUEST_HOST:"staff.nbbh.shop"},{STAFF_HOST:"staff.staging.nbbh.shop"},{NBBH_DRILL:"yes"},
    {DB_PROVIDER:"unrecognised"},{NODE_ENV:"test"}
  ])assert.throws(()=>target({...production,...overrides},secret));
  assert.throws(()=>target(production,p=>p.endsWith("password")?"":secret(p)));
});

test("offline Compute Engine plan separates cutover, restricts SSH and requires explicit inputs",()=>{
  const inputs={project:"example-erp",zone:"asia-south1-a",machine:"e2-standard-2",diskGiB:"80",retentionDays:"7"};
  const [plan,launch]=gcePlan(inputs).split("# Separate launch step");
  assert.match(plan,/--project=example-erp compute networks create nbbh-shop/);
  assert.match(plan,/--region=asia-south1 /);
  assert.match(plan,/--allow=tcp:22 --source-ranges=35\.235\.240\.0\/20/);
  assert.match(plan,/--no-service-account --no-scopes/);
  assert.match(plan,/--max-retention-days=7 /);
  assert.match(plan,/--boot-disk-size=80GB/);
  assert.doesNotMatch(plan,/0\.0\.0\.0\/0|tcp:80|tcp:443|5432|billing|services enable/);
  assert.match(launch,/--allow=tcp:80,tcp:443 --source-ranges=0\.0\.0\.0\/0/);
  for (const key of Object.keys(inputs)) {
    assert.throws(()=>gcePlan({...inputs,[key]:undefined}));
    assert.throws(()=>gcePlan({...inputs,[key]:inputs[key]+" --other"}));
  }
  assert.throws(()=>gcePlan({...inputs,zone:"asia-south1"}));
  assert.throws(()=>gcePlan({...inputs,retentionDays:"0"}));
});

import { reportCurrent, interval, timeout } from "./maintenance-health.mjs";
import { mkdtempSync, rmSync, writeFileSync, statSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("report probes cover the next run and refuse missing, invalid, future and stale markers", () => {
  const dir = mkdtempSync(join(tmpdir(),"nbbh-report-"));
  const path = join(dir,"reconciled");
  try {
    assert.equal(reportCurrent(path),false);
    assert.equal(reportCurrent(dir),false);
    writeFileSync(path,"xx");
    assert.equal(reportCurrent(path),false);
    writeFileSync(path,"ok");
    const t = statSync(path).mtimeMs;
    assert.equal(reportCurrent(path,t - 1),false);
    assert.equal(reportCurrent(path,t),true);
    assert.equal(reportCurrent(path,t + interval + timeout),true);
    assert.equal(reportCurrent(path,t + interval + timeout + 1),false);
  } finally {
    rmSync(path,{force:true});
    rmdirSync(dir);
  }
  for (const profile of ["staging","production","gce"]) {
    const source = readFileSync("compose."+profile+".yml","utf8");
    const service = source.split("\n  report:")[1].split("\n  migrate:")[0];
    assert.match(service,/start_period: 180s/);
    assert.ok(service.includes('test: ["CMD","node","scripts/maintenance-health.mjs"]'));
  }
});

import { checkPerformanceEvidence } from "./check-performance.mjs";

test("historical queue and soak measurements retain failures and match published tables", () => {
  const read = path => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
  const paired = JSON.parse(read("evidence/v9-queue-pilots-123.json"));
  const soak = JSON.parse(read("evidence/v9-soak-123.json"));
  const report = read("docs/V9_PERFORMANCE_REPORT.md");
  const verify = (a, b, text) => checkPerformanceEvidence(a, b, text, "9.37.0");
  verify(paired, soak, report);
  for (const change of [
    (a) => { a.baseline.reconciled = true; },
    (a) => { a.baseline.missedTargets = []; },
    (a) => { a.revised.resources.pending++; },
    (a) => { a.revised.resources.peakMiB = 309; },
    (a) => { a.baseline.monitor.window[3] = "nbbh_alarm_sale_p95 1"; },
    (_, b) => { b.monitor.window.push(b.monitor.window[0]); },
    (_, b) => { b.monitor.window[6] = "nbbh_worker_age_seconds 46"; },
    (_, b) => { b.resources.jobs--; },
    (_, b) => { b.resources.cpuLimit = "max 100000"; },
    (_, b) => { b.resources.peakConnections = "12"; },
    (_, b) => { b.completion.failures++; },
    (_, b) => { b.checkpoints[2].sales--; },
    (_, b) => { b.latency[0].count--; },
    (_, b) => { b.latency[2].underTarget = false; },
  ]) {
    const [a, b] = structuredClone([paired, soak]);
    change(a, b);
    assert.throws(() => verify(a, b, report), assert.AssertionError);
  }
  const row = report.split("## Two-hour local load test through migration 123\n")[1].split("\n").find(line=>line.startsWith("| Counter checkout | 5,400"));
  assert.ok(row);
  assert.throws(() => verify(paired, soak, report.replace(row,row+"\n"+row)), /mismatch/);
  for (const value of ["1,838", "4324", "58,809", "1309 MiB"])
    assert.throws(() => verify(paired, soak, report.replaceAll(value, "0")), /mismatch/);
});
