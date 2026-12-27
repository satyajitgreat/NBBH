import { check, secret, digest, uuid, type DB } from "./core.js";
export async function guestAccess(
  db: DB,
  op: string,
  uid: string,
  id: string,
  b: any,
) {
  const { all, one } = db;
  if (op === "guestAccessDesk")
    return {
      items:
        await all(`select r.id,r.order_id,o.event,r.maker,r.evidence,r.reason,r.created,d.reviewer,d.approved,d.reason decision,d.valid_until,
   case when d.request is null then 'ON_HOLD' when not d.approved then 'DECLINED'
    when exists(select from guest_access_redemptions x where x.request=r.id) then 'RECOVERED' when o.assisted_request=r.id and o.assisted_until=d.valid_until and d.valid_until>now() then 'ISSUED' else 'EXPIRED' end status
   from guest_access_requests r join orders o on o.id=r.order_id left join guest_access_decisions d on d.request=r.id
   order by (d.request is null) desc,r.created desc limit 200`),
    };
  if (op === "holdGuestAccess") {
    const o = await one(
      "select * from orders where id=$1 for update",
      b.orderId,
    );
    check(
      o &&
        o.event === b.eventId &&
        o.detail.receiptId === b.receiptId &&
        o.detail.totalPaise === b.amountPaise &&
        ["FUNDED", "PART_RELEASED"].includes(o.state) &&
        !o.detail.dispute &&
        (!o.detail.exception || o.detail.exception.state === "AUTHORIZED") &&
        !o.detail.accessHold,
      "CHECK_PAID_ORDER",
    );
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
   assisted_request=case when $2 then $5 else assisted_request end,assisted_until=case when $2 then $4 else assisted_until end where id=$1`,
    o.id,
    b.approve,
    code ? digest(code) : null,
    decision.valid_until,
    id,
  );
  return { id, version: 2, secret: code, validUntil: decision.valid_until };
}
