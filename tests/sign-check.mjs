import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { pool, sql } from "../dist/apps/api/core.js";
import { payee } from "../dist/apps/api/payee.js";
import { signResult } from "../dist/packages/payee-check.js";
import { responses } from "../dist/packages/contracts/responses.js";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");
test.after(() => pool.end());
test("a mismatched physical sign blocks the location and requires fresh till checks after investigation", async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const db = sql(client),
      loc = "SIGN-" + randomUUID().slice(0, 8);
    const [maker, reviewer] = await db.all(
      "select uid,loc,role from users where role='ADMIN' and active order by uid limit 2",
    );
    async function till(device) {
      const uid = loc + "-" + device,
        shift = randomUUID();
      await db.all(
        "insert into users(uid,role,loc,device,password) values($1,'CASHIER',$2,$3,'')",
        uid,
        loc,
        device,
      );
      await db.all(
        "insert into shifts(id,uid,loc,opening) values($1,$2,$3,0)",
        shift,
        uid,
        loc,
      );
      return { uid, loc, role: "CASHIER", shift, device };
    }
    const a = await till("first"),
      b = await till("second");
    const status = async (actor) =>
      signResult(
        responses.payeeStatus.parse(
          await payee(db, "payeeStatus", actor, "", {}),
        ),
      );
    const propose = (reference, previous = null) =>
      payee(db, "proposePayee", maker, "", {
        locationId: loc,
        previous,
        label: "School books",
        address: "school@test",
        reference: loc + reference,
        reason: "Synthetic bank check",
      });
    const approve = (id, actor = reviewer) =>
      payee(db, "decidePayee", actor, id, {
        approve: true,
        reason: "Checked documents",
      });
    const check = async (actor, proposal, address) =>
      signResult(
        responses.verifyPayee.parse(
          await payee(db, "verifyPayee", actor, "", { proposal, address }),
        ),
        proposal,
      );
    assert.equal((await status(a)).status, "UNCONFIGURED");
    const first = await propose("-one");
    await assert.rejects(approve(first.id, maker), {
      code: "INDEPENDENT_REVIEW",
    });
    await approve(first.id);
    assert.equal((await check(a, first.id, "School@TEST")).status, "VERIFIED");
    assert.equal((await status(b)).status, "CHECK_REQUIRED");
    assert.equal((await check(b, first.id, "mismatch@test")).status, "BLOCKED");
    assert.equal((await status(a)).status, "BLOCKED");
    await assert.rejects(check(a, first.id, "school@test"), {
      code: "PAYEE_BLOCKED",
    });
    const desk = await payee(db, "payeeDesk", maker, "", {});
    const incident = desk.incidents.find((x) => x.loc === loc);
    assert.ok(incident);
    assert.ok(!JSON.stringify(incident).includes("mismatch@test"));
    await payee(db, "clearPayeeHold", reviewer, incident.id, {
      reference: loc + "-verified",
      reason: "Synthetic correction",
    });
    for (const actor of [a, b])
      assert.equal((await status(actor)).status, "CHECK_REQUIRED");
    const next = await propose("-two", first.id);
    await approve(next.id);
    await assert.rejects(check(a, first.id, "school@test"), {
      code: "PAYEE_CHANGED",
    });
    assert.equal((await check(b, next.id, "school@test")).status, "VERIFIED");
    assert.equal(
      (await db.one("select count(*)::int n from journal where loc=$1", loc)).n,
      0,
    );
  } finally {
    await client.query("rollback");
    client.release();
  }
});
