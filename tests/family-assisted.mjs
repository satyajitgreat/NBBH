import { test } from "node:test";
import { recoveryDigest } from "../scripts/recovery-controls.mjs";
import * as control from "../scripts/family-control.mjs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { pool, sql, digest } from "../dist/apps/api/core.js";
import { orders } from "../dist/apps/api/orders.js";
import { guestAccess } from "../dist/apps/api/guestAccess.js";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");
test.after(() => pool.end());

test("administrators can find the oldest pending family beyond the original 200-case boundary", () =>
  scenario(async ({ db, id, maker, reviewer, owner, hold, review }) => {
    const first = await hold();
    const event = (await db.one("select event from orders where id=$1", id))
      .event;
    await db.all(
      `with numbered as materialized (
    select gen_random_uuid() id,n from generate_series(1,206) n
  ), seeded as (
    insert into orders(id,owner,secret,event,state,version,detail)
    select id,$1,id::text,$2,'FUNDED',5,'{"accessHold":true}'::jsonb from numbered returning id
  )
  insert into guest_access_requests(id,order_id,original_version,maker,evidence,reason,created)
  select gen_random_uuid(),s.id,4,case when n%2=0 then $3 else $4 end,'PRIVATE_NOTE','QA review',clock_timestamp()+n*interval '1 second'
    from seeded s join numbered using(id)`,
      owner.uid,
      event,
      maker,
      reviewer,
    );
    const list = (query = {}, uid = reviewer) =>
      guestAccess(db, "guestAccessDesk", uid, "", query);
    const open = { scope: "open", q: event.toLowerCase() };
    const start = await list(open);
    assert.equal(start.items[0].id, first.id);
    assert.equal(start.items.length, 30);
    assert.equal(start.hasMore, true);
    const seen = new Set();
    for (let i = 1; i <= 7; i++) {
      const page = await list({ ...open, page: String(i) });
      assert.equal(page.hasMore, i !== 7);
      assert.equal(page.items.length, i === 7 ? 27 : 30);
      for (const row of page.items) {
        assert.equal(row.event, event);
        assert.equal(row.status, "ON_HOLD");
        assert.ok(!seen.has(row.id));
        seen.add(row.id);
        for (const key of ["secret", "proof", "detail", "owner"])
          assert.ok(!(key in row));
      }
    }
    assert.equal(seen.size, 207);
    for (const actor of [maker, reviewer]) {
      const ready = await list({ scope: "ready", q: event }, actor);
      assert.equal(ready.items.length, 30);
      assert.ok(
        ready.items.every((row) => row.maker !== actor && !row.reviewer),
      );
    }
    for (const q of [first.id, id])
      assert.deepEqual(
        (await list({ q })).items.map((row) => row.id),
        [first.id],
      );
    for (const q of ["%", "PRIVATE_NOTE", event + "_"])
      assert.equal((await list({ q })).items.length, 0);
    await review(first, false);
    assert.equal((await list({ scope: "open", q: id })).items.length, 0);
    assert.equal((await list({ q: id })).items[0].status, "DECLINED");
    for (const query of [
      { page: "0" },
      { page: "999999999" },
      { q: "a".repeat(101) },
      { scope: "staff" },
      { maker: "anyone" },
    ])
      await assert.rejects(list(query), { name: "ZodError" });
  }));
