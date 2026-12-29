import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool, sql } from "../dist/apps/api/core.js";
import { staff } from "../dist/apps/api/identity.js";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");

test("staff access includes older assignments and never searches by email", async () => {
  const client = await pool.connect();
  try {
    await client.query("begin isolation level repeatable read");
    const db = sql(client);
    const admin = await db.one(
      "select uid,role,loc from users where role='ADMIN' and active order by uid limit 1",
    );
    const site = "S-" + randomUUID().slice(0, 8).toUpperCase();
    // No invitation is queued or sent. Test access projections with a temporary
    // set of used and withdrawn records, including identical creation times.
    await client.query(
      `insert into staff_invites(id,uid,email,role,loc,issuer,status)
    select gen_random_uuid(),$1::text||'-'||lpad(n::text,3,'0'),
    'private-'||n||'-'||$1||'@example.invalid','WAREHOUSE',$1,$2,
    case when n=206 then 'REVOKED' when n=207 then 'BOUNCED' else 'USED' end
    from generate_series(1,207) n`,
      [site, admin.uid],
    );
    const load = (query) =>
      staff(db, "staffAccess", admin, {}, undefined, query);
    const filter = { scope: "active", q: site.toLowerCase() };
    const first = await load(filter),
      last = await load({ ...filter, page: "2" });
    const assignments = [...first.items, ...last.items];
    assert.equal(
      new Set(assignments.map((x) => x.id)).size,
      205,
      "All active assignments must remain reachable",
    );
    assert.deepEqual(
      [
        first.page,
        first.hasMore,
        first.items.length,
        last.page,
        last.hasMore,
        last.items.length,
      ],
      [1, true, 200, 2, false, 5],
    );
    const older = last.items.at(-1);
    assert.deepEqual((await load({ q: older.userId })).items, [older]);
    assert.ok(
      assignments.every(
        (x) => x.status === "USED" && !("email" in x) && !("token_hash" in x),
      ),
    );
    assert.equal((await load({ q: "@example.invalid" })).items.length, 0);
    assert.deepEqual(
      (await load({ q: site, scope: "pending" })).items.map((x) => x.status),
      ["BOUNCED"],
    );
    assert.deepEqual(
      (await load({ q: site, scope: "closed" })).items.map((x) => x.status),
      ["REVOKED"],
    );
    const { id: disabledId } = await db.one(
      `insert into staff_invites(id,uid,email,role,loc,issuer,status)
       values(gen_random_uuid(),$1,$1||'@example.invalid','CASHIER',$2,$3,'USED') returning id`,
      site + "-disabled",
      site,
      admin.uid,
    );
    await db.all(
      `insert into users(uid,role,loc,device,password,active)
       select uid,role,loc,'test','',false from staff_invites where id=$1`,
      disabledId,
    );
    await db.all(
      `insert into staff_identity(uid,email,invitation,salt,factor,last_counter,revoked_at)
       select uid,email,id,'private-salt','private-factor',0,now() from staff_invites where id=$1`,
      disabledId,
    );
    const closed = (await load({ q: disabledId, scope: "closed" })).items;
    assert.deepEqual(closed, [
      {
        id: disabledId,
        userId: site + "-disabled",
        locationId: site,
        role: "CASHIER",
        status: "DISABLED",
        paired: false,
      },
    ]);
    assert.equal(
      (await load({ q: disabledId, scope: "active" })).items.length,
      0,
    );
    assert.equal((await load({ q: site + "%" })).items.length, 0);
    assert.equal((await load({ q: site + "_" })).items.length, 0);
    await assert.rejects(
      staff(
        db,
        "staffAccess",
        { ...admin, role: "MANAGER" },
        {},
        undefined,
        {},
      ),
      { status: 403, code: "FORBIDDEN" },
    );
    for (const invalid of [
      { page: "0" },
      { scope: "bad" },
      { q: "a".repeat(101) },
      { password: "x" },
    ])
      await assert.rejects(load(invalid), { name: "ZodError" });
  } finally {
    await client.query("rollback");
    client.release();
    await pool.end();
  }
});
