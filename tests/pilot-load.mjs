// Synthetic, disposable, loopback-only. Four connected browser queues and
// 21 other API sessions. No real provider or peripheral interaction.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { randomUUID, scryptSync } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { cpus, totalmem } from "node:os";
import pg from "pg";
import { chromium } from "playwright-core";
import { healthSignals } from "../scripts/health-signals.mjs";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const base = "http://127.0.0.1:4100",
  staff = "http://127.0.0.1:4101";
const db = new pg.Client(target().config);
await db.connect();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: [
    "--no-sandbox",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
  ],
});
const credentials = JSON.parse(readFileSync(".local/test/users.json"));
const cgroup = (name) =>
  existsSync("/sys/fs/cgroup/" + name)
    ? readFileSync("/sys/fs/cgroup/" + name, "utf8").trim()
    : null;
const usage = () =>
  Number(cgroup("cpu.stat")?.match(/^usage_usec (\d+)/m)?.[1] ?? NaN);
let sampler, sample, sampleError;
const resources = {
  samples: 0,
  peakConnections: 0,
  peakActive: 0,
  maxOutstanding: 0,
  peakMiB: null,
};
async function measure() {
  const {
    rows: [r],
  } = await db.query(
    "select count(*)::int connections,count(*) filter(where state='active' and pid<>pg_backend_pid())::int active,(select count(*)::int from outbox where done is null) pending from pg_stat_activity where datname=current_database()",
  );
  resources.peakConnections = Math.max(
    resources.peakConnections,
    r.connections,
  );
  resources.peakActive = Math.max(resources.peakActive, r.active);
  resources.maxOutstanding = Math.max(resources.maxOutstanding, r.pending);
  const bytes = cgroup("memory.current");
  if (bytes)
    resources.peakMiB = Math.max(
      resources.peakMiB ?? 0,
      Math.ceil(Number(bytes) / 1048576),
    );
  resources.samples++;
}
const times = { checkout: [], approval: [], queue: [], guest: [] };
const soak = process.argv.includes("--soak");
const rounds = soak ? 600 : process.argv.includes("--smoke") ? 1 : 30;
const intervalMs = soak ? 12000 : 30000;
if (soak) assert.equal((await db.query(
  "select from stock where loc in ('A','B','C','D') and sku in ('BK2','BK3','BK4','BK6') and units >= 1800"
)).rowCount, 16);
let failures = 0;
const closed = new Set(),
  sold = new Set();
