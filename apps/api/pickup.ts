import { countableCash } from "../../packages/cash.js";
import { reserveCardReference } from "./cardEvidence.js";
import {costVariance} from "./costing.js";
import {commission} from "./accounting.js";
import { type DB, check, digest, secret, uuid } from "./core.js";
import { lineSlice } from "../../packages/discount.js";
type Hold = {
  backorder: boolean;
  loc: string;
  sku: string;
  units: number;
  unitCost: number;
};
export const pickupOps = new Set([
  "pickupWatch",
  "reviewPickup",
  "myPickups",
  "requestCancellation",
  "decideCancellation",
  "cancelPickup",
  "replacePickup",
  "inspectPickup",
  "issuePickup",
]);
const newProof = () => secret().slice(0, 16);
export async function reserve(
  db: DB,
  invoice: string,
  cost: number,
  holds: Hold[],
) {
  const proof = newProof();
  await db.all(
    "insert into pos_pickups(invoice,cost,proof_hash) values($1,$2,$3)",
    invoice,
    cost,
    digest(proof),
  );
  for (const sku of [
    ...new Set(holds.filter((x) => x.backorder).map((x) => x.sku)),
  ].sort()) {
    const loc = holds.find((x) => x.sku === sku && x.backorder)!.loc;
    await db.all(
      "with fresh as (insert into stock(loc,sku) values($1,$2) on conflict do nothing returning loc,sku) insert into moves(loc,sku,units,held,source) select loc,sku,0,0,'backorder-opening' from fresh",
      loc,
      sku,
    );
    await db.all(
      "select 1 from stock where loc=$1 and sku=$2 for update",
      loc,
      sku,
    );
    await db.all(
      "insert into policy(loc,sku,target) values($1,$2,null) on conflict do nothing",
      loc,
      sku,
    );
  }
  await db.all(
    `insert into pos_reservations select $1,ordinality::int,x->>'loc',x->>'sku',(x->>'units')::int,(x->>'unitCost')::bigint,(x->>'backorder')::boolean
 from jsonb_array_elements($2::jsonb) with ordinality t(x,ordinality)`,
    invoice,
    JSON.stringify(holds),
  );
  for (const row of await totals(db, invoice))
    await db.move(row.loc, row.sku, 0, row.units, "reserve:" + invoice);
  for (const r of await db.all(
    "select distinct loc,sku from pos_reservations where invoice=$1 and backorder order by loc,sku",
    invoice,
  ))
    await db.all(
      "select allocate_prepaid($1,$2,$3)",
      r.loc,
      r.sku,
      "checkout:" + invoice,
    );
  return proof;
}
async function totals(db: DB, invoice: string) {
  return db.all(
    "select loc,sku,sum(units)::int units from pos_reservations where invoice=$1 and not backorder group by loc,sku order by loc,sku",
    invoice,
  );
}
// Use the same invoice-to-stock binding before inspection, issue and refund.
// Historical reservations have no pickup line in the invoice or per-line cost.
function bindReservations(groups: any[], loc: string, rows: any[]) {
  const modern = rows.every(r => r.unit_cost !== null);
  check(modern || rows.every(r => r.unit_cost === null), "RESERVATION_MISMATCH");
  const lineMap = new Map(rows.map(r => [r.line_no, r]));
  const used = new Set();
  const byItem = new Map();
  for (const group of groups) {
    const bin = group.bagId ? loc + "#" + group.bagId : loc;
    for (const item of group.items) {
      if (item.disposition === "EXCLUDE") continue;
      const row = modern ? lineMap.get(item.pickupLine)
        : rows.find(r => r.sku === item.skuId && r.loc === bin && !used.has(r));
      check(
        row && !used.has(row) && row.units === item.quantity &&
          row.sku === item.skuId && row.loc === bin &&
          (!modern || row.backorder === (item.disposition === "LATER")) &&
          row.issued >= 0 && row.issued <= row.allocated && row.allocated <= row.units,
        "RESERVATION_MISMATCH",
      );
      used.add(row);
      byItem.set(item, row);
    }
  }
  check(rows.length && used.size === rows.length, "MISSING_HOLD");
  return { modern, byItem };
}

