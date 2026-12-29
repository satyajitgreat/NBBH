import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool, sql } from "../dist/apps/api/core.js";
import { staff } from "../dist/apps/api/identity.js";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");

test("failed invitations cannot replace a newer account or change a recorded withdrawal", async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const db = sql(client);
    const admin = await db.one(
      "select uid,role,loc from users where role='ADMIN' and active order by uid limit 1",
    );
    const uid = "inactive-" + randomUUID().slice(0, 8);
    const invite = async (label, status) =>
      (
        await db.one(
          `insert into staff_invites(id,uid,email,role,loc,issuer,status)
       values(gen_random_uuid(),$1,$2,'WAREHOUSE','A',$3,$4) returning id`,
          uid,
          uid + "-" + label + "@example.invalid",
          admin.uid,
          status,
        )
      ).id;
    const command = (id, action) =>
      staff(
        db,
        "manageStaff",
        admin,
        { action, reason: "Synthetic review only" },
        id,
      );
    const older = await invite("old", "BOUNCED");
    assert.equal((await command(older, "RESEND")).status, "QUEUED");
    await db.all("update staff_invites set status='FAILED' where id=$1", older);
    const current = await invite("new", "QUEUED");
    await assert.rejects(command(older, "RESEND"), { code: "ACCOUNT_EXISTS" });
    await db.all("update staff_invites set status='USED' where id=$1", current);
    await db.all(
      "insert into users(uid,role,loc,device,password) values($1,'WAREHOUSE','A','local','')",
      uid,
    );
    await db.all(
      `insert into staff_identity(uid,email,invitation,salt,factor,last_counter)
      select uid,email,id,'unused','synthetic',0 from staff_invites where id=$1`,
      current,
    );
    await assert.rejects(command(older, "RESEND"), { code: "ACCOUNT_EXISTS" });
    assert.equal(
      (await db.one("select status from staff_invites where id=$1", older))
        .status,
      "FAILED",
    );
    assert.equal((await command(older, "REVOKE")).status, "REVOKED");
    await assert.rejects(command(older, "REVOKE"), {
      code: "INVITATION_REVOKED",
    });
    await assert.rejects(command(older, "RESEND"), {
      code: "INVITATION_REVOKED",
    });
    await assert.rejects(command(current, "RESEND"), { code: "ALREADY_USED" });
    assert.equal((await command(current, "REVOKE")).status, "DISABLED");
    // Model an earlier accepted withdrawal so a timestamp overwrite is visible
    // even though the test uses one transaction for isolation.
    await db.all(
      "update staff_identity set revoked_at=now()-interval '1 day' where uid=$1",
      uid,
    );
    await assert.rejects(command(current, "REVOKE"), {
      code: "ACCOUNT_DISABLED",
    });
    assert.equal(
      (
        await db.one(
          "select revoked_at=now()-interval '1 day' as kept from staff_identity where uid=$1",
          uid,
        )
      ).kept,
      true,
    );
    assert.equal(
      (await db.one("select active from users where uid=$1", uid)).active,
      false,
    );
  } finally {
    await client.query("rollback");
    client.release();
    await pool.end();
  }
});
