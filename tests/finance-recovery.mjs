import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import pg from "pg";
import { target } from "../database/target.mjs";
import { recoveryDigest } from "../scripts/recovery-controls.mjs";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const fixture = new Map([
  ["receivables", ["customer_documents", "id", "amount"]],
  ["bank-changes", ["bank_reviews", "row_id", "fee"]],
  ["empty-shop", ["supplier_bank_reviews", "debit_id", "entry_id"]],
]).get(process.argv[2]);
assert.ok(fixture, "Select a supported synthetic finance case");
const [table, id, field] = fixture;
const { controlDigest, ok, physical, bank_reconciled, ...controls } = JSON.parse(
  readFileSync(".local/test/ledger-control.json"),
);
assert.equal(ok, true);
assert.match(controlDigest, /^[a-f0-9]{64}$/);
const db = new pg.Client(target().config);
await db.connect();
try {
  await db.query("begin isolation level repeatable read");
  await db.query("set local time zone 'Asia/Kolkata'");
  // Only the temporary copy changes. All other inputs remain identical.
  await db.query(`create temp table evidence_copy as select * from public.${table}`);
  const copy = {
    query: (sql) => db.query(sql.replace(`public.${table} `, "pg_temp.evidence_copy ")),
  };
  assert.equal(await recoveryDigest(copy, controls), controlDigest);
  const amounts = async () =>
    (await db.query(`select ${id},${field} from pg_temp.evidence_copy order by ${id}`)).rows;
  const before = await amounts();
  assert.ok(before.length > 0, "Missing synthetic review or document");
  const changed = await db.query(
    `update pg_temp.evidence_copy set reason=coalesce(reason,'') || ' amended' where ${id}=$1`,
    [before[0][id]],
  );
  assert.equal(changed.rowCount, 1);
  assert.deepEqual(await amounts(), before);
  assert.notEqual(await recoveryDigest(copy, controls), controlDigest,
    "Recovery must detect altered " + table + " evidence even when financial values match");
  console.log("PASS changed " + table + " evidence detected in a temporary copy");
} finally {
  await db.query("rollback");
  await db.end();
}