export async function pickup(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  const { one, all, move, post } = db;
  // All path IDs here are invoice or cancellation UUIDs. Proofs stay case-sensitive.
  id = id.toLowerCase();
  // Receipts already hold stock before allocate_prepaid locks a pickup.
  // Acquire the same rows in the same order before changing custody here.
  // A cancelled sealed bag also releases its contents to the loose location.
  if (op === "issuePickup" || op === "cancelPickup") {
    const cancel = op === "cancelPickup";
    await all(
      `select s.loc,s.sku from stock s where (s.loc,s.sku) in (
         select r.loc,r.sku from pos_reservations r
         join invoices i on i.id=r.invoice join pos_pickups p using(invoice)
         where i.id::text=$1 and i.loc=$2 and
           (($3 and i.uid=$4) or (not $3 and i.uid<>$4 and p.proof_hash=$5))
         union
         select i.loc,r.sku from pos_reservations r join invoices i on i.id=r.invoice
         where $3 and i.id::text=$1 and i.loc=$2 and i.uid=$4 and r.loc<>i.loc
       ) order by s.loc,s.sku for update of s`,
      id, a.loc, cancel, a.uid, cancel ? null : digest(b.proof),
    );
  }
  if (op === "pickupWatch")
    return {
      items:
        await all(`select t.card::float8 "originalCardPaise",e.proof "exceptionReference",i.shift "paymentShift",f.paying_shift "refundShift",f.id "refundRequest",f.status "refundStatus",f.reason "refundReason",w.invoice id,i.number "invoiceNumber",i.loc "locationId",p.created,p.version "pickupVersion",w.revision version,w.due_at "dueAt",w.escalate_at "escalateAt",w.priority,w.reviewer,w.note,w.reviewed_at "reviewedAt",b.outstanding::float8 "remainingPaise",o.items "outstandingLines"
 from pickup_watch w left join pending_pickup_refunds f using(invoice) join pos_pickups p using(invoice) join pickup_balances b using(invoice) join pos_outstanding_lines o using(invoice) join invoices i on i.id=w.invoice join receipts t on t.intent=i.intent left join pickup_card_exceptions e on e.request=f.id
 where not b.complete order by w.due_at,i.number`),
    };
  if (op === "reviewPickup") {
    const lock = await one(
      "select version from pos_pickups where invoice::text=$1 for update",
      id,
    );
    check(lock && lock.version === b.pickupVersion, "STALE_VERSION", 412);
    const review = await one(
      `insert into pickup_reviews(invoice,revision,reviewer,note,remaining)
 select invoice,revision,$3,$4,outstanding from pickup_watch join pickup_balances using(invoice)
 where invoice=$1 and revision=$2 and not complete returning invoice id,revision+1 version`,
      id,
      v,
      a.uid,
      b.reason,
    );
    check(review, "STALE_VERSION", 412);
    return review;
  }
  if (op === "myPickups")
    return {
      items: await all(
        `select i.shift "paymentShift",f.paying_shift "refundShift",f.id "refundRequest",f.status "refundStatus",f.reason "refundReason",i.id,i.number "invoiceNumber",i.total::float8 "totalPaise",b.outstanding::float8 "remainingPaise",o.items "outstandingLines",p.created,p.version,w.priority,w.due_at "dueAt"
 from pos_pickups p left join pending_pickup_refunds f using(invoice) join pickup_watch w using(invoice) join invoices i on i.id=p.invoice join pickup_balances b using(invoice) join pos_outstanding_lines o using(invoice)
 where i.uid=$1 and i.loc=$2 and not b.complete order by w.due_at`,
        a.uid,
        a.loc,
      ),
    };
  if (op === "decideCancellation") {
    const r=await one(`select r.*,p.version current_version from pickup_refund_requests r
      join pos_pickups p using(invoice) where r.id::text=$1 for update of p`,id);
    check(r && r.requested_by!==a.uid,"FORBIDDEN",403);
    const state=await one(`select f.status,t.id receipt,t.card,e.proof from pending_pickup_refunds f
      join invoices i on i.id=f.invoice join receipts t on t.intent=i.intent
      left join pickup_card_exceptions e on e.request=f.id where f.id=$1`,id);
    const supplement=b.approve && state?.status==="APPROVED" && Number(state.card)>0 && !state.proof;
    check(r.version===v && r.current_version===v && (state?.status==="REVIEW" || supplement),"STALE_VERSION",412);
    if(b.approve && Number(state.card)>0){
      check(b.cardException?.noCardRefund,"CARD_EXCEPTION_REQUIRED",422);
      const proof=await reserveCardReference(db,b.cardException.reference);
      await all("insert into pickup_card_exceptions(request,receipt,reviewer,proof,reason) values($1,$2,$3,$4,$5)",
        id,state.receipt,a.uid,proof,b.cardException.reason);
    }else check(!b.cardException,"UNEXPECTED_CARD_EXCEPTION",422);
    if(!supplement)await all("insert into pickup_refund_decisions(request,reviewer,approved,reason) values($1,$2,$3,$4)",id,a.uid,b.approve,b.reason);
    return {id,state:b.approve?"APPROVED":"DECLINED"};
  }
  if (op === "cancelPickup" || op === "requestCancellation") {
    const p = await one(
      `select p.*,i.loc,i.uid,i.shift,i.total,i.number,i.items from pos_pickups p join invoices i on i.id=p.invoice
 where i.id::text=$1 for update of p`,
      id,
    );
    check(p, "PICKUP_NOT_FOUND", 404);
    check(p.loc === a.loc && p.uid === a.uid, "FORBIDDEN", 403);
    check(
      !(await one("select 1 from pos_cancellations where invoice=$1", p.invoice)),
      "PICKUP_CANCELLED",
    );
    check(
      !(await one("select 1 from pos_issues where invoice=$1", p.invoice)),
      "ALREADY_ISSUED",
    );
    check(p.version === v, "STALE_VERSION", 412);
    check(
      a.shift &&
        (await one(
          "select 1 from shifts where id=$1 and closed is null for update",
          a.shift,
        )),
      "SHIFT_CLOSED",
    );
    bindReservations(p.items, p.loc, await all(
      "select * from pickup_readiness where invoice=$1 order by line_no", p.invoice,
    ));
    const balance = Number(
      (
        await one(
          "select outstanding from pickup_balances where invoice=$1",
          p.invoice,
        )
      ).outstanding,
    );
    check(balance > 0, "PICKUP_CANCELLED");
    check(countableCash(balance), "CASH_DENOMINATION", 422);
    {
      const drawer=await one("select refund_capacity($1,$2,null) available",a.shift,p.invoice);
      check(drawer && Number(drawer.available)>=balance,'INSUFFICIENT_DRAWER_CASH');
    }
    const request=await one("select * from pending_pickup_refunds where invoice=$1",p.invoice);
    if(op==="requestCancellation"){
      check(!request,"REVIEW_PENDING");
      const requestId=uuid();
      await all("insert into pickup_refund_requests(id,invoice,version,requested_by,reason,amount,paying_shift) values($1,$2,$3,$4,$5,$6,$7)",
        requestId,p.invoice,v,a.uid,b.reason,balance,a.shift);
      return {id:requestId,state:"REVIEW"};
    }
    check(request?.status==="APPROVED" && request.id===b.requestId.toLowerCase() &&
      request.paying_shift===a.shift && request.version===v && request.requested_by===a.uid && request.reviewer!==a.uid &&
      Number(request.amount)===balance,"REFUND_APPROVAL_REQUIRED");
    check(await one(`select from receipts t join invoices i using(intent)
      where i.id=$1 and (t.card=0 or exists(select from pickup_card_exceptions e
      where e.receipt=t.id and e.request=$2 and e.reviewer<>$3))`,p.invoice,request.id,a.uid),"CARD_EXCEPTION_REQUIRED");
    // Mark cancelled before releasing stock. The allocator runs inside move().
    const source = "cancel:" + p.invoice;
    const cancelled=await one(`insert into pos_cancellations(invoice,version,cancelled_by,device,shift,reason,amount,request)
      values($1,$2,$3,$4,$5,$6,$7,$8) returning cancelled_at "cancelledAt"`,
      p.invoice,v,a.uid,a.device,a.shift,request.reason,balance,request.id);
    const rows=await all(`select loc,sku,sum(units-issued)::int remaining,sum(allocated-issued)::int held
      from pickup_readiness where invoice=$1 and units>issued group by loc,sku order by loc,sku`,p.invoice);
    const loose=new Map<string,{units:number,held:number}>();
    for(const r of rows){
      const delta=loose.get(r.sku)??{units:0,held:0};
      if(r.loc.includes("#")){
        check(r.held===r.remaining,"RESERVATION_MISMATCH");
        // An opened or broken bag cannot be reused as a complete set.
        await move(r.loc,r.sku,-r.remaining,-r.held,source);
        delta.units+=r.remaining;
      } else delta.held-=r.held;
      loose.set(r.sku,delta);
    }
    for(const [sku,delta] of [...loose].sort(([a],[b])=>a.localeCompare(b)))
      if(delta.units || delta.held) await move(p.loc,sku,delta.units,delta.held,source);
    await post(p.loc,source,"Advances","Cash",balance);
    return {
      id: p.invoice,
      invoiceNumber: p.number,
      state: "CANCELLED",
      refundPaise: balance,
      cancelledAt: cancelled.cancelledAt,
    };
  }
  const replacing = op === "replacePickup";
  const hash = replacing ? null : digest(b.proof);
  const used = () =>
    one(
      `select r.invoice id,i.number "invoiceNumber",r.version,r.items groups,i.total::float8 "totalPaise",r.issued_at "issuedAt",r.issued_by "issuedBy",r.remaining::float8 "remainingPaise",r.amount::float8 "releasePaise",case when r.remaining=0 then 'ISSUED' else 'PART_RELEASED' end state,true "alreadyIssued" from pos_releases r join invoices i on i.id=r.invoice where r.proof_hash=$1 and i.loc=$2 and i.uid<>$3`,
      hash,
      a.loc,
      a.uid,
    );
  const p = await one(
    `select p.*,i.loc,i.uid,i.items,i.number,i.total from pos_pickups p join invoices i on i.id=p.invoice
 where i.loc=$1 and ${replacing ? "i.uid=$3 and i.id::text=$2" : "p.proof_hash=$2 and i.uid<>$3"} for update of p`,
    a.loc,
    replacing ? id : digest(b.proof),
    a.uid,
  );
  if (!p && !replacing) {
    const previous = await used();
    if (previous && (op !== "issuePickup" || previous.id === id))
      return previous;
  }
  check(
    p && (op !== "issuePickup" || p.invoice === id),
    "PICKUP_NOT_FOUND",
    404,
  );
  // Read after acquiring the batch lock so a concurrent scan sees the committed issue.
  const prior = await one(
    'select issued_at "issuedAt",issued_by "issuedBy" from pos_issues where invoice=$1',
    p.invoice,
  );
  const cancelled = await one(
    'select cancelled_at "cancelledAt",cancelled_by "cancelledBy",reason,amount::float8 "refundPaise" from pos_cancellations where invoice=$1',
    p.invoice,
  );
  check(!(await one("select 1 from pending_pickup_refunds where invoice=$1",p.invoice)),"REFUND_UNDER_REVIEW");
  if (replacing) {
    check(!cancelled, "PICKUP_CANCELLED");
    check(!prior && p.version === v, "STALE_VERSION", 412);
    const proof = newProof();
    await all(
      "update pos_pickups set proof_hash=$2,version=version+1 where invoice=$1",
      id,
      digest(proof),
    );
    return { id, version: v + 1, proof };
  }
  const ticket = {
    id: p.invoice,
    invoiceNumber: p.number,
    version: p.version,
    groups: p.items,
    totalPaise: Number(p.total),
  };
  if (prior)
    return (
      (await used()) ?? {
        ...ticket,
        state: "ISSUED",
        ...prior,
        alreadyIssued: true,
      }
    );
  if (cancelled) {
    check(op !== "issuePickup", "PICKUP_CANCELLED");
    return {
      ...ticket,
      state: "CANCELLED",
      refundPaise: cancelled.refundPaise,
      cancelledAt: cancelled.cancelledAt,
      cancelledBy: cancelled.cancelledBy,
      remainingPaise: 0,
    };
  }
  const rows = await all(
    "select * from pickup_readiness where invoice=$1 order by line_no",
    p.invoice,
  );
  const balance = Number(
    (
      await one(
        "select outstanding from pickup_balances where invoice=$1",
        p.invoice,
      )
    ).outstanding,
  );
  const { modern, byItem } = bindReservations(p.items, a.loc, rows);
  const selection = new Map<number, number>();
  if (b.lines) {
    check(modern, "FULL_PICKUP_REQUIRED");
    for (const line of b.lines) {
      check(!selection.has(line.line), "DUPLICATE_LINE", 422);
      selection.set(line.line, line.quantity);
    }
  }
  const issuing = op === "issuePickup";
  if (issuing) check(v === p.version, "STALE_VERSION", 412);
  const waiting: { skuId: string; quantity: number }[] = [];
  const selected: any[] = [],
    groups: any[] = [];
  let amount = 0,
    cost = 0,
    remainingUnits = 0;
  for (const group of p.items) {
    const items: any[] = [];
    let skipped = false;
    for (const i of group.items) {
      if (i.disposition === "EXCLUDE") continue;
      const row = byItem.get(i);
      const left = row.units - row.issued;
      const ready = row.allocated - row.issued;
      if (ready < left)
        waiting.push({ skuId: i.skuId, quantity: left - ready });
      const n = b.lines ? (selection.get(row.line_no) ?? 0) : ready;
      selection.delete(row.line_no);
      check(n <= left, "OVER_RELEASE", 422);
      check(n <= ready, "NOT_READY");
      remainingUnits += left - n;
      if (n === 0) {
        skipped = true;
        continue;
      }
      check(!group.bagId || n === left, "WHOLE_BAG_REQUIRED", 422);
      const value =
        i.netPaise != null
          ? group.bagId
            ? i.netPaise
            : lineSlice(i.netPaise, i.quantity, row.issued, n)
          : i.pricePaise * n;
      amount += value;
      cost += Number(row.unit_cost) * n;
      selected.push({ line: row.line_no, units: n,edition:i.edition });
      items.push({
        ...i,
        disposition: "HAND_OVER",
        quantity: n,
        discountPaise: i.pricePaise * n - value,
        netPaise: value,
      });
    }
    if (items.length) {
      check(!group.bagId || !skipped, "WHOLE_BAG_REQUIRED", 422);
      groups.push({ ...group, items: group.bagId ? group.items : items });
    }
  }
  check(!selection.size, "INVALID_LINE", 422);
  if (!amount && waiting.length && !issuing)
    return {
      ...ticket,
      groups: [],
      waiting,
      state: "WAITING",
      remainingPaise: balance,
    };
  check(amount > 0, "NOT_READY");
  if (!issuing)
    return {
      ...ticket,
      groups,
      waiting,
      state: "RESERVED",
      remainingPaise: balance,
    };
  if (!modern) cost = Number(p.cost);
  const remaining = balance - amount;
  check(
    remaining >= 0 && (remaining === 0) === (remainingUnits === 0),
    "BALANCE_MISMATCH",
  );
  const source = remaining
    ? "part:" + p.invoice + ":" + v
    : "issue:" + p.invoice;
  const issue = await one(
    `insert into pos_releases(invoice,version,proof_hash,source,issued_by,device,items,amount,cost,remaining)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning issued_at "issuedAt",issued_by "issuedBy"`,
    p.invoice,
    v,
    hash,
    source,
    a.uid,
    a.device,
    JSON.stringify(groups),
    amount,
    cost,
    remaining,
  );
  await all(
    `insert into pos_release_lines select $1,$2,line,units from jsonb_to_recordset($3) as t(line int,units int)`,
    p.invoice,
    v,
    JSON.stringify(selected),
  );
  for (const r of await all(
    `select loc,sku,sum(x.units)::int n from pos_release_lines x join pos_reservations r using(invoice,line_no) where x.invoice=$1 and x.version=$2 group by loc,sku order by loc,sku`,
    p.invoice,
    v,
  ))
    await move(r.loc, r.sku, -r.n, -r.n, source);
  if(modern){
    const lines=await all(`insert into cost_history(invoice,source,sku,units,unit_cost,basis,edition)
      select l.invoice,$3,r.sku,l.units,r.unit_cost,'RESERVATION',e.edition
      from pos_release_lines l join pos_reservations r using(invoice,line_no)
      left join jsonb_to_recordset($4) e(line int,edition text) on e.line=l.line_no
      where l.invoice=$1 and l.version=$2 returning sku,units`,p.invoice,v,source,JSON.stringify(selected));
    let standard=0;
    for(const line of lines){
      const item=await one("select cost from products where sku=$1 for share",line.sku);
      check(item?.cost!=null,"COST_MISSING");
      standard+=Number(item.cost)*line.units;
    }
    await costVariance(db,a.loc,source,cost-standard);
  }
  await post(a.loc, source, "Advances", "Sales", amount);
  await commission(db,a.loc,p.invoice,source,groups);
  await post(a.loc, source, "COGS", "Inventory", cost);
  let proof;
  if (remaining) {
    proof = newProof();
    await all(
      "update pos_pickups set version=version+1,proof_hash=$2 where invoice=$1",
      p.invoice,
      digest(proof),
    );
  } else {
    await all(
      "insert into pos_issues values($1,$2,$3,$4,$5)",
      p.invoice,
      a.uid,
      a.device,
      issue.issuedAt,
      v,
    );
  }
  return {
    ...ticket,
    groups,
    state: remaining ? "PART_RELEASED" : "ISSUED",
    proof,
    ...issue,
    remainingPaise: remaining,
    releasePaise: amount,
    alreadyIssued: false,
  };
}
