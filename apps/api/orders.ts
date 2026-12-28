import {orderStatement} from "./orderStatement.js";
import {familyQuote,familyValue,guestException,reserveGuestBags} from "./guestService.js";
import { z } from "zod";
import { findBooklists, publishCollection, shopSchools } from "./bookshop.js";
import { familyRegister, familyReport } from "./family-report.js";
import { familyGroups } from "../../packages/family-pickup.js";
import {publicCatalogue} from "../../packages/contracts/bookshop.js";
import {recordCosts} from "./costing.js";
import {commission} from "./accounting.js";
import {
  type DB,
  check,
  digest,
  secret,
  uuid,
  total,
  sort,
  releaseHolds, remainingItems, looseChildren, outstandingChildren,
} from "./core.js";

// Preserve the selection as it was before repricing. An older published list
// may be unavailable when a family reviews the change at the school.
function omittedItems(group: any, remove: string[]) {
  return [
    ...(group.omittedItems ?? []),
    ...group.items.filter((line: any) => remove.includes(line.skuId)),
  ].map(line => publicCatalogue.shape.items.element.shape.items.element.parse(line));
}

const queueFilters = z.strictObject({
  scope: z.enum(["all", "ready"]).default("all"),
  q: z.string().trim().max(100).default(""),
  grade: z.string().trim().max(40).default(""),
  page: z.string().regex(/^[1-9][0-9]{0,5}$/).default("1").transform(Number),
});
const pageSize = 20;

