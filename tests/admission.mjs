import { test } from "node:test";
import assert from "node:assert/strict";
import { admission } from "../apps/api/admission.ts";
test("public session admission hands permits over in order, once, with bounded waiting", async () => {
  const enter = admission(1, 2, 1000),
    release = await enter(),
    order = [];
  const a = enter().then((done) => {
    order.push(1);
    return done;
  });
  const b = enter().then((done) => {
    order.push(2);
    return done;
  });
  await assert.rejects(enter(), { code: "SERVICE_BUSY", status: 503 });
  release();
  release();
  const finish = await a;
  assert.deepEqual(order, [1]);
  finish();
  (await b)();
  assert.deepEqual(order, [1, 2]);
});
test("an expired waiter cannot consume a later permit", async () => {
  const enter = admission(1, 1, 15),
    release = await enter();
  await assert.rejects(enter(), { code: "SERVICE_BUSY", status: 503 });
  release();
  (await enter())();
});

test("a disconnected family frees its queue position without releasing another permit", async () => {
  const enter = admission(1, 1, 1000);
  const first = await enter();
  const controller = new AbortController();
  const pending = enter(controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  await assert.rejects(enter(controller.signal), { name: "AbortError" });
  const replacement = enter();
  await assert.rejects(enter(), { code: "SERVICE_BUSY" });
  first();
  const release = await replacement;
  release();
  (await enter())();
});

import { recorder, directProbe, resources } from "../apps/api/telemetry.ts";
test("bounded telemetry counts each request once and never uses user-derived labels", async () => {
  const m = recorder();
  const first = m.begin("checkout", 0);
  assert.match(m.report(), /nbbh_inflight 1/);
  first(502, 2010);
  first(200, 5000);
  m.begin("unknown-private-id", 100)(429, 175);
  m.begin("payGuestRefund", 100)(403, 200);
  m.begin("approve", 100)(0, 101);
  m.begin("guestSession", 0)(503, 8000);
  m.begin("guestSession", 0)(200, 4200);
  const raw = m.report();
  assert.match(raw, /nbbh_http_failed_total\{lane="guest_session"\} 1/);
  assert.match(raw, /nbbh_http_duration_ms_bucket\{lane="guest_session",le="5000"\} 1/);
  assert.match(raw, /nbbh_http_duration_ms_count\{lane="guest_session"\} 2/);
  assert.match(raw, /nbbh_inflight 0/);
  assert.match(
    raw,
    /nbbh_http_duration_ms_bucket\{lane="checkout",le="2000"\} 0/,
  );
  assert.match(
    raw,
    /nbbh_http_duration_ms_bucket\{lane="checkout",le="3000"\} 1/,
  );
  assert.match(raw, /nbbh_http_failed_total\{lane="checkout"\} 1/);
  assert.match(raw, /nbbh_http_limited_total\{lane="other"\} 1/);
  assert.match(raw, /nbbh_http_denied_total\{lane="refund"\} 1/);
  assert.match(raw, /nbbh_http_interrupted_total\{lane="approval"\} 1/);
  assert.ok(!raw.includes("private-id"));
  const pool = {
    totalCount: 10,
    idleCount: 0,
    waitingCount: 0,
    options: { max: 10 },
    query() {
      throw Error("do not queue");
    },
  };
  assert.match(await resources(pool), /nbbh_probe_available 0/);
  const req = {
    method: "GET",
    socket: { remoteAddress: "127.0.0.1" },
    get: () => "127.0.0.1:4100",
    headers: {},
  };
  assert.ok(directProbe(req));
  for (const change of [
    { method: "POST" },
    { socket: { remoteAddress: "192.0.2.1" } },
    { get: () => "example.org" },
    { headers: { "x-forwarded-host": "localhost" } },
  ])
    assert.equal(directProbe({ ...req, ...change }), false);
});

import { healthSignals } from "../scripts/health-signals.mjs";
test("stop signals use rolling five and ten minute windows and expire without new requests", () => {
  const m = recorder(),
    end = 601000;
  for (let minute = 0; minute < 5; minute++) {
    const t = end - 10000 - 60000 * minute;
    for (let n = 0; n < 100; n++) m.begin("other", t - 2)(n < 2 ? 503 : 200, t);
  }
  for (let n = 0; n < 100; n++)
    m.begin("checkout", end - 400000 - (n < 5 ? 2010 : 2000))(
      200,
      end - 400000,
    );
  const sample = (now = end) =>
    m.report(now) +
    "nbbh_probe_available 1\nnbbh_service_restricted 0\nnbbh_worker_age_seconds 8\nnbbh_oldest_job_seconds 1\nnbbh_pool_waiting 0\n";
  assert.deepEqual(healthSignals(sample()), ["alarm_server_errors"]);
  m.begin("cash", end - 8000)(200, end - 5000);
  m.begin("checkout", end - 100)(0, end);
  assert.deepEqual(healthSignals(sample()), [
    "alarm_server_errors",
    "alarm_sale_p95",
    "alarm_checkout_review",
  ]);
  assert.deepEqual(healthSignals(sample(end + 601000)), []);
  assert.deepEqual(
    healthSignals(
      sample(end + 601000)
        .replace("seconds 8", "seconds 46")
        .replace("seconds 1", "seconds 31"),
    ),
    ["oldest_job_seconds", "worker_age_seconds"],
  );
  for (const mode of [-1, 1, 2])
    assert.deepEqual(
      healthSignals(
        sample(end + 601000).replace("restricted 0", "restricted " + mode),
      ),
      ["service_restricted"],
    );
  assert.deepEqual(healthSignals(""), ["metrics_invalid"]);
  assert.deepEqual(healthSignals("nbbh_probe_available 0\n"), [
    "probe_unavailable",
  ]);
  assert.deepEqual(healthSignals(sample() + sample()), ["metrics_invalid"]);
  const healthy = sample(end + 601000);
  assert.deepEqual(healthSignals(healthy.replaceAll("\n", "\r\n")), []);
  for (const invalid of ["nbbh_pool_waiting NaN","nbbh_probe_available"," nbbh_service_restricted 1",'nbbh_alarm_sale_p95{source="extra"} 1'])
    assert.deepEqual(healthSignals(healthy + invalid), ["metrics_invalid"]);
});
test("exactly one percent, expected declines and tiny success samples do not alarm", () => {
  const m = recorder();
  for (let minute = 0; minute < 5; minute++)
    for (let n = 0; n < 100; n++) {
      const t = minute * 60000 + 10000;
      m.begin("other", t - 2)(n === 0 ? 500 : 200, t);
    }
  m.begin("checkout", 260000)(422, 261000);
  m.begin("checkout", 260000)(200, 263000);
  assert.doesNotMatch(m.report(300000), /nbbh_alarm_\w+ 1/);
});
