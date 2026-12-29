import assert from "node:assert/strict";
import pg from "pg";
import { target } from "../database/target.mjs";
import { recoveryDigest, verifyRecoverySequences } from "../scripts/recovery-controls.mjs";
import { readFileSync } from "node:fs";
assert.equal(process.env.APP_ENV, "recovery");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).port, "55433");
const db = new pg.Client(target().config);
// reconcile.mjs hashes the raw ledger controls before attaching these two
// summaries. Verify both separately, outside the raw recovery digest.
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
  const visited = new Set();
  const ordering = new Map();
  const copy = {
    query: (sql) => {
      const table = sql.match(/from public\.(\w+) t order by/);
      if (table) {
        visited.add(table[1]);
        ordering.set(table[1],sql.split("order by ")[1].split(","));
      }
      return db.query(sql.replace("public.receipts ", "pg_temp.test_receipts "));
    },
  };
  await db.query("set local time zone 'Asia/Kolkata'");
  assert.equal(await recoveryDigest(copy, controls), controlDigest);
  const inventory = await db.query("select tablename from pg_tables where schemaname='public'");
  const excluded = new Set(["staff_identity", "staff_invites", "staff_sessions", "sessions"]);
  assert.deepEqual(visited, new Set(inventory.rows.map(r => r.tablename).filter(t => !excluded.has(t))));
  const keys = await db.query(`select t.relname, a.attname, a.attcollation<>0 as collated from pg_index i
    join pg_class t on t.oid=i.indrelid join pg_attribute a on a.attrelid=t.oid and a.attnum=any(i.indkey)
    where i.indisprimary and t.relnamespace='public'::regnamespace`);
  for (const {relname,attname,collated} of keys.rows) {
    if (excluded.has(relname)) continue;
    const expected = attname + (collated ? ' collate "C"' : "");
    const columns = ordering.get(relname).map(k => k.replace(/^"([^"]+)"/, "$1"));
    assert.ok(columns.includes(expected), relname+"."+attname);
  }
  // Check the full set of generated keys, including non-primary invoice numbers.
  const generated = await db.query(`select t.relname || '.' || a.attname as key
    from pg_class t join pg_attribute a on a.attrelid=t.oid
    where t.relnamespace='public'::regnamespace and t.relkind='r'
      and a.attnum>0 and not a.attisdropped
      and pg_get_serial_sequence('public.' || quote_ident(t.relname),a.attname) is not null`);
  assert.deepEqual(await verifyRecoverySequences(db), new Set(generated.rows.map(r=>r.key)));
  await db.query("create temp table test_audit(id bigserial primary key)");
  const counter = {query: sql => db.query(sql.replaceAll("public.audit", "pg_temp.test_audit"))};
  await verifyRecoverySequences(counter);
  await db.query("insert into test_audit(id) values (1)");
  await assert.rejects(verifyRecoverySequences(counter), /Unsafe recovery sequence for audit.id/);
  await db.query("alter sequence pg_temp.test_audit_id_seq restart with 2");
  await verifyRecoverySequences(counter);
  const inserted = await db.query("insert into test_audit default values returning id");
  assert.equal(inserted.rows[0].id, "2");
  await verifyRecoverySequences(counter);
  await db.query("alter sequence pg_temp.test_audit_id_seq restart with 1");
  await assert.rejects(verifyRecoverySequences(counter), /Unsafe recovery sequence for audit.id/);
  await db.query("alter sequence pg_temp.test_audit_id_seq restart with 3 cycle");
  await assert.rejects(verifyRecoverySequences(counter), /Unsafe recovery sequence for audit.id/);
  await db.query("alter sequence pg_temp.test_audit_id_seq no cycle restart with 9223372036854775807");
  await db.query("insert into test_audit default values");
  await assert.rejects(verifyRecoverySequences(counter), /Unsafe recovery sequence for audit.id/);
  await db.query("truncate test_audit restart identity");
  await verifyRecoverySequences(counter);
  // Ownership and dependency alone do not prove the next insert uses the checked ID.
  await db.query("alter table test_audit alter column id set default nextval('test_audit_id_seq') - 1");
  await assert.rejects(verifyRecoverySequences(counter), /Unsafe recovery sequence for audit.id/);
  await db.query("alter table test_audit alter column id set default nextval('test_audit_id_seq')");
  await verifyRecoverySequences(counter);
  await db.query("alter table test_audit alter column id drop default");
  await assert.rejects(verifyRecoverySequences(counter), /Unsafe recovery sequence for audit.id/);
  console.log("PASS restored sequence ownership and next identifiers without advancing them");
  await db.query("create temp table test_shifts as select * from public.shifts");
  const altered = {query: sql => db.query(sql.replace("public.shifts ", "pg_temp.test_shifts "))};
  assert.equal(await recoveryDigest(altered, controls), controlDigest);
  assert.ok((await db.query("update test_shifts set uid='changed-operator'")).rowCount > 0);
  assert.notEqual(await recoveryDigest(altered, controls), controlDigest);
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
