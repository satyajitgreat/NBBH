import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const stop = new AbortController();
process.once("SIGTERM", () => stop.abort());
while (!stop.signal.aborted) {
  const proc = spawn(process.execPath, ["scripts/reconcile.mjs"], { stdio: "ignore" });
  const ok = await new Promise(resolve => proc.once("exit", code => resolve(code === 0)));
  console.log(JSON.stringify({ job: "reconcile", ok, time: new Date() }));
  if (ok) writeFileSync("/tmp/reconciled", "ok");
  else process.exit(1);
  await delay(900000, undefined, { signal: stop.signal }).catch(err => {
    if (err.name !== "AbortError") throw err;
  });
}
