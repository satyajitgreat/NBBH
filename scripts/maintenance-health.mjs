import { lstatSync, readFileSync } from "node:fs";

export const marker = "/tmp/reconciled";
export const interval = 900_000;
export const timeout = 180_000;

// The next run starts one interval after the previous run finishes.
// A failed run clears the marker immediately, even during the startup grace period.
export function reportCurrent(path = marker, now = Date.now()) {
  try {
    const file = lstatSync(path);
    const age = now - file.mtimeMs;
    return file.isFile() && file.size === 2 &&
      age >= 0 && age <= interval + timeout && readFileSync(path, "utf8") === "ok";
  } catch {
    return false;
  }
}

if (import.meta.main && !reportCurrent()) process.exitCode = 1;