async function scenario(run) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const db = sql(client),
      id = randomUUID(),
      eventId = "SITE-" + randomUUID(),
      receiptId = randomUUID();
    const visitor = () => ({ uid: randomUUID(), role: "GUEST", loc: "guest" });
    const owner = visitor(),
      family = visitor(),
      fresh = visitor();
    const maker = randomUUID(),
      reviewer = randomUUID(),
      original = randomUUID();
    for (const u of [
      owner,
      family,
      fresh,
      { uid: maker, role: "ADMIN" },
      { uid: reviewer, role: "ADMIN" },
    ])
      await db.all(
        "insert into users(uid,role,loc,device,password) values($1,$2,'guest','QA','')",
        u.uid,
        u.role,
      );
    await db.all(
      "insert into events(id,name,commission_bps,expense) values($1,'QA recovery',0,0)",
      eventId,
    );
    await db.all(
      `insert into orders(id,owner,secret,event,state,version,detail,proof)
     values ($1,$2,$3,$4,'FUNDED',4,$5,'obsolete')`,
      id,
      owner.uid,
      digest(original),
      eventId,
      { receiptId, totalPaise: 15000, cashDue: false, packed: true },
    );
    // Match the receipt, cashier and shift used for recovery on paid orders.
    const cashier = randomUUID(), shift = randomUUID();
    await db.all("insert into users(uid,role,loc,device,password) values($1,'CASHIER',$2,'QA','')", cashier, eventId);
    await db.all("insert into shifts(id,uid,loc,opening) values($1,$2,$3,0)", shift, cashier, eventId);
    await db.all("update orders set cashier=$2,shift=$3 where id=$1", id, cashier, shift);
    await db.all("insert into receipts(id,intent,loc,uid,shift,amount,tender) values($1,$2,$3,$4,$5,15000,15000)",
      receiptId,id,eventId,cashier,shift);
    const hold = () =>
      guestAccess(db, "holdGuestAccess", maker, "", {
        orderId: id,
        eventId,
        receiptId,
        amountPaise: 15000,
        evidence: "cash record",
        reason: "Receipt review",
      });
    const review = (row, approve = true) =>
      guestAccess(db, "reviewGuestAccess", reviewer, row.id, {
        approve,
        evidence: "independent record",
        reason: "Reviewed",
      });
    const status = async (row) =>
      (await guestAccess(db, "guestAccessDesk", maker, "", {})).items.find(
        (x) => x.id === row.id,
      )?.status;
    const state = () =>
      db.one(
        "select owner,version,proof,assisted_request,assisted_until,detail ? 'accessHold' as held from orders where id=$1",
        id,
      );
    const join = (secret, actor = family, op = "restoreToFamily") =>
      orders(db, op, actor, { id, secret }, "", 0);
    await run({
      client,
      maker,
      reviewer,
      db,
      id,
      owner,
      family,
      fresh,
      original,
      hold,
      review,
      status,
      state,
      join,
    });
  } finally {
    await client.query("rollback");
    client.release();
  }
}
test("recovery comparison includes independent review evidence even when the order is unchanged", () =>
  scenario(async ({ client, db, id, maker, reviewer }) => {
    const request = randomUUID();
    const compare = () => recoveryDigest(client, {});
    const initial = await compare();
    await db.all(
      "insert into guest_access_requests(id,order_id,original_version,maker,evidence,reason) values($1,$2,1,$3,'QA primary','QA hold')",
      request,
      id,
      maker,
    );
    const held = await compare();
    await db.all(
      "insert into guest_access_decisions(request,reviewer,approved,evidence,reason,valid_until) values($1,$2,true,'QA secondary','QA release',clock_timestamp()+interval '15 minutes')",
      request,
      reviewer,
    );
    const issued = await compare();
    await db.all(
      "insert into guest_access_redemptions(request) values($1)",
      request,
    );
    const redeemed = await compare();
    assert.equal(new Set([initial, held, issued, redeemed]).size, 4);
    assert.ok((await compare()) === redeemed);
  }));
test("family access report separates outstanding reviews from broken approvals and detects old transfers", () =>
  scenario(async ({ db, id, hold, review, join, owner }) => {
    const counts = async () => {
      const row = await db.one(
        `with orders as (select * from public.orders where id=$1),
         guest_access_requests as (select * from public.guest_access_requests where order_id=$1)
         select (${control.familyAccessDriftSQL}) drift, (${control.openGuestAccessSQL}) pending`,
        id,
      );
      return [Number(row.drift), Number(row.pending)];
    };
    const valid = async () => assert.deepEqual(await counts(), [0, 0]);
    const cases = async () =>
      (await db.all(`select * from (${control.familyReviewSQL}) review where id=$1`, id)).map((row) => row.issue);
    const conflict = async (sql, pending = 0) => {
      await db.all("savepoint bad_history");
      await db.all("update orders set " + sql + " where id=$1", id);
      assert.deepEqual(await counts(), [1, pending]);
      if (sql === "version=version+1") assert.deepEqual(await cases(), ["HOLD_REVISION_OR_REQUEST"]);
      await db.all("rollback to bad_history");
    };
    await valid();
    const first = await hold();
    assert.deepEqual(await counts(), [0, 1]);
    await conflict("version=version+1", 1);
    await conflict("detail=detail-'accessHold'", 1);
    await review(first, false);
    await valid();
    await conflict("detail=detail||jsonb_build_object('accessHold',true)");
    const issued = await review(await hold());
    await valid();
    await conflict("assisted_until=null");
    await conflict("assisted_until=assisted_until+interval '1 hour'");
    await db.all("savepoint transfer");
    await db.all("update orders set owner=$2 where id=$1", id, owner.uid);
    assert.deepEqual(await cases(), ["OWNER_AND_ASSISTED_ACCESS"]);
    assert.deepEqual(await counts(), [1, 0]);
    await db.all(
      "update orders set assisted_request=null,assisted_until=null where id=$1",
      id,
    );
    assert.deepEqual(await counts(), [1, 0]);
    await db.all("rollback to transfer");
    await db.all(
      "update orders set assisted_until=clock_timestamp()-interval '1 second' where id=$1",
      id,
    );
    await valid();
    await assert.rejects(join(issued.secret), { code: "INVALID_RECOVERY" });
    const next = await review(await hold());
    await valid();
    await join(next.secret);
    await valid();
  }));
