import { spawn } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

import { marker, interval, timeout } from "./maintenance-health.mjs";
const clear = () => rmSync(marker, { force: true });
clear();
const stop = new AbortController();
process.once("SIGTERM", () => stop.abort());
while (!stop.signal.aborted) {
  // Run with the same environment preloads as the container's preflight.
  const proc = spawn(process.execPath, [...process.execArgv, "scripts/reconcile.mjs"], { stdio: "ignore", timeout, killSignal: "SIGKILL" });
  const terminate = () => proc.kill("SIGTERM");
  stop.signal.addEventListener("abort", terminate, { once: true });
  const code = await new Promise(resolve => {
    proc.once("error", () => resolve("START_FAILED"));
    proc.once("exit", (status, signal) => resolve(status ?? signal));
  });
  stop.signal.removeEventListener("abort", terminate);
  if (stop.signal.aborted) break;
  const ok = code === 0;
  console.log(JSON.stringify({ job: "reconcile", ok, code, time: new Date() }));
  if (!ok) {
    process.exitCode = 1;
    break;
  }
  writeFileSync(marker, "ok", { mode: 0o600 });
  await delay(interval, undefined, { signal: stop.signal }).catch(err => {
    if (err.name !== "AbortError") throw err;
  });
}
clear();
