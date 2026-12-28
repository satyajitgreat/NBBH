import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool, sql } from "../dist/apps/api/core.js";
import * as service from "../dist/apps/api/offline.js";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");
test.after(() => pool.end());

async function counter(run) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const db = sql(client),
      shift = randomUUID(),
      invite = randomUUID(),
      binding = randomUUID();
    const loc = "OFF-" + shift.slice(0, 8),
      uid = loc + "-TEST",
      device = randomUUID(),
      skuId = loc + "-BK";
    const actor = { uid, device, shift, role: "CASHIER", loc, paired: true };
    await db.all(
      "insert into users(uid,role,loc,device,password) values($1,'CASHIER',$2,$3,'')",
      uid,
      loc,
      device,
    );
    await db.all(
      "insert into staff_invites(id,uid,email,role,loc,issuer,status) values($1,$2,$3,'CASHIER',$4,'fixture','USED')",
      invite,
      uid,
      uid + "@example.invalid",
      loc,
    );
    await db.all(
      "insert into staff_identity(uid,email,invitation,salt,factor,last_counter,binding) values($1,$2,$3,'fixture','fixture',0,$4)",
      uid,
      uid + "@example.invalid",
      invite,
      binding,
    );
    await db.all(
      "insert into shifts(id,uid,loc,opening) values($1,$2,$3,0)",
      shift,
      uid,
      loc,
    );
    await db.all(
      "insert into products(sku,title,price,cost) values($1,'Allocated title',20000,14000)",
      skuId,
    );
    await db.all(
      "insert into stock(loc,sku,units,held) values($1,$2,4,0)",
      loc,
      skuId,
    );
    const reserve = () =>
      service.offline(
        db,
        "allocateOffline",
        actor,
        { shiftId: shift, skuId, quantity: 2 },
        "",
        randomUUID(),
      );
    const read = (overrides = {}) =>
      service.offline(
        db,
        "offlineStatus",
        { ...actor, ...overrides },
        {},
        "",
        randomUUID(),
      );
    const stock = () =>
      db.one(
        "select units,held from stock where loc=$1 and sku=$2",
        loc,
        skuId,
      );
    const enabled = (grant) => service.deviceEligible(db, grant.id, binding);
    await run({ db, shift, actor, uid, reserve, read, enabled, stock });
  } finally {
    await client.query("rollback");
    client.release();
  }
}
test("A changed school cannot view a previous grant or reserve from its drawer", async () => {
  await counter(async ({ db, uid, reserve, read, stock }) => {
    const grant = await reserve();
    assert.equal((await read()).grant.id, grant.id);
    await db.all("update users set loc='TEST-OTHER' where uid=$1", uid);
    await assert.rejects(read({ loc: "TEST-OTHER" }), { status: 403 });
    assert.deepEqual(await stock(), { units: 4, held: 2 });
  });
  await counter(async ({ db, shift, reserve, stock }) => {
    await db.all("update shifts set loc='TEST-OTHER' where id=$1", shift);
    await assert.rejects(reserve(), { status: 403 });
    assert.deepEqual(await stock(), { units: 4, held: 0 });
  });
});
test("A different open shift or device must not appear to have returned the stock", async () => {
  await counter(async ({ db, uid, shift, actor, reserve, read }) => {
    await reserve();
    await db.all("update shifts set closed=now() where id=$1", shift);
    const replacement = randomUUID();
    await db.all(
      "insert into shifts(id,uid,loc,opening) values($1,$2,$3,0)",
      replacement,
      uid,
      actor.loc,
    );
    await assert.rejects(read({ shift: replacement }), { status: 403 });
  });
  await counter(async ({ db, uid, reserve, read }) => {
    await reserve();
    const device = randomUUID();
    await db.all("update users set device=$1 where uid=$2", device, uid);
    await assert.rejects(read({ device }), { status: 403 });
  });
});
test("Device eligibility follows the actual cashier, device and drawer assignment", async () => {
  await counter(async ({ db, shift, uid, reserve, enabled }) => {
    const grant = await reserve();
    assert.equal(await enabled(grant), true);
    assert.equal(
      await service.deviceEligible(db, grant.id, randomUUID()),
      false,
    );
    for (const [sql, id] of [
      ["update users set device='REPLACED' where uid=$1", uid],
      ["update users set role='PACKER' where uid=$1", uid],
      ["update users set loc='OTHER' where uid=$1", uid],
      ["update users set active=false where uid=$1", uid],
      ["update shifts set loc='OTHER' where id=$1", shift],
      ["update shifts set closed=now() where id=$1", shift],
      ["update staff_identity set revoked_at=now() where uid=$1", uid],
    ]) {
      await db.all("savepoint altered_assignment");
      await db.all(sql, id);
      assert.equal(await enabled(grant), false, sql);
      await db.all("rollback to savepoint altered_assignment");
    }
    assert.equal(await enabled(grant), true);
  });
});
test("Expired offline stock is ineligible for new sales but can still be counted and returned", async () => {
  await counter(async ({ db, shift, actor, reserve, read, enabled, stock }) => {
    const grant = await reserve();
    await db.all(
      "update offline_grants set issued=now()-interval '3 hours',expires=now()-interval '1 hour' where id=$1",
      grant.id,
    );
    assert.equal(await enabled(grant), false);
    assert.equal((await read()).grant.remaining, 2);
    const result = await service.offline(
      db,
      "returnOffline",
      actor,
      { shiftId: shift, sequence: 1, remaining: 2, countConfirmed: true },
      grant.id,
      randomUUID(),
    );
    assert.equal(result.status, "CLOSED");
    assert.equal((await read()).grant, null);
    assert.deepEqual(await stock(), { units: 4, held: 0 });
  });
});
