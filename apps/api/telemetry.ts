import type { Request, Response } from "express";
import type { Pool } from "pg";

// No request IDs, order references, URL strings, users or payload values become labels.
export function directProbe(req: Request) {
  return (
    req.method === "GET" &&
    ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
      req.socket.remoteAddress ?? "",
    ) &&
    /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(
      req.get("host") ?? "",
    ) &&
    !Object.keys(req.headers).some(
      (name) =>
        name === "forwarded" ||
        name.startsWith("x-forwarded-") ||
        name === "x-real-ip" ||
        name === "origin",
    )
  );
}
const bounds = [50, 100, 250, 500, 1000, 2000, 3000, 5000, 10000, Infinity];
export function recorder() {
  let active = 0;
  // Monotonic time and a fixed 10-minute ring. No request samples survive a restart.
  const recent = Array.from({ length: 601 }, () => ({
    second: -1,
    total: 0,
    errors: 0,
    sales: 0,
    slow: 0,
    uncertain: 0,
  }));
  function windows(now: number) {
    const second = Math.floor(now / 1000);
    const minutes = Array.from({ length: 5 }, () => ({ total: 0, errors: 0 }));
    let sales = 0,
      slow = 0,
      uncertain = 0;
    for (const x of recent) {
      const age = second - x.second;
      if (x.second < 0 || age < 0 || age > 600) continue;
      if (age <= 60) uncertain += x.uncertain;
      if (age === 0) continue;
      if (age <= 300) {
        const minute = minutes[Math.floor((age - 1) / 60)];
        minute.total += x.total;
        minute.errors += x.errors;
      }
      sales += x.sales;
      slow += x.slow;
    }
    const persistent =
      second >= 300 &&
      minutes.every((m) => m.total > 0 && m.errors * 100 > m.total);
    return [
      `nbbh_completed_sales_10m ${sales}`,
      `nbbh_slow_sales_10m ${slow}`,
      `nbbh_alarm_server_errors ${Number(persistent)}`,
      `nbbh_alarm_sale_p95 ${Number(second >= 600 && sales >= 100 && slow * 20 > sales)}`,
      `nbbh_alarm_checkout_review ${Number(uncertain > 0)}`,
    ];
  }
  const lanes = new Map<
    string,
    {
      counts: number[];
      duration: number;
      inflight: number;
      failed: number;
      limited: number;
      denied: number;
      interrupted: number;
    }
  >();
  for (const name of ["checkout", "guest_session", "guest_cash", "approval", "refund", "other"])
    lanes.set(name, {
      counts: bounds.map(() => 0),
      duration: 0,
      inflight: 0,
      failed: 0,
      limited: 0,
      denied: 0,
      interrupted: 0,
    });
  function begin(op: string, now = performance.now()) {
    const name =
      op === "checkout"
        ? "checkout"
        : op === "cash"
          ? "guest_cash"
          : op === "approve"
            ? "approval"
            : [
                  "refund",
                  "payGuestRefund",
                  "completeExchange",
                  "authorize",
                  "cancelPickup",
                ].includes(op)
              ? "refund"
              : op === "guestSession" ? "guest_session" : "other";
    const lane = lanes.get(name)!;
    active++;
    lane.inflight++;
    let done = false;
    return (status: number, end = performance.now()) => {
      if (done) return;
      done = true;
      active--;
      lane.inflight--;
      const ms = Math.max(0, end - now);
      const second = Math.floor(end / 1000);
      const bucket = recent[second % recent.length];
      if (bucket.second !== second)
        Object.assign(bucket, {
          second,
          total: 0,
          errors: 0,
          sales: 0,
          slow: 0,
          uncertain: 0,
        });
      bucket.total++;
      if (status >= 500) bucket.errors++;
      if (name === "checkout" || name === "guest_cash") {
        if (status === 0 || status >= 500) bucket.uncertain++;
        if (status >= 200 && status < 300) {
          bucket.sales++;
          if (ms > 2000) bucket.slow++;
        }
      }
      lane.duration += ms;
      if (status === 0) lane.interrupted++;
      else if (status >= 500) lane.failed++;
      else if (status === 429) lane.limited++;
      else if (status === 401 || status === 403) lane.denied++;
      bounds.forEach((bound, i) => {
        if (ms <= bound) lane.counts[i]++;
      });
    };
  }
  function watch(op: string, res: Response) {
    const finish = begin(op);
    res.once("finish", () => finish(res.statusCode));
    res.once("close", () => finish(res.writableFinished ? res.statusCode : 0));
  }
  function report(now = performance.now()) {
    const lines = [
      ...windows(now),
      `nbbh_inflight ${active}`,
      "# TYPE nbbh_http_duration_ms histogram",
    ];
    for (const [name, lane] of lanes) {
      const label = 'lane="' + name + '"';
      bounds.forEach((b, i) =>
        lines.push(
          `nbbh_http_duration_ms_bucket{${label},le="${isFinite(b) ? b : "+Inf"}"} ${lane.counts[i]}`,
        ),
      );
      lines.push(
        `nbbh_http_duration_ms_count{${label}} ${lane.counts.at(-1)}`,
        `nbbh_http_duration_ms_sum{${label}} ${lane.duration.toFixed(3)}`,
      );
    }
    for (const key of [
      "failed",
      "limited",
      "denied",
      "interrupted",
      "inflight",
    ] as const)
      for (const [name, lane] of lanes)
        lines.push(
          `nbbh_http_${key}${key === "inflight" ? "" : "_total"}{lane="${name}"} ${lane[key]}`,
        );
    return lines.join("\n") + "\n";
  }
  return { begin, watch, report };
}
export async function resources(pool: Pool) {
  const m = process.memoryUsage();
  const lines = [
    `nbbh_uptime_seconds ${Math.floor(process.uptime())}`,
    `nbbh_resident_bytes ${m.rss}`,
    `nbbh_heap_bytes ${m.heapUsed}`,
    `nbbh_pool_open ${pool.totalCount}`,
    `nbbh_pool_idle ${pool.idleCount}`,
    `nbbh_pool_waiting ${pool.waitingCount}`,
  ];
  // Don't queue monitoring queries behind customer traffic.
  if (
    pool.waitingCount ||
    (!pool.idleCount && pool.totalCount >= pool.options.max)
  )
    lines.push("nbbh_probe_available 0");
  else
    try {
      const {
        rows: [s],
      } =
        await pool.query(`select count(*)::int pending,coalesce(greatest(0,extract(epoch from clock_timestamp()-min(at)))::int,0) lag,
      coalesce((select case mode when 'OPEN' then 0 when 'PICKUP_ONLY' then 1 else 2 end from service_gate where singleton),-1) restriction,
      (select coalesce(max(extract(epoch from clock_timestamp()-heartbeat))::int,-1) from planning_worker) heartbeat
      from outbox where done is null`);
      lines.push(
        "nbbh_probe_available 1",
        `nbbh_service_restricted ${s.restriction}`,
        `nbbh_jobs_pending ${s.pending}`,
        `nbbh_oldest_job_seconds ${s.lag}`,
        `nbbh_worker_age_seconds ${s.heartbeat}`,
      );
    } catch {
      lines.push("nbbh_probe_available 0");
    }
  return lines.join("\n") + "\n";
}
