// Read-only. Run against an immutable, isolated document snapshot. Never
// print customer names, local paths, individual evidence keys or document bytes.
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { target } from "../database/target.mjs";

async function scan(path, files) {
  const stat = await lstat(path, { bigint: true });
  if (stat.isSymbolicLink()) throw Error("Unexpected link");
  if (stat.isDirectory()) {
    for (const name of await readdir(path)) {
      // Linux accepts a literal backslash, but the recovery extractor does not.
      if (name.includes("\\")) throw Error("Unsupported archive name");
      await scan(join(path, name), files);
    }
    const after = await lstat(path, { bigint: true });
    for (const key of ["dev", "ino", "ctimeNs", "mtimeNs", "nlink"])
      if (after[key] !== stat[key]) throw Error("Directory changed during scan");
    return;
  }
  if (!stat.isFile() || stat.nlink !== 1n || !stat.size)
    throw Error("Invalid file");
  const handle = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
  );
  try {
    const hash = createHash("sha256");
    for await (const part of handle.createReadStream({ autoClose: false }))
      hash.update(part);
    const final = await handle.stat({ bigint: true });
    const current = await lstat(path, { bigint: true });
    for (const key of ["size", "dev", "ino", "ctimeNs", "mtimeNs", "nlink"])
      if (final[key] !== stat[key] || current[key] !== stat[key]) throw Error("Snapshot changed");
    files.push(hash.digest("hex"));
  } finally {
    await handle.close();
  }
}
export async function compareDocuments(root, rows, expected) {
  if (!(await lstat(root)).isDirectory()) throw Error("Directory required");
  const files = [];
  await scan(root, files);
  const found = new Set(files);
  const required = new Set(rows.map((r) => r.fingerprint).filter(Boolean));
  const legacy = rows.filter((r) => !r.fingerprint).length;
  const missing = [...required].filter((h) => !found.has(h)).length;
  const additional = [...found].filter((h) => !required.has(h)).length;
  const links = rows
    .map((r) => [r.kind, r.id, r.fingerprint])
    .map((x) => JSON.stringify(x))
    .sort();
  const manifest = createHash("sha256")
    .update(JSON.stringify([links, files.sort()]))
    .digest("hex");
  return {
    links: rows.length,
    required: required.size,
    files: files.length,
    additional,
    legacy,
    missing,
    manifest,
    ok:
      required.size > 0 &&
      !legacy &&
      !missing &&
      (expected === undefined || manifest === expected),
  };
}
async function run() {
  if (process.argv.length !== 3) throw Error("Snapshot required");
  const source = target();
  if (
    source.hosted
      ? process.env.DB_ROLE !== "report"
      : !["test", "recovery"].includes(process.env.APP_ENV)
  )
    throw Error("Target blocked");
  const db = new pg.Client(source.config);
  await db.connect();
  let rows;
  try {
    await db.query("begin read only");
    rows = (
      await db.query(
        "select kind,id,fingerprint from route_checks union all select 'AGREEMENT',id,fingerprint from route_terms",
      )
    ).rows;
    await db.query("commit");
  } finally {
    await db.end();
  }
  const summary = await compareDocuments(
    resolve(process.argv[2]),
    rows,
    process.env.NBBH_EXPECTED_DOCUMENT_MANIFEST,
  );
  console.log(JSON.stringify(summary));
  if (!summary.ok) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  run().catch(() => {
    console.error(
      "Document verification unavailable. Check the approved snapshot and database role.",
    );
    process.exitCode = 1;
  });