async function person(loc, role) {
  let body = {};
  if (role) {
    const userId = "pilot-" + randomUUID(),
      password = randomUUID();
    await db.query(
      "insert into users(uid,role,loc,device,password) values($1,$2,$3,$4,$5)",
      [
        userId,
        role,
        loc,
        userId,
        scryptSync(password, userId, 32).toString("hex"),
      ],
    );
    body = { userId, password };
    if (role === "REVIEWER") {
      const page = await browser.newPage();
      page.setDefaultTimeout(12000);

      await page.goto(staff);
      await page.getByLabel("Staff ID").fill(userId);
      await page.getByLabel("Password").fill(password);
      const initial = page.waitForResponse((r) =>
        new URL(r.url()).pathname === "/api/v1/events/" + loc + "/orders",
      );
      await page.getByRole("button", { name: "Sign in" }).click();
      const queue = await initial;
      assert.equal(queue.status(), 200);
      assert.deepEqual((await queue.json()).items, []);
      await page.getByRole("heading", { name: "Pickup queue" }).waitFor();
      // Name the failing lane without logging order IDs, headers or bodies.
      const failed = (reason, request) => {
        failures++;
        const lane = request && new URL(request.url()).pathname.endsWith("/orders")
          ? "queue" : request ? "api" : "page";
        console.error("PILOT_FAILURE", JSON.stringify({ loc, lane, reason }));
      };
      page.on("requestfailed", (request) => {
        if (request.url().includes("/api/v1/")) failed("transport", request);
      });
      page.on("pageerror", () => failed("render"));
      page.on("response", (r) => {
        if (r.url().includes("/api/v1/") && r.status() >= 400) failed(r.status(), r.request());
      });
      return page;
    }
  }
  const { token, deviceId } = await call(role ? "login" : "guestSession", {
    base,
    body,
  });
  const api = (op, body, row = {}, key) =>
    call(op, { base, token, id: row.id, version: row.version, body, key });
  if (role === "CASHIER")
    api.shiftId = (
      await api("openShift", { deviceId, locationId: loc, openingCashPaise: 0 })
    ).shiftId;
  return api;
}
async function counter(api) {
  const { shiftId } = api,
    saleIntentId = randomUUID();
  const quote = await api("quote", {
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
  });
  const start = performance.now();
  const result = await api(
    "checkout",
    {
      shiftId,
      saleIntentId,
      quoteId: quote.quoteId,
      handoverConfirmed: true,
      tenders: [{ kind: "CASH", amountPaise: quote.totalPaise }],
    },
    { version: quote.version },
  );
  times.checkout.push(performance.now() - start);
  assert.ok(result.invoiceId && result.receiptId);
  assert.ok(!sold.has(result.invoiceId));
  sold.add(result.invoiceId);
}
async function family(site, index) {
  const { loc, page, packer, guests, tills } = site,
    guest = guests[index];
  const draft = await guest("draft", { eventId: loc });
  const quote = await guest(
    "estimate",
    { recipeId: loc + "-5-Hindi", exclude: [] },
    draft,
  );
  const start = performance.now();
  const order = await guest("submit", { quoteId: quote.quoteId }, quote);
  times.guest.push(performance.now() - start);
  // Timing begins before submitting. This conservatively includes network,
  // application and commit time plus the queue's poll and DOM rendering.
  await page.getByText(order.id, { exact: true }).waitFor({ state: "visible" });
  times.queue.push(performance.now() - start);
  assert.equal(
    (await page.locator("strong").allTextContents()).filter(
      (x) => /^[0-9a-f-]{36}$/.test(x) && x !== order.id,
    ).length,
    0,
  );
  async function review(button, op) {
    const target = page.getByRole("button", { name: button, exact: true });
    await target.waitFor();
    const ready = page.waitForResponse((r) =>
      r.url().endsWith("/orders/" + order.id + "/" + op),
    );
    const t = performance.now();
    await target.click();
    const response = await ready;
    assert.equal(response.status(), 200);
    const result = await response.json();
    if (op === "approve") times.approval.push(performance.now() - t);
    return result;
  }
  await review("Claim", "claim");
  const accepted = await review("Approve and hold", "approve");
  const ready = await guest("tender", {}, accepted);
  const paid = await tills[index](
    "cash",
    { amountPaise: ready.totalPaise },
    ready,
  );
  const packed = await packer(
    "pack",
    { books: true, stationery: true, notebooks: true },
    paid,
  );
  const proof = await guest("proof", {}, packed);
  const handed = await packer(
    "handover",
    { proof: proof.proof, skuIds: paid.items.map((x) => x.skuId) },
    proof,
  );
  assert.equal(handed.state, "CLOSED");
  assert.equal(handed.id, order.id);
  assert.ok(!closed.has(handed.id));
  closed.add(handed.id);
  await page
    .getByText(order.id, { exact: true })
    .waitFor({ state: "detached" });
}
try {
  assert.ok(credentials.admin);
  assert.equal(
    (await db.query("select from invoices union all select from orders"))
      .rowCount,
    0,
  );
  const sites = [];
  for (const loc of "ABCD") {
    const page = await person(loc, "REVIEWER"),
      packer = await person(loc, "PACKER"),
      guests = [await person(loc), await person(loc)],
      tills = [await person(loc, "CASHIER"), await person(loc, "CASHIER")];
    if (loc === "A") tills.push(await person(loc, "CASHIER"));
    sites.push({ loc, page, packer, guests, tills });
  }
  console.log(
    "PILOT",
    JSON.stringify({
      sessions: 25,
      schools: 4,
      rounds,
      intervalMs,
      cpu: cpus()[0].model,
      logical: cpus().length,
      memoryMiB: Math.round(totalmem() / 1048576),
    }),
  );
  await measure();
  sampler = setInterval(() => {
    if (!sample)
      sample = measure()
        .catch((e) => {
          sampleError = e;
        })
        .finally(() => {
          sample = undefined;
        });
  }, 250);
  const cpuStart = usage();
  const start = performance.now();
  for (let i = 0; i < rounds; i++) {
    await Promise.all(
      sites.map(async (site) => {
        await Promise.all(site.tills.map(counter));
        await family(site, 0);
        await family(site, 1);
      }),
    );
    assert.equal(failures, 0);
    console.log(
      "ROUND",
      i + 1,
      "elapsed",
      Math.round((performance.now() - start) / 1000),
      "orders",
      closed.size,
      "sales",
      sold.size,
    );
    if (rounds > 1)
      await wait(Math.max(0, start + (i + 1) * intervalMs - performance.now()));
  }
  const elapsed = Math.round(performance.now() - start);
  assert.equal(sold.size, rounds * 9);
  assert.equal(closed.size, rounds * 8);
  clearInterval(sampler);
  await sample;
  if (sampleError) throw sampleError;
  const cpuEnd = usage();
  const lag = (
    await db.query(
      "select count(*)::int jobs, count(*) filter(where done is null)::int pending, round(max(extract(epoch from done-at))*1000) max_lag_ms from outbox",
    )
  ).rows[0];
  console.log(
    "RESOURCES",
    JSON.stringify({
      ...resources,
      ...lag,
      meanCpuPercentOneCore: Number.isFinite(cpuEnd - cpuStart)
        ? Math.round((cpuEnd - cpuStart) / (10 * elapsed))
        : null,
      cpuLimit: cgroup("cpu.max"),
      memoryLimit: cgroup("memory.max"),
    }),
  );
  if (rounds > 1) {
    assert.ok(elapsed >= rounds * intervalMs - 2);
    assert.ok(elapsed <= rounds * intervalMs * 1.01);
    assert.equal(lag.pending, 0);
    const probe = await fetch(base + "/metrics", {redirect:"error",signal:AbortSignal.timeout(5000)});
    assert.ok(probe.ok);
    const snapshot = await probe.text();
    const signals = healthSignals(snapshot);
    console.log(
      "MONITOR",
      JSON.stringify({
        signals,
        window: snapshot
          .split("\n")
          .filter((x) =>
            /^nbbh_(completed_sales|slow_sales|alarm_|worker_age|oldest_job)/.test(
              x,
            ),
          ),
      }),
    );
    assert.deepEqual(signals, []);
    assert.ok(
      snapshot.includes(
        'nbbh_http_duration_ms_count{lane="checkout"} ' + rounds * 9 + "\n",
      ),
    );
  }
  const targets = { checkout: 2000, approval: 2000, queue: 3000 };
  const missed = [];
  for (const [operation, t] of Object.entries(times)) {
    t.sort((a, b) => a - b);
    assert.equal(t.length, rounds * (operation === "checkout" ? 9 : 8));
    const p95 = t[Math.ceil(t.length * 0.95) - 1],
      target = targets[operation];
    if (target && p95 >= target) missed.push(operation);
    console.log(
      "LATENCY",
      JSON.stringify({
        operation,
        count: t.length,
        p50: Math.round(t[Math.ceil(t.length * 0.5) - 1]),
        p95: Math.round(p95),
        targetMs: target ?? null,
        underTarget: target ? p95 < target : null,
        max: Math.round(t.at(-1)),
      }),
    );
  }
  assert.equal(
    (await db.query("select from orders where state<>'CLOSED'")).rowCount,
    0,
  );
  assert.equal((await db.query("select from invoices")).rowCount, rounds * 17);
  assert.equal((await db.query("select from receipts")).rowCount, rounds * 17);
  assert.equal(
    (await db.query("select from journal where debit='Cash'")).rowCount,
    rounds * 17,
  );
  assert.equal(
    (await db.query("select from stock where held<>0 or units<0")).rowCount,
    0,
  );
  assert.equal(failures, 0);
  if (rounds > 1)
    assert.deepEqual(
      missed,
      [],
      "P95 engineering targets missed: " + missed.join(", "),
    );
  console.log(
    rounds > 1 ? "PASS synthetic pilot" : "PASS single-round smoke only",
    JSON.stringify({
      elapsed,
      failures,
      orders: closed.size,
      sales: sold.size,
    }),
  );
} finally {
  clearInterval(sampler);
  await sample;
  await browser.close();
  await db.end();
}
