import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import pg from "pg";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const db = new pg.Client(target().config);
const base = "http://127.0.0.1:4100";
const localProbe = (path,options={}) => fetch(base+path,{
  ...options, redirect:"error",signal:AbortSignal.timeout(5000)
});
let api, worker;
async function stop(child) {
  if (child && child.exitCode === null && child.signalCode === null) {
    const done = once(child, "exit");
    child.kill("SIGKILL");
    await done;
  }
}
async function until(check, why) {
  for (let i = 0; i < 180; i++) {
    if (await check()) return;
    await wait(100);
  }
  assert.fail(why);
}
const one = async (sql, ...args) => (await db.query(sql, args)).rows[0];
async function start() {
  api = spawn(process.execPath, ["dist/apps/api/main.js"], {
    stdio: "inherit",
  });
  await until(async () => {
    assert.equal(api.exitCode, null);
    assert.equal(api.signalCode, null);
    return localProbe("/readyz")
      .then((r) => r.ok)
      .catch(() => false);
  }, "API did not recover");
}
await db.connect();
try {
  assert.equal(
    await localProbe("/readyz")
      .then(() => true)
      .catch(error => { if(error.cause?.code!=="ECONNREFUSED") throw error; return false; }),
    false,
  );
  const users = JSON.parse(readFileSync(".local/test/users.json"));
  const stock = async () =>
    Number(
      (await one("select units from stock where loc='A' and sku='BK6'")).units,
    );
  const initial = await stock();
  await start();
  const metadata = await localProbe("/version").then((r) => r.json());
  assert.match(metadata.contract, /^[a-f0-9]{64}$/);
  assert.equal(
    metadata.migrations,
    Number((await one("select count(*) from migrations")).count),
  );
  for (const path of ["/version", "/metrics"]) {
    const indirect = await localProbe(path, {
      headers: { "X-Forwarded-For": "127.0.0.1" },
    });
    assert.equal(indirect.status, 404);
    assert.equal(
      (
        await localProbe(path, {
          headers: { origin: "https://guest.example.invalid" },
        })
      ).status,
      404,
    );
  }
  await db.query(
    "insert into migrations(name,hash) values('fixture-only.sql','unexpected')",
  );
  try {
    assert.equal((await localProbe("/readyz")).status, 503);
    assert.equal((await localProbe("/livez")).status, 200);
  } finally {
    await db.query("delete from migrations where name='fixture-only.sql'");
  }
  assert.equal((await localProbe("/readyz")).status, 200);
  console.log(
    "PASS direct-only metadata, readiness rejects unexpected schema and liveness stays available",
  );
  // Hold only the disposable fixture's guest insertions. Exercise a lost
  // replacement request both before admission and inside its transaction.
  const session = (options = {}) => call("guestSession", { base, body: {}, ...options });
  const existing = await session();
  const guests = async () => (await one("select count(*)::int n from users where role='GUEST'")).n;
  const initialGuests = await guests();
  const replacing = new AbortController(), waiting = new AbortController();
  const observed = async () => (await localProbe("/metrics")).text();
  const interruptedSession = (control) =>
    assert.rejects(session({ token: existing.token, signal: control.signal }), { name: "AbortError" });
  await db.query("begin");
  await db.query("lock table users in share mode");
  const replacement = interruptedSession(replacing);
  const successful = Promise.all(Array.from({ length: 7 }, () => session()));
  await until(async () => (await one(
    "select count(*)::int n from pg_locks where relation='users'::regclass and not granted and mode='RowExclusiveLock' and pg_backend_pid()=any(pg_blocking_pids(pid))"
  )).n === 8, "The session requests did not reach the fixture lock");
  const queued = interruptedSession(waiting);
  await until(async () => (await observed()).includes('nbbh_http_inflight{lane="guest_session"} 9\n'),
    "The extra guest request was not queued");
  waiting.abort();
  replacing.abort();
  await Promise.all([queued, replacement]);
  await until(async () => (await observed()).includes('nbbh_http_interrupted_total{lane="guest_session"} 2\n'),
    "The session disconnects were not registered");
  await db.query("rollback");
  const newSessions = await successful;
  await until(async () => !(await one(
    "select pid from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid() and xact_start is not null"
  )), "Interrupted session did not roll back");
  assert.equal(await guests(), initialGuests + 7);
  await call("familyOrders", { base, token: existing.token });
  const guestMetrics = await observed();
  assert.match(guestMetrics, /nbbh_http_duration_ms_count\{lane="guest_session"\} 10\n/);
  assert.match(guestMetrics, /nbbh_http_inflight\{lane="guest_session"\} 0\n/);
  for (const value of [existing, ...newSessions]) assert.ok(!guestMetrics.includes(value.token));
  console.log("PASS disconnected family requests preserve the original session and release queue slots");
  const { token, deviceId } = await call("login", {
    base,
    body: { userId: "staffA", password: users.staffA },
  });
  const { shiftId } = await call("openShift", {
    base,
    token,
    body: { deviceId, locationId: "A", openingCashPaise: 0 },
  });
  const saleIntentId = randomUUID(),
    key = randomUUID();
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
          items: [{ skuId: "BK6", quantity: 1, disposition: "HAND_OVER" }],
        },
      ],
    },
  });
  const request = {
    base,
    token,
    key,
    version,
    body: {
      shiftId,
      saleIntentId,
      quoteId,
      handoverConfirmed: true,
      tenders: [{ kind: "CASH", amountPaise: totalPaise }],
    },
  };
  const pay = () => call("checkout", request);
  const counts = () =>
    one(
      "select (select count(*)::int from receipts) receipts,(select count(*)::int from invoices) invoices,(select coalesce(sum(amount),0)::int from journal where debit='Cash') collected",
    );
  await db.query("begin");
  await db.query("lock table journal in share mode");
  const blocked = pay().then(
    () => false,
    (e) => e instanceof TypeError,
  );
  await until(
    () =>
      one(
        "select pid from pg_locks where relation='journal'::regclass and not granted and mode='RowExclusiveLock' and pg_backend_pid()=any(pg_blocking_pids(pid))",
      ),
    "Checkout never reached the journal",
  );
  await stop(api);
  await db.query("rollback");
  assert.equal(await blocked, true);
  await until(
    async () =>
      !(await one(
        "select pid from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid() and xact_start is not null",
      )),
    "Interrupted transaction did not roll back",
  );
  assert.deepEqual(await counts(), { receipts: 0, invoices: 0, collected: 0 });
  assert.equal(await stock(), initial);
  console.log(
    "PASS API exit while blocked on journal rolls back checkout and inventory",
  );
  await start();
  // Interrupt only the connection blocked by this disposable test transaction.
  await db.query("begin");
  await db.query("lock table journal in share mode");
  const interrupted = pay().then(
    () => ({ code: "UNEXPECTED_SUCCESS" }),
    (e) => e,
  );
  const blockedCheckout =
    "from pg_locks where relation='journal'::regclass and not granted and mode='RowExclusiveLock' and pg_backend_pid()=any(pg_blocking_pids(pid))";
  await until(
    () => one("select pid " + blockedCheckout),
    "Missing interrupted checkout",
  );
  assert.equal(
    (
      await one(
        "select pg_terminate_backend(pid) terminated " + blockedCheckout,
      )
    ).terminated,
    true,
  );
  const outcome = await interrupted;
  await db.query("rollback");
  assert.equal(outcome.code, "OUTCOME_UNKNOWN");
  assert.equal(api.exitCode, null);
  assert.equal(
    (await call("command", { base, token, id: key })).state,
    "NOT_SEEN",
  );
  assert.deepEqual(await counts(), { receipts: 0, invoices: 0, collected: 0 });
  assert.equal(await stock(), initial);
  console.log(
    "PASS mid-journal database disconnect rolls back and the same API confirms the missing command",
  );
  const sale = await pay();
  await stop(api);
  await start();
  const replay = await pay();
  const response = await localProbe("/metrics");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const metrics = await response.text();
  assert.match(metrics, /nbbh_http_duration_ms_count\{lane="checkout"\} 1\n/);
  assert.match(metrics, /nbbh_probe_available 1/);
  for (const value of [token, deviceId, sale.receiptId, sale.invoiceId])
    assert.ok(!metrics.includes(value));
  console.log(
    "PASS aggregate checkout metrics after restart contain no session, device or receipt identifiers",
  );
  assert.ok(sale.invoiceId && sale.receiptId);
  assert.equal(replay.invoiceId, sale.invoiceId);
  assert.equal(replay.receiptId, sale.receiptId);
  assert.deepEqual(await counts(), {
    receipts: 1,
    invoices: 1,
    collected: totalPaise,
  });
  assert.equal(await stock(), initial - 1);
  console.log(
    "PASS post-commit API restart and retry retain a single sale, collection and receipt",
  );
  const sign = async (userId) =>
    (await call("login", { base, body: { userId, password: users[userId] } }))
      .token;
  const administrator = await sign("admin"),
    controller = await sign("controller");
  const state = () => call("gateStatus", { base, token: administrator });
  const change = async (token, action) => {
    const { id, version } = await state();
    return call("changeGate", {
      base,
      token,
      id,
      version,
      body: {
        action,
        evidence: randomUUID(),
        reason: "Rehearsal accounting check",
        ...(action === "ACCEPT" ? { reconciled: true } : {}),
      },
    });
  };
  await change(administrator, "STOP");
  await stop(api);
  await start();
  assert.equal((await state()).mode, "HOLD");
  assert.match(
    await localProbe("/metrics").then((r) => r.text()),
    /nbbh_service_restricted 2/,
  );
  assert.equal((await pay()).invoiceId, sale.invoiceId);
  await assert.rejects(call("checkout", { ...request, key: randomUUID() }), {
    code: "SERVICE_PAUSED",
  });
  assert.equal((await counts()).receipts, 1);
  await change(administrator, "REQUEST_OPEN");
  await change(controller, "ACCEPT");
  assert.match(
    await localProbe("/metrics").then((r) => r.text()),
    /nbbh_service_restricted 0/,
  );
  console.log(
    "PASS incident pause survives restart, preserves committed retry and blocks new payment",
  );
  const family = await call("guestSession", { base, body: {} });
  const draft = await call("draft", {
    base,
    token: family.token,
    body: { eventId: "A" },
  });
  const recover = () =>
    call("recover", { base, body: { id: draft.id, secret: draft.secret } });
  await db.query(
    "insert into auth_limits values(encode(sha256(convert_to($1,'utf8')),'hex'),now(),15)",
    ["sensitive:recover:" + draft.id],
  );
  await stop(api);
  await start();
  await assert.rejects(recover(), { code: "RATE_LIMIT" });
  await db.query(
    "update auth_limits set started=now()-interval '61 seconds' where attempts=16 and bucket=encode(sha256(convert_to($1,'utf8')),'hex')",
    ["sensitive:recover:" + draft.id],
  );
  // Stop the browser while the order lock is still held, before new access
  // could be committed. The same saved slip must work on the next attempt.
  for (const [index, op] of ["recover", "restoreToFamily", "replaceRestoreSecret"].entries()) {
    const control = new AbortController();
    await db.query("begin");
    await db.query("lock table orders in share mode");
    const interrupted = assert.rejects(call(op, {
      base, token: family.token, signal: control.signal,
      ...(op === "replaceRestoreSecret" ? { id: draft.id, version: draft.version, body: {} }
        : { body: { id: draft.id, secret: draft.secret } }),
    }), { name: "AbortError" });
    await until(() => one(
      "select from pg_locks where relation='orders'::regclass and not granted and mode='RowExclusiveLock' and pg_backend_pid()=any(pg_blocking_pids(pid))"
    ), "Recovery did not reach the pending update for " + op);
    control.abort();
    await interrupted;
    await until(async () => (await observed()).includes(
      'nbbh_http_interrupted_total{lane="other"} ' + (index + 1) + '\n'
    ), "Missing interrupted request for " + op);
    await db.query("rollback");
    await until(async () => !(await one(
      "select from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid() and xact_start is not null"
    )), "Recovery did not finish rolling back");
    const unchanged = await call("track", { base, token: family.token, id: draft.id });
    assert.equal(unchanged.version, draft.version);
  }
  console.log("PASS interrupted recovery before commit preserves both the prior session and saved slip");
  assert.equal((await recover()).id, draft.id);
  await db.query(
    "insert into auth_limits values('test-expired',now()-interval '2 days',1)",
  );
  console.log(
    "PASS order recovery limit survives restart and expires after its window",
  );
  assert.ok(await one("select from outbox where done is null"));
  await db.query("begin");
  await db.query("lock table planning_worker in share mode");
  const runWorker = () =>
    spawn(process.execPath, ["dist/apps/worker/main.js"], { stdio: "inherit" });
  worker = runWorker();
  await until(
    () =>
      one(
        "select pid from pg_locks where relation='planning_worker'::regclass and not granted and mode='RowExclusiveLock' and pg_backend_pid()=any(pg_blocking_pids(pid))",
      ),
    "Worker never reached precommit heartbeat",
  );
  await stop(worker);
  await db.query("rollback");
  await until(
    async () =>
      !(await one(
        "select pid from pg_locks where locktype='advisory' and objid=87002",
      )),
    "Worker transaction still open",
  );
  assert.equal(
    (
      await one(
        "select count(*)::int n from replay_events where kind='checkout'",
      )
    ).n,
    0,
  );
  assert.ok(
    await one("select 1 from outbox where op='checkout' and done is null"),
  );
  console.log(
    "PASS worker stopped before commit leaves no duplicate event or acknowledgement",
  );
  worker = spawn(process.execPath, ["dist/apps/worker/main.js"], {
    stdio: "inherit",
  });
  await until(
    async () => !(await one("select from outbox where done is null")),
    "Worker did not drain after outage",
  );
  assert.equal(
    await one("select from auth_limits where bucket='test-expired'"),
    undefined,
  );
  console.log(
    "PASS worker restored outstanding projections and pruned obsolete limits",
  );
  assert.equal(
    (
      await one(
        "select count(*)::int n from replay_events where kind='checkout'",
      )
    ).n,
    1,
  );
} finally {
  await db.query("rollback").catch(() => {});
  await stop(worker);
  await stop(api);
  await db.end();
}