test("recovery report detects self-approval, identical evidence and out-of-window redemption", () =>
  scenario(async ({ db, id, reviewer, maker }) => {
    for (const [actor, evidence, minutes] of [
      [maker, "other", 0],
      [reviewer, "primary", 0],
      [reviewer, "other", 16],
      [reviewer, "other", -1],
      [reviewer, "other", 0],
    ]) {
      await db.all("savepoint evidence_check");
      const request = randomUUID();
      await db.all(
        "insert into guest_access_requests(id,order_id,original_version,maker,evidence,reason) values($1,$2,1,$3,'PRIMARY','QA hold')",
        request,
        id,
        maker,
      );
      await db.all(
        "insert into guest_access_decisions(request,reviewer,approved,evidence,reason,valid_until) values($1,$2,true,$3,'QA release',clock_timestamp()+interval '15 minutes')",
        request,
        actor,
        evidence,
      );
      await db.all(
        "insert into guest_access_redemptions(request,redeemed) select request,reviewed+$2 * interval '1 minute' from guest_access_decisions where request=$1",
        request,
        minutes,
      );
      const row = await db.one(
        `with orders as (select * from public.orders where id=$1),
       guest_access_requests as (select * from public.guest_access_requests where order_id=$1)
       ` + control.familyAccessDriftSQL,
        id,
      );
      assert.equal(
        Number(row.count),
        actor === reviewer && evidence === "other" && minutes === 0 ? 0 : 1,
      );
      await db.all("rollback to evidence_check");
    }
  }));
test("family transfer waits for independent access review and a decline preserves recovery", () =>
  scenario(async ({ original, hold, review, state, join, family }) => {
    const row = await hold(),
      before = await state();
    assert.equal(before.held, true);
    await assert.rejects(join(original), { code: "INVALID_RECOVERY" });
    assert.deepEqual(await state(), before);
    await review(row, false);
    const result = await join(original);
    assert.equal((await state()).owner, family.uid);
    assert.ok(result.secret && result.secret !== original);
    await assert.rejects(join(original), { code: "INVALID_RECOVERY" });
  }));
test("a pending review freezes the replacement, payment documents and order revision", () =>
  scenario(async ({ db, id, owner, hold, review, state }) => {
    const row = await hold(),
      before = await state();
    for (const op of ["replaceRestoreSecret", "guestBill"])
      await assert.rejects(orders(db, op, owner, {}, id, before.version), {
        code: "GUEST_ACCESS_HOLD",
      });
    await assert.rejects(orders(db, "guestReceipt", owner, {}, id, 0), {
      code: "CHECK_RECEIPT",
    });
    assert.deepEqual(await state(), before);
    await review(row, false);
    const result = await orders(
      db,
      "replaceRestoreSecret",
      owner,
      {},
      id,
      (await state()).version,
    );
    assert.ok(result.secret);
  }));
test("expired assisted approval leaves custody unchanged and can be independently reissued", () =>
  scenario(async ({ db, id, hold, review, state, status, join }) => {
    const row = await hold(),
      issued = await review(row);
    await db.all(
      "update orders set assisted_until=clock_timestamp()-interval '1 second' where id=$1",
      id,
    );
    const before = await state();
    await assert.rejects(join(issued.secret), { code: "INVALID_RECOVERY" });
    assert.deepEqual(await state(), before);
    assert.equal(await status(row), "EXPIRED");
    const reissue = await review(await hold());
    assert.ok((await join(reissue.secret)).secret);
  }));
for (const op of ["restoreToFamily", "recover"])
  test(
    op +
      " records one redemption and retires assisted access before another recovery",
    () =>
      scenario(
        async ({ db, hold, review, state, status, join, family, fresh }) => {
          const row = await hold(),
            issued = await review(row);
          const validity = await db.one(
            `select o.assisted_until=d.valid_until as exact,
    extract(microseconds from d.valid_until-o.assisted_until)::integer as difference
    from guest_access_decisions d join orders o on o.assisted_request=d.request where d.request=$1`,
            row.id,
          );
          assert.ok(
            validity.exact,
            "Approval clock drift in microseconds: " + validity.difference,
          );
          assert.equal(await status(row), "ISSUED");
          const before = await state();
          const result = await join(issued.secret, family, op);
          assert.ok(result.secret && result.secret !== issued.secret);
          const after = await state();
          assert.equal(after.owner, family.uid);
          assert.equal(after.version, before.version + 1);
          assert.equal(after.proof, null);
          assert.equal(after.assisted_until, null);
          assert.equal(after.assisted_request, null);
          assert.equal(await status(row), "RECOVERED");
          await assert.rejects(join(issued.secret, fresh, op), {
            code: "INVALID_RECOVERY",
          });
          await join(result.secret, fresh, op);
          assert.equal((await state()).owner, fresh.uid);
          assert.equal(
            (
              await db.one(
                "select count(*)::int n from guest_access_redemptions where request=$1",
                row.id,
              )
            ).n,
            1,
          );
        },
      ),
  );
