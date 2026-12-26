import { readFileSync } from "node:fs";
if (process.env.COMPOSE_LOCAL === "yes") {
  if (process.env.APP_ENV !== "local" || process.env.DATABASE_URL)
    throw Error("Invalid local target");
  const password = readFileSync("/run/secrets/postgres", "utf8").trim();
  if (!/^[a-f0-9]{64}$/.test(password))
    throw Error("Expected generated local credential");
  const recovery = process.env.DRILL_DB === "recovery";
  if (
    recovery &&
    (process.env.NBBH_DRILL !== "disposable" ||
      !process.argv[1]?.endsWith("/scripts/reconcile.mjs"))
  )
    throw Error("Recovery only allowed for the disposable report");
  if (recovery) process.env.APP_ENV = "recovery";
  process.env.DATABASE_URL =
    "postgresql://nbbh:" +
    password +
    "@postgres:5432/" +
    (recovery ? "nbbh_recovery" : "nbbh_local");
}
