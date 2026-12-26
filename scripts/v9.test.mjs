import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { target } from "../database/target.mjs";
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
    for(const key of ["NBBH_CHANNEL","EXPO_PUBLIC_API"]){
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
  assert.equal(target(prod,read).config.database,"nbbh_production");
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
  assert.equal(file("production").replaceAll("production","staging"),file("staging"));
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
