// Disposable only. Saturate the existing catalogue across the ten seeded schools.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import pg from "pg";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const db = new pg.Client(target().config);
await db.connect();
const one = async (sql, ...p) => (await db.query(sql, p)).rows[0];
const base = "http://127.0.0.1:4100";
const users = JSON.parse(readFileSync(".local/test/users.json"));
const start = (service) =>
  spawn(process.execPath, ["dist/apps/" + service + "/main.js"], {
    stdio: "inherit",
    env: { ...process.env, PORT: "4100" },
  });
async function stop(p) {
  if (p && p.exitCode === null && p.signalCode === null) {
    const end = once(p, "exit");
    p.kill("SIGKILL");
    await end;
  }
}
let worker, api;
async function until(condition, why) {
  for (let i = 0; i < 600; i++) {
    for (const service of [api, worker]) if (service) {
      assert.equal(service.exitCode, null);
      assert.equal(service.signalCode, null);
    }
    if (await condition()) return;
    await wait(100);
  }
  throw Error(why);
}
async function login(userId) {
  const { token, deviceId } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return { token, deviceId };
}
async function open(locationId) {
  const { token, deviceId } = await login("staff" + locationId);
  const { shiftId } = await call("openShift", {
    base,
    token,
    body: { deviceId, locationId, openingCashPaise: 0 },
  });
  return async (skuId) => {
    const saleIntentId = randomUUID();
    const { quoteId, totalPaise, version } = await call("quote", {
      base,
      token,
      body: {
        shiftId,
        saleIntentId,
        cartRevision: 1,
        fulfilmentMode: "IMMEDIATE",
        groups: [
          {
            groupId: "G",
            items: [{ skuId, quantity: 100, disposition: "HAND_OVER" }],
          },
        ],
      },
    });
    const request = {
      base,
      token,
      version,
      key: randomUUID(),
      body: {
        shiftId,
        saleIntentId,
        quoteId,
        handoverConfirmed: true,
        tenders: [{ kind: "CASH", amountPaise: totalPaise }],
      },
    };
    const start = performance.now();
    const receipt = await call("checkout", request);
    const ms = Math.round(performance.now() - start);
    assert.equal(
      (await call("checkout", request)).receiptId,
      receipt.receiptId,
    );
    return ms;
  };
}
async function drain(label, start, expected) {
  await until(
    async () => !(await one("select 1 from outbox where done is null limit 1")),
    label + " did not drain",
  );
  const elapsed = Math.round(performance.now() - start);
  const totals = await one(`with desired as (
 select e.id loc,p.sku from events e cross join products p left join stock s on s.loc=e.id and s.sku=p.sku
 where coalesce(s.units-s.held,0)=0
 ), actual as (
 select x.* from shortages x join events e on e.id=x.loc
 )
 select count(d.sku)::int eligible,count(a.id)::int generated,
 count(*) filter(where d.sku is not null and a.sku is null)::int missed,
 count(*) filter(where d.sku is null or a.need is distinct from 20 or a.revision is distinct from 1 or a.purchase+a.transfer is distinct from 20)::int incorrect,
 (select count(*)::int from (select loc,sku from actual group by loc,sku having count(*)<>1) t) duplicates,
 (select count(*)::int from shortage_history h join actual x on x.id=h.draft) revisions
 from desired d full join actual a using(loc,sku)`);
  const timing = await one(
    `select max(round(extract(epoch from(done-at))*1000))::int "worstEventMs",
 max(round(extract(epoch from(done-at))*1000)) filter(where op='checkout')::int "worstCheckoutEventMs",
 count(*) filter(where op='checkout')::int sales from outbox where id>$1`,
    floor,
  );
  console.log(
    "SWEEP",
    JSON.stringify({ label, elapsed, ...totals, ...timing }),
  );
  assert.deepEqual(totals, {
    eligible: expected,
    generated: expected,
    missed: 0,
    incorrect: 0,
    duplicates: 0,
    revisions: expected,
  });
  assert.equal(await one("select 1 from planning_failures limit 1"), undefined);
  floor = (await one("select max(id) id from outbox")).id;
  return timing.sales;
}
let floor = 0;
try {
  assert.equal((await one("select count(*)::int n from products")).n, 5000);
  assert.equal((await one("select count(*)::int n from events")).n, 10);
  await assert.rejects(fetch(base + "/readyz", {redirect:"error", signal:AbortSignal.timeout(3000)}),
    error => error.cause?.code === "ECONNREFUSED");
  await db.query("update events set active=true where not active");
  await db.query(
    "insert into policy(loc,sku,target) select e.id,p.sku,20 from events e cross join products p on conflict do nothing",
  );
  await db.query("analyze");
  api = start("api");
  await until(
    () =>
      fetch(base + "/readyz", {redirect:"error", signal:AbortSignal.timeout(3000)})
        .then((r) => r.ok)
        .catch(() => false),
    "No API",
  );
  const tills = await Promise.all(Array.from("ABCD", open));
  const admin = await login("admin");
  await db.query("select pg_advisory_lock(87002)");
  worker = start("worker");
  await until(
    () =>
      one(
        "select 1 from pg_locks where locktype='advisory' and objid=87002 and not granted",
      ),
    "No worker",
  );
  await stop(worker);
  worker = undefined;
  await db.query("select pg_advisory_unlock(87002)");
  const first = performance.now();
  const times = await Promise.all(tills.map((t) => t("BK6")));
  assert.equal(
    (
      await one(
        "select count(*)::int n from outbox where op='checkout' and done is null",
      )
    ).n,
    4,
  );
  worker = start("worker");
  assert.equal(
    await drain("worker restart after four checkouts", first, 49976),
    4,
  );
  const second = performance.now();
  const online = await Promise.all(tills.map((t) => t("BK7")));
  assert.equal(await drain("four active tills", second, 49980), 4);
  const repeat = performance.now();
  await call("requestSweep", {
    base,
    token: admin.token,
    body: { reason: "Recheck synthetic demand" },
  });
  assert.equal(await drain("unchanged demand", repeat, 49980), 0);
  assert.equal((await one("select count(*)::int n from invoices")).n, 8);
  assert.equal((await one("select count(*)::int n from receipts")).n, 8);
  console.log(
    "PASS planning load",
    JSON.stringify({
      products: 5000,
      schools: 10,
      tills: 4,
      checkoutMs: [...times, ...online],
    }),
  );
} finally {
  await stop(worker);
  await stop(api);
  await db.end();
}
