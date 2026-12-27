import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import pg from "pg";
import { target } from "../database/target.mjs";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const db = new pg.Client(target().config);
function check(strict, status) {
  const r = spawnSync(
    process.execPath,
    ["scripts/reconcile.mjs", ...(strict ? ["--cutover"] : [])],
    { encoding: "utf8" },
  );
  assert.equal(r.status, status, r.stderr || r.stdout);
  return JSON.parse(r.stdout);
}
await db.connect();
try {
  const clean = check(true, 0);
  assert.equal(clean.noShipments, true);
  assert.equal(clean.cleared, true);
  assert.equal(check(true, 0).controlDigest, clean.controlDigest);
  await db.query(
    "insert into shifts(id,uid,loc,opening) values(gen_random_uuid(),'cashier','shop',0)",
  );
  assert.equal(check(false, 0).ok, true);
  const open = check(true, 1);
  assert.equal(open.cleared, false);
  assert.deepEqual(open.blocked, ["open_shifts"]);
  await db.query(
    "update shifts set counted=0,closed=now() where uid=\'cashier\'",
  );
  assert.deepEqual(check(true, 1).blocked, ["unsigned_shifts"]);
  assert.notEqual(open.controlDigest, clean.controlDigest);
  console.log("PASS strict cutoff and unsigned shift in isolated PostgreSQL");
} finally {
  await db.end();
}