export async function orders(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
  query: unknown = {},
) {
  const { one, all, move, post } = db;
  // A combined order is actionable only while every child's list is current.
  const staleList = `exists (
    select from recipe_replacements r where r.previous=o.detail->>'recipeId'
    or r.previous in (select child->>'recipeId' from jsonb_array_elements(o.detail->'childGroups') child)
  )`;
  const readOrder = `select o.*, ${staleList} as replaced from orders o`;
  const view = (o: any) => ({
    ...o.detail,
    id: o.id,
    eventId: o.event,
    state: o.state,
    version: o.version,
    expiresAt: o.deadline,
    createdAt: o.created,
    ...(o.replaced && { listReplaced: true }),
  });
  const tracked = async (row: any) => ({
    ...view(row),
    paymentReview: row.state === "APPROVED" &&
      (await one("select outstanding_payment($1) paused", row.id)).paused,
  });
  if (op === "inspectFamilyPickup") {
    check(a.role === "PACKER", "FORBIDDEN", 403);
    // Family proofs are bound to the order ID. Check only active codes at
    // this school and fail closed if two orders have the same short code.
    const matches = await all(
      `select id, version, detail, cashier from orders
        where event=$1 and state in ('FUNDED','PART_RELEASED')
          and proof is not null
          and proof=encode(sha256(convert_to(id::text || $2::text,'UTF8')),'hex')
        limit 2`,
      a.loc, b.proof,
    );
    check(matches.length === 1 && matches[0].cashier !== a.uid, "FAMILY_PICKUP_UNAVAILABLE", 404);
    const { id, version, detail } = matches[0];
    check(!detail.dispute && !detail.accessHold && !detail.exception, "FAMILY_PICKUP_PAUSED");
    check(detail.packed, "PACK_REQUIRED");
    // Inspection cannot consume the proof. Handover rechecks the version,
    // proof, quantities and scanned seals under the existing order lock.
    return { id, version, totalPaise: detail.totalPaise, groups: familyGroups(detail) };
  }
  if (op === "familyOrders") {
    check(a.role === "GUEST", "FORBIDDEN", 403);
    // Include all pending collections and the latest twenty finished orders.
    // Keep item details, proofs and restore secrets off the switcher.
    const items = await all(
      `with mine as (
         select id, created, state in ('CLOSED','CANCELLED','EXPIRED','REFUNDED') finished
           from orders where owner=$1
       ), chosen as (
         select * from mine where not finished
         union all
         (select * from mine where finished order by created desc, id limit 20)
       )
       select o.id, o.event "eventId", e.name school, o.state, o.created "createdAt",
              coalesce(choices.grades, o.detail->>'classLabel') "classLabel",
              case when choices.grades is null then o.detail->>'language2' else choices.language_two end "language2",
              case when choices.grades is null then o.detail->>'language3' else choices.language_three end "language3"
         from chosen join orders o using(id) join events e on e.id=o.event
         cross join lateral (
           select string_agg(child->>'classLabel', ' + ' order by ord) grades,
                  case when count(child->>'language2')=count(*) and count(distinct child->>'language2')=1
                    then min(child->>'language2') end language_two,
                  case when count(child->>'language3')=count(*) and count(distinct child->>'language3')=1
                    then min(child->>'language3') end language_three
             from jsonb_array_elements(nullif(o.detail->'childGroups','null'::jsonb)) with ordinality as children(child,ord)
         ) choices
        order by chosen.finished, chosen.created desc, o.id`,
      a.uid,
    );
    return { items };
  }
  if (op === "restoreToFamily" || op === "recover") {
    check(a.role === "GUEST", "FORBIDDEN", 403);
    check(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(b.id), "INVALID_RECOVERY", 403);
    // Wait for any pending review or transfer before checking the end of
    // an assisted window. The new owner and redemption share the transaction.
    const prior = await one(
      "select assisted_request from orders where id=$1 and secret=$2 for update",
      b.id, digest(b.secret),
    );
    check(prior, "INVALID_RECOVERY", 403);
    const rotated = secret();
    const restored = await one(
      `with attempt as materialized (select clock_timestamp() as at), claimed as (
         update orders set owner=$1,secret=$2,proof=null,version=version+1,
            assisted_until=null, assisted_request=null
         from attempt
         where id=$3 and not (detail ? 'accessHold')
           and ((assisted_request is null and assisted_until is null)
             or (owner is null and assisted_until>attempt.at and exists (
               select 1 from guest_access_decisions d join guest_access_requests r on r.id=d.request
               where d.request=orders.assisted_request and r.order_id=orders.id
                 and d.approved and d.valid_until>attempt.at
                 and not exists(select 1 from guest_access_redemptions x where x.request=d.request)
             ))) returning id, attempt.at
       ), redeemed as (
         insert into guest_access_redemptions(request,redeemed)
         select $4::uuid, at from claimed where $4::uuid is not null
       ) select id from claimed`,
      a.uid, digest(rotated), b.id, prior.assisted_request,
    );
    check(restored, "INVALID_RECOVERY", 403);
    const row = await one(readOrder + " where o.id=$1", restored.id);
    return { ...await tracked(row), secret: rotated };
  }
  if (op === "shopDesk") return shopSchools(db);
  if (op === "familyRegister") return familyRegister(db,id,query);
  if (op === "familyReport") return familyReport(db,id,query);
  if (op === "publishNotice") return publishCollection(db,id,v,b.collection,a.uid);
  if (op === "findBooklists" || op==="shopLists") return findBooklists(db, query);
  if (op === "events")
    return {
      items: await all(`select e.id,e.name,n.instructions collection from family_events e
        left join current_collection_notices n on n.school=e.id where e.active order by e.id`),
      nextCursor: null,
    };
  if (op === "catalogue")
    return {
      items: (
        await all(
          "select detail from published_recipes r join family_events on event=family_events.id where active and event=$1 order by r.id",
          id,
        )
      ).map((x) => x.detail),
    };
  if(op==="guestReceipt"||op==="stationReceipt"){
    check(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),"CHECK_RECEIPT",422);
    const row=await one(`select o.id "orderId",r.id "receiptId",r.loc location,r.at,
      r.amount::float8 "amountPaise",r.tender::float8 "tenderPaise",(r.tender-r.amount)::float8 "changePaise"
      from orders o join receipts r on r.intent=o.id::text and r.loc=o.event and r.id::text=o.detail->>'receiptId'
      where o.id=$1 and ($2='ADMIN' or ($2='GUEST' and o.owner=$3 and not (o.detail ? 'accessHold'))
      or ($2='CASHIER' and o.event=$4)) for share of o`,id,a.role,a.uid,a.loc);
    check(row,"CHECK_RECEIPT",404);
    return row;
  }
  if (op === "guestCashHistory") {
    check(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),"CHECK_RECEIPT",422);
    const row=await one(`select o.id "orderId",r.id "receiptId",r.loc location,o.state,r.uid cashier,r.at,
      r.amount::float8 "amountPaise",r.tender::float8 "tenderPaise",(r.tender-r.amount)::float8 "changePaise",
      h.refunded::float8 "refundedPaise",h.cases
      from receipts r join orders o on r.intent=o.id::text and o.event=r.loc and r.id::text=o.detail->>'receiptId'
      cross join lateral (select coalesce(sum(f.amount),0) refunded,
        coalesce(jsonb_agg(jsonb_build_object('id',c.id,'amountPaise',c.amount,'cashier',f.cashier,
         'reference',f.proof,'paid',f.paid,'recipientChecked',f.code_id is not null,
         'state',case when f.case_id is not null then 'POSTED' when d.approved then 'AUTHORIZED'
         when d.approved=false then 'DECLINED' else 'REVIEW' end) order by c.created,c.id),'[]') cases
        from guest_cases c left join guest_decisions d on d.case_id=c.id left join guest_refunds f on f.case_id=c.id
        where c.order_id=o.id and c.receipt=r.id) h
      where (r.id=$1::uuid or o.id=$1::uuid) and ($2='ADMIN' or r.loc=$3)`,id,a.role,a.loc);
    check(row,"CHECK_RECEIPT",404);
    return row;
  }
  if (op === "queue") {
    check(id === a.loc, "FORBIDDEN", 403);
    const { scope, q, grade, page } = queueFilters.parse(query);
    // Use the same snapshot for the counts and the page. Only load line
    // details for the page, never return staff identities or collection codes.
    const rows = await all(
      `with open_orders as (
         select o.id, o.created, o.state, o.deadline, o.claimant,
                o.detail->>'classLabel' grade, o.detail->>'cashDue' cash_due,
                o.detail ? 'accessHold' as held, o.detail ? 'dispute' as disputed,
                o.detail->'exception'->>'state' refund_state,
                o.detail->>'packed' packed, o.proof is not null as has_code,
                o.detail->>'language2' second_language, o.detail->>'language3' third_language,
                o.detail->>'section' section, o.detail->>'academicYear' school_year,
                array(select child->>'classLabel' from jsonb_array_elements(o.detail->'childGroups') child) child_grades,
                (select string_agg(concat_ws(' ',child->>'language2',child->>'language3',child->>'section',
                    child->>'academicYear'),' ') from jsonb_array_elements(o.detail->'childGroups') child) child_terms,
                ${staleList} as replaced
           from orders o
          where o.event=$1 and o.state in ('SUBMITTED','IN_REVIEW','REVISION_REQUIRED',
                                            'APPROVED','FUNDED','PART_RELEASED')
       ), matches as (
         select id, created, replaced,
           case
             when held then 'WAIT'
             when disputed or refund_state is not null then
               case when $2='REVIEWER' and (disputed or refund_state='REVIEW') then 'REVIEW'
                    when $2='CASHIER' and refund_state='AUTHORIZED' then 'CASH'
                    else 'WAIT' end
             when $2='REVIEWER' and not replaced and state='SUBMITTED' then 'CLAIM'
             when $2='REVIEWER' and not replaced and state='IN_REVIEW'
               and claimant=$3 and deadline>now() then 'REVIEW'
             when $2='CASHIER' and state='APPROVED' and cash_due='true'
               and deadline>now() and not outstanding_payment(id) then 'CASH'
             when $2='PACKER' and state='FUNDED' and packed='false' then 'PACK'
             when $2='PACKER' and state in ('FUNDED','PART_RELEASED')
               and packed='true' and has_code then 'RELEASE'
             else 'WAIT' end as action
           from open_orders where ($4='' or grade=$4 or $4=any(child_grades))
             and ($5='' or strpos(lower(concat_ws(' ',id,second_language,third_language,section,school_year,child_terms)),
                                  lower($5))>0)
       ), totals as (
         select count(*)::int as matched, (count(*) filter(where action<>'WAIT'))::int as ready,
                array(select distinct g from open_orders cross join lateral unnest(array_prepend(grade,child_grades)) g where g is not null order by g) as grades
           from matches
       ), current_page as (
         select * from matches where $6='all' or action<>'WAIT'
          order by created, id limit $7 offset $8
       )
       select t.*, p.replaced, p.action,
          case when o.state='APPROVED' then outstanding_payment(o.id) else false end paused,
          (o.state='IN_REVIEW' and o.claimant=$3 and o.deadline>now()) mine,
          exists(select from guest_refund_codes g where g.case_id=(o.detail->'exception'->>'id')::uuid
            and g.owner=o.owner and g.revision=o.version and g.expires>now()) as code_ready,
          greatest(0,ceil(extract(epoch from o.deadline-now())))::int as seconds, o.id, o.event, o.detail, o.version, o.state, o.deadline, o.created
         from totals t left join current_page p on true left join orders o on o.id=p.id
         order by p.created,p.id`,
      id, a.role, a.uid, grade, q, scope, pageSize, (page - 1) * pageSize,
    );
    const { matched, ready, grades } = rows[0];
    const more = page * pageSize < (scope === "ready" ? ready : matched);
    return {
      items: rows.filter((o) => o.id).map((o) => ({ ...view(o), action: o.action, paymentReview:o.paused, refundCodeReady:o.code_ready, claimedByMe:!!o.mine, remainingSeconds:o.deadline?o.seconds:null })),
      page, grades, matched, ready,
      nextCursor: more ? String(page + 1) : null,
    };
  }
  if (op === "draft") {
    await all("select pg_advisory_xact_lock(hashtextextended($1,2))", a.uid);
    check(
      await one(
        "select 1 from family_events where id=$1 and active for share",
        b.eventId,
      ),
      "EVENT_CLOSED",
    );
    check(
      (
        await one(
          "select count(*)::int n from orders where owner=$1 and state in ('DRAFT','SUBMITTED','APPROVED','IN_REVIEW','REVISION_REQUIRED')",
          a.uid,
        )
      ).n < 3,
      "LIMIT",
      429,
    );
    const key = secret();
    return {
      ...view(
        await one(
          "insert into orders(id,owner,secret,event,state,version,detail) values($1,$2,$3,$4,'DRAFT',1,$5) returning *",
          uuid(),
          a.uid,
          digest(key),
          b.eventId,
          { cashDue: false, packed: false },
        ),
      ),
      secret: key,
    };
  }
  const o = await one(
    op === "track" ? readOrder + " where o.id=$1" : "select * from orders where id=$1 for update",
    id,
  );
  check(
    o && (a.role === "GUEST" ? a.uid === o.owner : a.loc === o.event),
    "FORBIDDEN",
    403,
  );
  if (op === "guestBill" || op === "replaceRestoreSecret")
    check(!o.detail.accessHold, "GUEST_ACCESS_HOLD");
  if (op === "guestBill") {
    const refunds=await all(`select f.case_id "caseId",f.amount::float8 "amountPaise",f.paid,c.receipt
      from guest_refunds f join guest_cases c on c.id=f.case_id where c.order_id=$1 and f.receipt=$2 order by f.paid`,id,o.detail.receiptId);
    const refund=refunds[0];
    if(refund && !o.detail.invoiceId)return {refund,refunds,orderId:id,eventId:o.event,receiptId:refund.receipt};
    // Reprint the original payment even after partial collections or refunds.
    // A legacy receipt without a tender can only substantiate the amount paid.
    const posted=await one(`select i.number "invoiceNumber",i.total::float8 "totalPaise",
      i.items groups,r.id "receiptId",i.at "postedAt",
      coalesce(r.tender,r.amount)::float8 "cashPaise",
      (r.tender-r.amount)::float8 "changePaise"
      from invoices i join receipts r using(intent)
      where i.intent=$1 and i.id=$2 and r.id=$3 and i.loc=$4`,
      id,o.detail.invoiceId,o.detail.receiptId,o.event);
    check(posted,"INVOICE_PENDING",409);
    const { cashPaise, ...invoice } = posted;
    return {...invoice,refund,refunds,orderId:id,eventId:o.event,
      statement:orderStatement(o.detail.items,o.state,invoice.totalPaise,refunds.reduce((n,r)=>n+r.amountPaise,0)),
      tenders:[{kind:"CASH",amountPaise:cashPaise}]};
  }
  if (op === "track") return tracked(o);
  check(o.version === v, "STALE_VERSION", 412);
  if (op === "replaceRestoreSecret") {
    check(a.role === "GUEST" && o.owner === a.uid, "FORBIDDEN", 403);
    const next = secret();
    await all(
      "update orders set secret=$2,proof=null,version=version+1 where id=$1",
      id,
      digest(next),
    );
    return { id, version: v + 1, secret: next };
  }
  const d = o.detail,
    l = o.event,
    source = o.id + ":" + v;
  const consentDigest = () =>
    digest(
      JSON.stringify([
        id,
        l,
        d.quoteId,
        d.recipeId,
        d.totalPaise,
        d.exclude,
        ...(d.childGroups?[d.childGroups.map((x:any)=>[x.recipeId,x.exclude,x.totalPaise])]:[]),
        d.items.map((i: any) => [i.skuId, i.quantity, i.pricePaise]),
      ]),
    );
  const state = (...s: string[]) => check(s.includes(o.state), "INVALID_STATE");
  if (
    ["estimate", "submit", "approve", "claim", "revise", "amend"].includes(op)
  )
    check(
      await one("select 1 from family_events where id=$1 and active for share", l),
      "EVENT_CLOSED",
    );
  if (["approve", "reject", "revise"].includes(op))
    check(o.claimant === a.uid && o.deadline > Date.now(), "CLAIM_LOST");
  if (["cash", "tender", "amend"].includes(op))
    check(o.deadline > Date.now(), "HOLD_EXPIRED");
  check(!d.accessHold,"GUEST_ACCESS_HOLD");
  if(d.dispute)check(op==="resumeGuestOrder","DISPUTE_OPEN");
  if(o.state==="APPROVED" && ["amend","withdraw","cash","tender"].includes(op)){
    // An attempt may have debited a family even when capture has not arrived.
    // Require a current independent finding for each attempt before cash or edits.
    check(!(await one("select outstanding_payment($1) paused",id)).paused,"DIGITAL_PAYMENT_REVIEW");
  }
  if(d.exception) check(["decideGuestRefund","payGuestRefund","refundProof"].includes(op),"CASE_OPEN");
  // Publication takes the matching event lock exclusively. Check in a fresh
  // statement after acquiring the shared lock, even for an unchanged price.
  const recipeIds = [...new Set<string>((d.childGroups ?? [d]).map((child:any)=>child.recipeId))];
  const replaced = async () => !!(await one(
    "select 1 from recipe_replacements where previous=any($1::text[])",
    recipeIds,
  ));
  if (["submit", "claim", "approve", "revise", "amend"].includes(op))
    check(
      recipeIds.length > 0 && (await one(
        "select count(*)::int n from published_recipes where id=any($1::text[]) and event=$2",
        recipeIds, l,
      )).n === recipeIds.length,
      "RECIPE_REPLACED",
      412,
    );
  let proof;
  switch (op) {
    case "guestDispute": {
      state("FUNDED","PART_RELEASED");
      const dispute=uuid();
      await all("insert into guest_disputes(id,order_id,receipt,reporter,category,prior_state,prior_version) values($1,$2,$3,$4,$5,$6,$7)",dispute,id,d.receiptId,a.uid,b.category,o.state,v);
      d.dispute={id:dispute,category:b.category,state:"REVIEW"};
      o.proof=null;
      break;
    }
    case "resumeGuestOrder": {
      state("FUNDED","PART_RELEASED");
      check(d.dispute?.id===b.caseId,"CASE_MISMATCH");
      check(a.uid!==o.cashier&&await one(`insert into guest_resolutions(dispute,reviewer,evidence,reason)
        select id,$2,$3,$4 from guest_disputes where id=$1 and reporter<>$2 and order_id=$5 and prior_state=$6 and receipt=$7
        on conflict do nothing returning dispute`,b.caseId,a.uid,b.evidence,b.reason,id,o.state,d.receiptId),"INDEPENDENT_REVIEW",403);
      d.resolvedDispute=d.dispute.id;
      delete d.dispute;
      o.proof=null;
      break;
    }
    case "refundProof": {
      state("FUNDED","PART_RELEASED");
      check(d.exception?.state==="AUTHORIZED","REFUND_NOT_AUTHORIZED");
      proof=secret().slice(0,12);
      await all("insert into guest_refund_codes(case_id,owner,revision,code_hash) values($1,$2,$3,$4)",
        d.exception.id,a.uid,v+1,digest(d.exception.id+":"+proof));
      break;
    }
    case "guestRefund":
    case "decideGuestRefund":
    case "payGuestRefund":
      state("FUNDED","PART_RELEASED");
      await guestException(db,o,op,b,a);

      break;
    case "estimate": {
      state("DRAFT","SUBMITTED","IN_REVIEW","REVISION_REQUIRED");
      if (o.state !== "DRAFT") check(await replaced(),"INVALID_STATE");
      const quote = await familyQuote(db,l,b);
      o.state="DRAFT";
      o.claimant=null;
      o.deadline=null;
      o.detail={cashDue:false,packed:false,...quote};
      break;
    }
    case "revise":
    case "amend": {
      state(op === "revise" ? "IN_REVIEW" : "APPROVED");
      if(d.childGroups){
        const child=d.childGroups[b.childNumber-1];
        check(child&&new Set(b.remove).size===b.remove.length&&b.remove.every((sku:string)=>child.items.some((x:any)=>x.skuId===sku)),"INVALID_SELECTION",422);
        const groups=structuredClone(d.childGroups);
        const target=groups[b.childNumber-1];
        target.omittedItems = omittedItems(target,b.remove);
        target.items=target.items.filter((x:any)=>!b.remove.includes(x.skuId));
        check(target.items.length,"NO_ITEMS",422);
        target.exclude.push(...b.remove);
        const combined=new Map<string,any>();
        for(const group of groups){
          for(const x of group.items){
            let line=combined.get(x.skuId);
            if(!line){
              const product=await one("select price from products where sku=$1 for share",x.skuId);
              check(product,"REPRICE_REQUIRED");
              line={...x,quantity:0,pricePaise:Number(product.price)};
              combined.set(x.skuId,line);
            }
            x.pricePaise=line.pricePaise;
            line.quantity+=x.quantity;
          }
          group.totalPaise=total(group.items);
        }
        const next=[...combined.values()];
        const value = familyValue(next);
        check(b.remove.length||next.some(x=>d.items.find((p:any)=>p.skuId===x.skuId)?.pricePaise!==x.pricePaise),"NO_CHANGES",422);
        await releaseHolds(db,o);
        delete d.seals;delete d.childBags;
        d.previous={items:d.items,totalPaise:d.totalPaise,quoteId:d.quoteId,childGroups:d.childGroups};
        d.items=next;d.totalPaise=value;d.childGroups=groups;d.exclude=groups[0].exclude;d.quoteId=uuid();
        d.omittedItems = groups[0].omittedItems;
        d.changeReason="Child "+b.childNumber+" · "+(op==="revise"?b.reason:"Requested by customer");
        d.cashDue=false;o.state="REVISION_REQUIRED";o.claimant=null;o.deadline=null;
        break;
      }
      check(!b.childNumber,"INVALID_SELECTION",422);
      check(
        new Set(b.remove).size === b.remove.length &&
          b.remove.every((sku: string) =>
            d.items.some((x: any) => x.skuId === sku),
          ),
        "INVALID_SELECTION",
        422,
      );
      const retained = d.items.filter((i: any) => !b.remove.includes(i.skuId));
      check(retained.length, "NO_ITEMS", 422);
      const prior = d.items.map((i: any) => ({ ...i }));
      const next = [];
      for (const item of retained) {
        const p = await one(
          "select price from products where sku=$1 for share",
          item.skuId,
        );
        next.push({ ...item, pricePaise: Number(p.price) });
      }
      const value = familyValue(next);
      check(
        b.remove.length ||
          value !== d.totalPaise ||
          next.some(
            (x: any, i: number) => x.pricePaise !== prior[i].pricePaise,
          ),
        "NO_CHANGES",
        422,
      );
      await releaseHolds(db, o);
      delete d.seals;
      delete d.childBags;
      d.previous = {
        items: prior,
        totalPaise: d.totalPaise,
        quoteId: d.quoteId,
      };
      d.changeReason = op === "revise" ? b.reason : "Requested by customer";
      d.omittedItems = omittedItems(d,b.remove);
      d.exclude = [...d.exclude, ...b.remove];
      d.items = next;
      d.totalPaise = value;
      d.quoteId = uuid();
      d.cashDue = false;
      o.state = "REVISION_REQUIRED";
      o.claimant = null;
      o.deadline = null;
      break;
    }
    case "submit":
      state("DRAFT", "REVISION_REQUIRED");
      check(d.quoteId === b.quoteId, "REPRICE_REQUIRED");
      await all(
        "insert into quote_consents(order_id,quote,owner,version,digest,detail) values($1,$2,$3,$4,$5,$6)",
        id,
        d.quoteId,
        a.uid,
        v,
        consentDigest(),
        d,
      );
      o.state = "SUBMITTED";
      break;
    case "withdraw":
    case "reject":
      state("DRAFT", "SUBMITTED", "IN_REVIEW", "APPROVED", "REVISION_REQUIRED");
      await releaseHolds(db, o);
      o.state = "CANCELLED";
      o.deadline = null;
      break;
    case "claim":
      state("SUBMITTED");
      o.claimant = a.uid;
      o.deadline = new Date(Date.now() + 120000);
      o.state = "IN_REVIEW";
      break;
    case "approve":
      state("IN_REVIEW");
      check(
        await one(
          "select 1 from quote_consents where order_id=$1 and quote=$2 and digest=$3",
          id,
          d.quoteId,
          consentDigest(),
        ),
        "CONSENT_REQUIRED",
      );
      for (const i of d.items.sort(sort)) {
        check(
          Number(
            (
              await one(
                "select price from products where sku=$1 for share",
                i.skuId,
              )
            ).price,
          ) === i.pricePaise,
          "REPRICE_REQUIRED",
        );
        if(!b.bagIds&&!b.childBags)await move(l, i.skuId, 0, i.quantity, source);
      }
      check(!b.childBags||(!b.bagIds&&d.childGroups),"BAG_COUNT");
      if(b.bagIds||b.childBags)await reserveGuestBags(db,o,b.bagIds??b.childBags,source);
      o.state = "APPROVED";
      o.deadline = new Date(Date.now() + 900000);
      break;
    case "tender":
      state("APPROVED");
      d.cashDue = true;
      break;
    case "cash":
      state("APPROVED");
      check(
        a.shift && d.cashDue && b.amountPaise >= d.totalPaise,
        "CASH_REQUIRED",
      );
      o.cashier = a.uid;
      o.shift = a.shift;
      d.cashDue = false;
      d.changePaise = b.amountPaise - d.totalPaise;
      d.receiptId = uuid();
      await all(
        "insert into receipts(id,intent,loc,uid,shift,amount,tender) values($1,$2,$3,$4,$5,$6,$7)",
        d.receiptId,
        id,
        l,
        a.uid,
        a.shift,
        d.totalPaise,
        b.amountPaise,
      );
      await all(
        "insert into receipt_tenders(receipt,seq,kind,amount) values($1,1,'CASH',$2)",
        d.receiptId,
        b.amountPaise,
      );
      await post(l, id, "Cash", "Advances", d.totalPaise);
      o.state = "FUNDED";
      o.deadline = null;
      break;
    case "pack":
      state("FUNDED");
      check(!d.packed);
      d.packed = true;
      break;
    case "proof":
      state("FUNDED", "PART_RELEASED");
      proof = secret().slice(0, 10);
      o.proof = digest(id + proof);
      break;
    case "handover": {
      state("FUNDED", "PART_RELEASED");
      check(d.packed && o.cashier !== a.uid, "PACK_REQUIRED");
      check(o.proof === digest(id + b.proof), "PROOF_INVALID", 403);
      const pending=remainingItems(d);
      let items=pending.filter((i:any)=>b.skuIds.includes(i.skuId));
      let seals:string[]=d.seals??[],loose=seals.length?[]:items;
      let selectedChildren:number[]=[];
      if(b.childNumber||d.collectedChildren||d.childBags||d.refundedChildren){
        check(d.childGroups&&(!d.seals||d.childBags)&&(!d.items.some((x:any)=>x.released)||d.collectedChildren),"CHILD_SELECTION_UNAVAILABLE");
        const children=outstandingChildren(d);
        check(!b.childNumber||children.includes(b.childNumber),"ALREADY_RELEASED");
        const selected=b.childNumber?[b.childNumber]:children;
        selectedChildren=selected;
        const selectedItems=b.childNumber?d.childGroups[b.childNumber-1].items:pending;
        check(b.skuIds.length===selectedItems.length&&selectedItems.every((x:any)=>b.skuIds.includes(x.skuId)),"SELECT_COMPLETE_CHILD");
        items=selectedItems.map((x:any)=>({...x}));
        seals=selected.map((n:number)=>d.childBags?.[n-1]).filter(Boolean);
        loose=looseChildren(d,selected);
        d.collectedChildren=[...(d.collectedChildren??[]),...selected];
      }else{
        check(items.length===b.skuIds.length,"ALREADY_RELEASED");
        if(seals.length)check(items.length===d.items.length,"SCAN_ALL_SEALS");
        // An unnumbered first issue must cover every sibling. Older partial
        // orders without child records can still finish by outstanding title.
        if (d.childGroups && o.state === "FUNDED")
          check(items.length === pending.length, "SELECT_COMPLETE_CHILD");
      }
      if(seals.length)check(JSON.stringify(seals)===JSON.stringify(b.bagIds),"SCAN_ALL_SEALS");
      else check(!b.bagIds,"UNEXPECTED_BAGS");
      const event = await one("select * from events where id=$1", l);
      if (!d.invoiceNumber) {
        d.invoiceId = uuid();
        d.invoiceNumber = (
          await one(
            "insert into invoices(id,intent,loc,uid,shift,total,items) values($1,$2,$3,$4,$5,$6,$7) returning number",
            d.invoiceId,
            id,
            l,
            o.cashier,
            o.shift,
            d.totalPaise,
            JSON.stringify(d.items),
          )
        ).number;
        await post(l, id, "Expense", "Accrued", Number(event.expense));
      }
      for(const n of selectedChildren)await all("insert into child_handovers(order_id,child_number,invoice,detail,seal,actor,source) values($1,$2,$3,$4,$5,$6,$7)",id,n,d.invoiceId,d.childGroups[n-1],d.childBags?.[n-1]??null,a.uid,source);
      for(const seal of [...seals].sort()){
        const bag=await one("update bags set consumed=$3 where id=$1 and loc=$2 and consumed is null returning items",seal,l,d.invoiceId);
        check(bag,"BAG_CONFLICT");
        for(const i of bag.items.sort(sort))await move(l+"#"+seal,i.skuId,-i.quantity,-i.quantity,source);
      }
      for(const line of loose.sort(sort))await move(l,line.skuId,-line.quantity,-line.quantity,source);
      const historical:any[]=[];
      let cost = 0;
      for (const i of items.sort(sort)) {
        const line=d.items.find((x:any)=>x.skuId===i.skuId);
        check(line&&!line.released&&line.pricePaise===i.pricePaise&&line.quantity>=(line.issuedQuantity??0)+(line.refundedQuantity??0)+i.quantity,"ALREADY_RELEASED");
        const p = await one("select cost from products where sku=$1 for share", i.skuId);
        check(p.cost != null, "COST_MISSING");
        cost += Number(p.cost) * i.quantity;
        historical.push({sku:i.skuId,units:i.quantity,cost:p.cost,edition:i.edition});
        line.issuedQuantity=(line.issuedQuantity??0)+i.quantity;
        if(line.issuedQuantity===line.quantity)line.released=true;
      }
      await recordCosts(db,d.invoiceId,source,historical,"GUEST");
      await post(l, source, "Advances", "Sales", total(items));
      await post(l, source, "COGS", "Inventory", cost);
      await commission(db,l,d.invoiceId,source,items);
      o.state = remainingItems(d).length===0
        ? "CLOSED"
        : "PART_RELEASED";
      o.proof = null;
      d.lastReleaseAt = new Date();
      break;
    }
    default:
      check(false, "NOT_FOUND", 404);
  }
  const updated = await one(
    "update orders set detail=$2,version=version+1,state=$3,deadline=$4,claimant=$5,proof=$6,cashier=$7,shift=$8 where id=$1 returning *",
    id,
    o.detail,
    o.state,
    o.deadline,
    o.claimant,
    o.proof,
    o.cashier,
    o.shift,
  );
  return { ...view(updated), proof };
}
