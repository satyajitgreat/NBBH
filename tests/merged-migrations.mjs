import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import pg from "pg";
import { target } from "../database/target.mjs";

assert.equal(process.env.APP_ENV, "test");
const db = new pg.Client(target().config);
await db.connect();
const name = (n) => String(n).padStart(3, "0") + ".sql";
const migrationCount = readdirSync("database").filter(file => /^\d{3}\.sql$/.test(file)).length;
const read = (n) => readFileSync("database/" + name(n), "utf8").replaceAll("\r\n","\n");
const digest = (n) => createHash("sha256").update(read(n)).digest("hex");
try {
  assert.equal(
    (await db.query("select current_database() db")).rows[0].db,
    "nbbh_test",
  );
  assert.equal(
    (await db.query("select to_regclass('public.migrations') t")).rows[0].t,
    null,
    "Requires a fresh disposable test database",
  );
  for (const branch of ["school", "erp", "shop", "merged", "bookshop", "local37"]) {
    const schema = "fixture_" + branch;
    await db.query(
      "create schema " +
        schema +
        "; set search_path to " +
        schema +
        "; create table migrations(name text primary key,hash text)",
    );
    const migrate = () =>
      execFileSync(process.execPath, ["database/run.mjs"], {
        env: { ...process.env, PGOPTIONS: "-c search_path=" + schema },
      });
    for (let n = 1; n <= (({school:42,erp:61,shop:54,merged:65,bookshop:82,local37:105})[branch]); n++) {
      const file = ["school","shop"].includes(branch) && n >= 39 ? n + (n > 42 ? 63 : 23) : branch==="bookshop" && n>65 ? n+40 : n;
      await db.query(read(file));
      await db.query("insert into migrations values($1,$2)", [
        name(n),
        digest(file),
      ]);
    }
    const marker = ["school","shop"].includes(branch) ? "dock_loads" : "route_checks";
    const oid = async () =>
      (await db.query("select to_regclass($1)::oid id", [marker])).rows[0].id;
    const before = await oid();
    assert.ok(before);
    migrate();
    migrate();
    assert.equal(await oid(), before);
    const rows = (
      await db.query("select name,hash from migrations order by name")
    ).rows;
    assert.equal(rows.length, migrationCount);
    for (let i = 1; i <= migrationCount; i++)
      assert.deepEqual(rows[i - 1], { name: name(i), hash: digest(i) });
    console.log(
      "PASS",
      branch,
      "upgrade and repeat migration preserve original table and all", migrationCount, "hashes",
    );
  }
} finally {
  await db.end();
}
