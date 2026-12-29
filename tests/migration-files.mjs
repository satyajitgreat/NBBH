import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { migrationPlan, upgradePlan, verifyMigrationBundle } from "../database/migrations.mjs";

const hash = (s) => createHash("sha256").update(s).digest("hex");
const lf = (s) => s.replaceAll("\r\n", "\n");
const crlf = (s) => lf(s).replaceAll("\n", "\r\n");
const single = ["001.sql"];
const query = "create table run(id int);\n";
const ledger = [{ name: single[0], hash: hash(query) }];

test("Linux, Windows and original mixed migrations yield identical SQL without rewriting history", () => {
  const candidates = migrationPlan([]);
  assert(candidates.length >= 50);
  const names = candidates.map((x) => x.name);
  const raw = (name) => readFileSync("database/" + name, "utf8");
  for (const style of [(s) => s, lf, crlf]) {
    const read = (name) => style(raw(name));
    assert.deepEqual(migrationPlan([], names, read), candidates);
    const prior = names
      .slice(0, 50)
      .map((name) => ({ name, hash: hash(read(name)) }));
    const snapshot = structuredClone(prior);
    for (const platform of [lf, crlf])
      assert.deepEqual(
        migrationPlan(prior, names, (name) => platform(raw(name))),
        candidates.slice(50),
      );
    assert.deepEqual(prior, snapshot);
  }
  const old = candidates.slice(0, 50).map(({ name, hash }) => ({ name, hash }));
  old[28].hash =
    "cc591b7cf7650234fca215574428611cae6e1b8636b4c1ecb923aacfefa4f86d";
  assert.throws(
    () =>
      migrationPlan(
        old,
        names,
        (name) => raw(name) + (name === "029.sql" ? "-- changed" : ""),
      ),
    /changed/,
  );
});

test("Unrecognised contents, missing files, gaps and unexpected ledger rows block migration", () => {
  const prior = (...names) =>
    names.map((name) => ({ name, hash: hash(query) }));
  for (const text of [
    query + " ",
    query.trim(),
    "",
    "\r",
    query.replace("int", "text"),
  ])
    assert.throws(() => migrationPlan(ledger, single, () => text));
  assert.throws(() =>
    migrationPlan([{ name: single[0], hash: null }], single, () => query),
  );
  assert.throws(() => migrationPlan(ledger, [], () => query));
  assert.throws(() => migrationPlan([], ["001.sql", "003.sql"], () => query));
  assert.throws(() =>
    migrationPlan(prior("002.sql"), ["001.sql", "002.sql"], () => query),
  );
  assert.throws(() =>
    migrationPlan(prior("001.sql", "002.sql"), single, () => query),
  );
  assert.deepEqual(
    migrationPlan(ledger, ["002.sql", "001.sql"], () => crlf(query)),
    [{ name: "002.sql", sql: query, hash: hash(query) }],
  );
});

test("migration source decoding rejects invalid bytes, embedded NULs and case variants before execution",()=>{
  assert.throws(()=>migrationPlan([],single,()=>Buffer.from([0xc3,0x28])));
  assert.throws(()=>migrationPlan([],single,()=>query+"\0select 1"));
  assert.throws(()=>migrationPlan([],["001.sql","002.SQL"],()=>query),/order/);
  assert.deepEqual(migrationPlan(ledger,single,()=>Buffer.from(crlf(query))),[]);
});

test("Only pre-051 receipts may use a legacy Windows checksum", () => {
  const names = Array.from(
    { length: 51 },
    (_, i) => String(i + 1).padStart(3, "0") + ".sql",
  );
  const prior = names.map((name) => ({ name, hash: hash(crlf(query)) }));
  assert.throws(() => migrationPlan(prior, names, () => query), /051\.sql/);
  prior[50].hash = hash(query);
  assert.deepEqual(
    migrationPlan(prior, names, () => crlf(query)),
    [],
  );
});

test("release validation covers missing, extra and changed unapplied migrations",()=>{
  const files=migrationPlan([]);
  verifyMigrationBundle(files);
  assert.throws(()=>verifyMigrationBundle(files.slice(0,-1)),/bundle differs/);
  assert.throws(()=>verifyMigrationBundle([...files,files.at(-1)]),/bundle differs/);
  const changed=files.map(({name,sql},i)=>({name,hash:hash(i===files.length-1?sql+"-- edited":sql)}));
  assert.throws(()=>verifyMigrationBundle(changed),/bundle differs/);
});

test("bookshop ledger remaps only a verified prefix and preserves its Windows receipts",()=>{
  const files=migrationPlan([]);
  const prior=files.slice(0,65).map(({name,hash})=>({name,hash}));
  for(let n=0;n<17;n++){
    const source=files[105+n];
    prior.push({name:files[65+n].name,hash:n<8?hash(crlf(source.sql)):source.hash});
  }
  const {moves,pending}=upgradePlan(prior);
  assert.equal(moves.length,17);
  assert.deepEqual(moves.map(m=>m.to),files.slice(105,122).map(x=>x.name));
  assert.deepEqual(pending,[...files.slice(65,105),...files.slice(122)]);
  const upgraded=[...prior.slice(0,65),...pending,...moves.map(m=>({name:m.to,hash:m.hash}))].sort((a,b)=>a.name.localeCompare(b.name));
  assert.deepEqual(migrationPlan(upgraded),[]);
  assert.throws(()=>upgradePlan(prior.filter((_,i)=>i!==70)));
  prior[72].hash=hash("unrecognized");
  assert.throws(()=>upgradePlan(prior));
});
