import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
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

// Build readiness and migration validation from the same restricted list.
// The last eight Windows warehouse files moved from 066–073 to 106–113.
export function legacyHashes(index, count, sql) {
  if (!(index < 50 || (count >= 65 && (index < 73 || (index >= 105 && index < 113))))) return [];
  return [mixed.get(digest(sql)), digest(sql.replaceAll("\n", "\r\n"))].filter(Boolean);
}

export function migrationPlan(
  applied,
  files = readdirSync("database"),
  read = (name) => readFileSync("database/" + name),
) {
  const names = files.filter((name) => name.toLowerCase().endsWith(".sql")).sort();
  if (!names.length || applied.length > names.length)
    throw Error("Missing migration files");
  const pending = [];
  // Validate the entire prefix before running any pending statement. Never
  // overwrite the ledger or re-run SQL to repair a gap.
  for (const [index, name] of names.entries()) {
    if (name !== String(index + 1).padStart(3, "0") + ".sql")
      throw Error("Unexpected migration order: " + name);
    const raw = read(name);
    const sql = (typeof raw === "string" ? raw : utf8.decode(raw)).replaceAll("\r\n", "\n");
    if (!sql.trim() || /[\r\0]/.test(sql))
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
    if (typeof prior.hash === "string" && legacyHashes(index,names.length,sql).includes(prior.hash)) continue;
    throw Error("Migration changed: " + name);
  }
  return pending;
}

// Applied receipts only describe the past. Check the entire shipped sequence,
// including unapplied SQL and the final migration, against the build manifest.
export function migrationManifest(files) {
  return {
    migrations: files.length,
    schemaDigest: digest(files.map(({ name, hash }) => name + ":" + hash).join("\n")),
  };
}

export function verifyMigrationBundle(files) {
  const release = JSON.parse(readFileSync("database/schema.json", "utf8"));
  const actual = migrationManifest(files);
  if (actual.migrations !== release.migrations || actual.schemaDigest !== release.schemaDigest)
    throw Error("Migration bundle differs from the generated release");
}

// The warehouse branch numbered its 16 migrations 039–054. They are now
// 062–065 and 106–117. Validate the entire old sequence before moving any ledger row.
// The original 038 prefix and all recorded hashes stay intact.
export function upgradePlan(applied) {
  const files = migrationPlan([]);
  verifyMigrationBundle(files);
  // Validate ledger aliases and execute from the same SQL snapshot.
  const sources = new Map(files.map(({name,sql}) => [name,sql]));
  const plan = (rows) => migrationPlan(rows, [...sources.keys()], name => sources.get(name));
  // The parallel bookshop release occupied 066–082. Retain the recorded
  // SQL hashes and move only a verified, contiguous branch prefix.
  if (files.length >= 122 && applied.length >= 66 && applied.length <= 82 &&
      [files[105].hash,...legacyHashes(105,files.length,files[105].sql)].includes(applied[65].hash)) {
    plan(applied.slice(0,65));
    const moves = applied.slice(65).map((row, i) => {
      const target = files[105+i];
      if (row.name !== files[65+i].name || ![target.hash,...legacyHashes(105+i,files.length,target.sql)].includes(row.hash))
        throw Error("Invalid bookshop migration history at " + row.name);
      return {from:row.name, to:target.name, hash:row.hash};
    });
    return {moves,pending:[...files.slice(65,105), ...files.slice(105+moves.length)]};
  }
  const first = applied[38];
  if (!first || first.name !== "039.sql" || applied.length > 54)
    return { moves: [], pending: plan(applied) };
  const matches = (row, file, windows) => row.hash === file.hash ||
    (windows && row.hash === digest(file.sql.replaceAll("\n","\r\n")));
  if (!matches(first, files[61], true))
    return { moves: [], pending: plan(applied) };
  plan(applied.slice(0,38));
  const warehouse = [...files.slice(61,65), ...files.slice(105,117)];
  const moves = applied.slice(38).map((prior,offset) => {
    const file = warehouse[offset];
    if (prior.name !== files[38 + offset].name || !matches(prior,file,offset < 12))
      throw Error("Invalid warehouse migration history at " + prior.name);
    return { from: prior.name, to: file.name, hash: prior.hash };
  });
  return { moves, pending: files.slice(38).filter(file => !moves.some(move=>move.to===file.name)) };
}
