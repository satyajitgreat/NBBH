import assert from "node:assert/strict";
import pg from "pg";
import { target } from "../database/target.mjs";
import { recoveryDigest } from "../scripts/recovery-controls.mjs";
import { readFileSync } from "node:fs";
assert.equal(process.env.APP_ENV, "recovery");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).port, "55433");
const db = new pg.Client(target().config);
// reconcile.mjs hashes the raw ledger controls before attaching these two
// summaries. Verify both separately, keeping the v1 backup format intact.
const { controlDigest, ok, physical, bank_reconciled, ...controls } = JSON.parse(
  readFileSync(".local/test/snapshot-control"),
);
assert.equal(ok, true);
await db.connect();
try {
  await db.query("begin isolation level repeatable read");
  assert.deepEqual((await db.query("select * from physical_control")).rows[0],physical);
  assert.equal(bank_reconciled, true);
  const restored = JSON.parse(readFileSync(".local/test/restored-control"));
  assert.equal(restored.bank_reconciled, bank_reconciled);
  assert.equal(restored.controlDigest, controlDigest);
  await db.query(
    "create temp table test_receipts as select * from public.receipts",
  );
  const copy = {
    query: (sql) =>
      db.query(sql.replace("public.receipts ", "pg_temp.test_receipts ")),
  };
  await db.query("set local time zone 'Asia/Kolkata'");
  assert.equal(await recoveryDigest(copy, controls), controlDigest);
  const totals = async () =>
    (await db.query("select count(*),sum(amount) from test_receipts")).rows;
  const before = await totals();
  assert.equal(
    (
      await db.query(
        "update test_receipts set uid='changed-operator' where id=(select id from test_receipts limit 1)",
      )
    ).rowCount,
    1,
  );
  assert.deepEqual(await totals(), before);
  assert.notEqual(await recoveryDigest(copy, controls), controlDigest);
  console.log(
    "PASS altered receipt in temporary copy detected despite identical counts and totals",
  );
} finally {
  await db.query("rollback");
  await db.end();
}
