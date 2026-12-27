import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const stop = new AbortController();
process.once("SIGTERM", () => stop.abort());
while (!stop.signal.aborted) {
  // Run with the same environment preloads as the container's preflight.
  const proc = spawn(process.execPath, [...process.execArgv, "scripts/reconcile.mjs"], { stdio: "ignore" });
  const code = await new Promise(resolve => {
    proc.once("error", () => resolve("START_FAILED"));
    proc.once("exit", (status, signal) => resolve(status ?? signal));
  });
  const ok = code === 0;
  console.log(JSON.stringify({ job: "reconcile", ok, code, time: new Date() }));
  if (ok) writeFileSync("/tmp/reconciled", "ok");
  else process.exit(1);
  await delay(900000, undefined, { signal: stop.signal }).catch(err => {
    if (err.name !== "AbortError") throw err;
  });
}
