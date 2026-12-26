import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

const digest = (text) => createHash("sha256").update(text).digest("hex");

// Three original Git blobs had a mixture of CRLF and LF. Only accept a
// historic mixed checksum when the canonical SQL is the identical release.
const mixed = new Map([
  [
    "d2989eb057aff94be3eff49b9c34560e9330d12cfb5cda57d45f873993309c76",
    "cc591b7cf7650234fca215574428611cae6e1b8636b4c1ecb923aacfefa4f86d",
  ],
  [
    "68b99f1cd2c387448a77f54ed1f3c6070232dfe2b1f6c6f9d5267b359faa3e94",
    "09a5bc969fd06a3cd7a1986ed3b5a636323759fcf0a8486bc0b886bf2336ce6c",
  ],
  [
    "eb5fcdd080034688f344f844a006395b3543d91ba3881d8779f397825f4b2d76",
    "b3e1c35c2aed1c0bba2c9131bdf681ed120c9ce5db682f30d23afa15bdcc5637",
  ],
]);

export function migrationPlan(
  applied,
  files = readdirSync("database"),
  read = (name) => readFileSync("database/" + name, "utf8"),
) {
  const names = files.filter((name) => name.endsWith(".sql")).sort();
  if (!names.length || applied.length > names.length)
    throw Error("Missing migration files");
  const pending = [];
  // Validate the entire prefix before running any pending statement. Never
  // overwrite the ledger or re-run SQL to repair a gap.
  for (const [index, name] of names.entries()) {
    if (name !== String(index + 1).padStart(3, "0") + ".sql")
      throw Error("Unexpected migration order: " + name);
    const sql = read(name).replaceAll("\r\n", "\n");
    if (!sql.trim() || sql.includes("\r"))
      throw Error("Invalid migration source: " + name);
    const hash = digest(sql);
    if (index >= applied.length) {
      pending.push({ name, sql, hash });
      continue;
    }
    const prior = applied[index];
    if (prior.name !== name)
      throw Error("Migration history differs at " + name);
    if (prior.hash === hash) continue;
    if (
      (index < 50 || (names.length >= 65 && index < 73)) &&
      typeof prior.hash === "string" &&
      (prior.hash === mixed.get(hash) ||
        prior.hash === digest(sql.replaceAll("\n", "\r\n")))
    )
      continue;
    throw Error("Migration changed: " + name);
  }
  return pending;
}

// The warehouse branch numbered its 16 migrations 039–054. They are now
// 062–077. Validate the entire old sequence before moving any ledger row.
// The original 038 prefix and all recorded hashes stay intact.
export function upgradePlan(applied) {
  const files = migrationPlan([]);
  const plan = (rows) => migrationPlan(rows);
  const first = applied[38];
  if (!first || first.name !== "039.sql" || applied.length > 54)
    return { moves: [], pending: plan(applied) };
  const matches = (row, file, windows) => row.hash === file.hash ||
    (windows && row.hash === digest(file.sql.replaceAll("\n","\r\n")));
  if (!matches(first, files[61], true))
    return { moves: [], pending: plan(applied) };
  plan(applied.slice(0,38));
  const moves = applied.slice(38).map((prior,offset) => {
    const file = files[61 + offset];
    if (prior.name !== files[38 + offset].name || !matches(prior,file,offset < 12))
      throw Error("Invalid warehouse migration history at " + prior.name);
    return { from: prior.name, to: file.name, hash: prior.hash };
  });
  return { moves, pending: [...files.slice(38,61), ...files.slice(61 + moves.length)] };
}
