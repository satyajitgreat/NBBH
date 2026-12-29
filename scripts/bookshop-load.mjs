// Bounded local workload, intended for a disposable seeded ERP. No orders or logins.
import { call } from "../packages/api-client/index.ts";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

if (process.env.APP_ENV !== "test")
  throw Error("Use the isolated test database");
const port = Number(process.env.PORT || 4100);
assert.ok(Number.isInteger(port) && port > 0 && port < 65536);
const base = "http://127.0.0.1:" + port;
const { items: schools } = await call("events", { base, signal: AbortSignal.timeout(15000) });
assert.ok(schools.length);
const latencies = [],
  concurrent = 12,
  batches = 12;
const terms = [
  "Maths",
  "Hindi",
  "Geography",
  "Bengali",
  "notebook",
  "no matching school",
];
let finished = 0;
const started = performance.now();
await Promise.all(
  Array.from({ length: concurrent }, async (_, offset) => {
    for (let n = 0; n < batches; n++) {
      const school = schools[(offset + n) % schools.length].id;
      const start = performance.now();
      const r = await call("findBooklists", {
        base,
        query: {
          q: terms[(offset + 3 * n) % terms.length],
          school: n % 3 ? school : "",
        },
        signal: AbortSignal.timeout(15000),
      });
      latencies.push(performance.now() - start);
      assert.ok(r.items.length <= 8 && r.total >= r.items.length);
      if (n % 3) assert.ok(r.items.every((x) => x.eventId === school));
      finished++;
    }
  }),
);
const duration = performance.now() - started;
latencies.sort((a, b) => a - b);
const percentile = (fraction) =>
  Math.ceil(latencies[Math.ceil(fraction * finished) - 1]);
console.log(
  JSON.stringify({
    schools: schools.length,
    concurrent,
    finished,
    durationMs: Math.ceil(duration),
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    p99Ms: percentile(0.99),
  }),
);
