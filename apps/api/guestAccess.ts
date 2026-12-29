import {
  guestAccessQuery,
  guestAccessPageSize,
} from "../../packages/contracts/guestAccessQuery.js";
import { check, secret, digest, uuid, type DB } from "./core.js";
// Both a new session and a signed-in family can redeem the same code.
// Lock first so time spent waiting for another transaction counts toward expiry.
export async function redeemGuestOrder(db: DB, uid: string, id: string, code: string) {
  const previous = await db.one(
    "select assisted_request from orders where id=$1 and secret=$2 for update",
    id, digest(code),
  );
  check(previous, "INVALID_RECOVERY", 403);
  const rotated = secret();
  const order = await db.one(
    `update orders set owner=$1,secret=$2,proof=null,version=version+1,
       assisted_request=null,assisted_until=null
     where id=$3 and not (detail ? 'accessHold')
       and ((assisted_request is null and assisted_until is null)
         or (assisted_request is not null and assisted_until>clock_timestamp()))
     returning *`,
    uid, digest(rotated), id,
  );
  check(order, "INVALID_RECOVERY", 403);
  if (previous.assisted_request)
    await db.all("insert into guest_access_redemptions(request) values($1)", previous.assisted_request);
  await db.all("insert into outbox(loc,op,resource,actor) values($1,'recover',$2,$3)", order.event,order.id,uid);
  return { order, rotated };
}

// A copied order summary cannot substitute for the recorded payment.
async function matchReceipt(db: DB, order: any) {
  check(await db.one(
    `select from receipts where id=$1 and intent=$2 and loc=$3
       and uid=$4 and shift=$5 and amount=$6`,
    order.detail.receiptId, order.id, order.event, order.cashier, order.shift,
    order.detail.totalPaise,
  ), "CHECK_PAID_ORDER");
}

export async function guestAccess(
  db: DB,
  op: string,
  uid: string,
  id: string,
  b: any,
) {
  const { all, one } = db;
  if (op === "guestAccessDesk") {
    const { q, scope, page } = guestAccessQuery.parse(b);
    // Resolve the page before loading private evidence and review notes.
    const rows = await all(
      `with selected as (
      select r.id,d.request is null pending,r.created
      from guest_access_requests r
      join orders o on o.id=r.order_id
      left join guest_access_decisions d on d.request=r.id
      where ($1='all' or (d.request is null and ($1='open' or r.maker<>$2)))
        and ($3='' or strpos(lower(o.event),lower($3))>0 or strpos(r.order_id::text,lower($3))>0 or strpos(r.id::text,lower($3))>0)
      order by pending desc,case when d.request is null then r.created end,r.created desc,r.id
      limit $4 offset $5
    )
    select r.id,r.order_id,o.event,r.maker,r.evidence,r.reason,r.created,
           d.reviewer,d.approved,d.reason decision,d.valid_until,
           case when d.request is null then 'ON_HOLD' when not d.approved then 'DECLINED'
             when x.request is not null then 'RECOVERED'
             when o.assisted_request=r.id and o.owner is null and o.assisted_until>statement_timestamp()
               and d.valid_until>statement_timestamp() then 'ISSUED' else 'EXPIRED' end status
      from selected s join guest_access_requests r using(id)
      join orders o on o.id=r.order_id
      left join guest_access_decisions d on d.request=r.id
      left join guest_access_redemptions x on x.request=r.id
      order by s.pending desc,case when s.pending then s.created end,s.created desc,s.id`,
      scope,
      uid,
      q,
      guestAccessPageSize + 1,
      (Number(page) - 1) * guestAccessPageSize,
    );
    return {
      items: rows.slice(0, guestAccessPageSize),
      hasMore: rows.length > guestAccessPageSize,
    };
  }
  if (op === "holdGuestAccess") {
    const o = await one(
      "select * from orders where id=$1 for update",
      b.orderId,
    );
    check(
      o &&
        o.event === b.eventId &&
        o.detail.receiptId === b.receiptId.toLowerCase() &&
        o.detail.totalPaise === b.amountPaise &&
        ["FUNDED", "PART_RELEASED"].includes(o.state) &&
        !o.detail.dispute &&
        (!o.detail.exception || o.detail.exception.state === "AUTHORIZED") &&
        !o.detail.accessHold,
      "CHECK_PAID_ORDER",
    );
    await matchReceipt(db, o);
    const request = uuid();
    await all(
      "insert into guest_access_requests(id,order_id,original_version,maker,evidence,reason) values($1,$2,$3,$4,$5,$6)",
      request,
      o.id,
      o.version,
      uid,
      b.evidence,
      b.reason,
    );
    await all(
      "update orders set detail=detail||jsonb_build_object('accessHold',true),proof=null,version=version+1 where id=$1",
      o.id,
    );
    return { id: request, version: 1 };
  }
  const request = await one(
    "select * from guest_access_requests where id=$1 for update",
    id,
  );
  check(request && request.maker !== uid, "INDEPENDENT_REVIEW", 403);
  const o = await one(
    "select * from orders where id=$1 for update",
    request.order_id,
  );
  check(
    o.detail.accessHold && o.version === request.original_version + 1,
    "STALE_VERSION",
    412,
  );
  check(
    !b.approve || b.evidence.toUpperCase() !== request.evidence.toUpperCase(),
    "SECOND_EVIDENCE_REQUIRED",
  );
  if (b.approve) await matchReceipt(db, o);
  const decision = await one(
    `insert into guest_access_decisions(request,reviewer,approved,evidence,reason,valid_until)
   values($1,$2,$3,$4,$5,case when $3 then clock_timestamp()+interval '15 minutes' end) returning valid_until`,
    id,
    uid,
    b.approve,
    b.evidence,
    b.reason,
  );
  const code = b.approve ? secret() : undefined;
  await all(
    `update orders set detail=detail-'accessHold',proof=null,version=version+1,
   owner=case when $2 then null else owner end,secret=case when $2 then $3 else secret end,
   assisted_request=case when $2 then $4 else assisted_request end,
   assisted_until=case when $2 then (select valid_until from guest_access_decisions where request=$4)
     else assisted_until end where id=$1`,
    o.id,
    b.approve,
    code ? digest(code) : null,
    id,
  );
  return { id, version: 2, secret: code, validUntil: decision.valid_until };
}
