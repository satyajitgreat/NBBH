import {orderStatement} from "./orderStatement.js";
import { reserveCardReference } from "./cardEvidence.js";
import {recordCount,clearHandovers} from "./custody.js";

import {commission} from "./accounting.js";
import {availableBag,queuePacking} from "./samples.js";
import { reserve } from "./pickup.js";
import { checkReturnableSet, counterRule, priceSaleSet } from "./setPricing.js";
import { canSettleCash, countableCash } from "../../packages/cash.js";
import { priceCounter } from "../../packages/discount.js";
import { type DB, check, uuid, sort } from "./core.js";
import { aliasKey, compactScanMatch, numericScan, validISBN, lockCatalogue } from "./catalogue.js";
// Call only after acquiring the intent lock. A single statement keeps draft,
 // latest quote and posting status on the same committed snapshot.
async function cartState(db:DB,intent:string){
 return db.one(`select q.*,to_jsonb(d) draft,exists(select from invoices where intent=$1) posted
   from (values($1::text)) as k(intent)
   left join lateral (select * from quotes where intent=k.intent order by version desc limit 1) q on true
   left join counter_drafts d on d.intent=k.intent`,intent);
}
// Only call with bags already checked for membership at this counter.
// The same title can be sold loose and from several distinct sealed bags.
type QuoteGroup = { bagId?: string; items: { skuId: string }[] };
async function quoteStock(db: DB, location: string, groups: QuoteGroup[]) {
  const stockLocation = (g: QuoteGroup) => g.bagId ? location + "#" + g.bagId : location;
  const locations: string[] = [], skus: string[] = [];
  for (const group of groups) {
    for (const { skuId } of group.items) {
      locations.push(stockLocation(group));
      skus.push(skuId);
    }
  }
  const rows = await db.all(
    `with requested as (
       select distinct loc,sku from unnest($1::text[], $2::text[]) as lines(loc,sku)
     )
     select r.loc, r.sku, p.title, p.price::int "pricePaise",
            coalesce(s.units-s.held,0) available, p.cost is not null as costed
       from requested r join products p on p.sku=r.sku
       left join stock s on s.sku=r.sku and s.loc=r.loc`,
    locations, skus,
  );
  const key = (loc: string, sku: string) => JSON.stringify([loc, sku]);
  const stock = new Map(rows.map(row => [key(row.loc, row.sku), row]));
  return (group: QuoteGroup, sku: string) => stock.get(key(stockLocation(group), sku));
}

export async function sales(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
  key: string,
  q: any,
  // Only the internal exchange command supplies a posted return credit.
  exchangeCreditPaise?: number,
) {
  const { one, all, move, post } = db,
    l = a.loc;
  if (q.locationId) check(q.locationId === l, "FORBIDDEN", 403);
  // These identifiers are database UUIDs. Cart intents, SKUs and commands are opaque text.
  if (["closeShift","reviewEdition","decideCounterDiscount","pdf","invoice"].includes(op))
    id = id.toLowerCase();
  switch (op) {
    case "openShift": {
      check(b.locationId === l && b.deviceId === a.device, "FORBIDDEN", 403);
      check(!a.shift, "SHIFT_OPEN");
      const shiftId = uuid();
      await all(
        "insert into shifts(id,uid,loc,opening) values($1,$2,$3,$4)",
        shiftId,
        a.uid,
        l,
        b.openingCashPaise,
      );
      return { id: shiftId, shiftId, activeShiftId: shiftId, version: 1 };
    }
    case "closeShift":
      check(v === 1, "STALE_VERSION", 412);
      check(a.shift === id, "FORBIDDEN", 403);
      check(!(await one("select 1 from counter_drafts d where shift=$1 and not cancelled and not exists(select from invoices i where i.intent=d.intent)",id)),"HELD_CART_PENDING");
      check(!(await one("select 1 from pending_pickup_refunds where paying_shift=$1",id)),"REFUND_UNDER_REVIEW");
      check(!(await one("select 1 from return_drawers where refund_shift=$1 and approved is null and expires>now()",id)),"REFUND_UNDER_REVIEW");
      check(!(await one("select 1 from offline_grants where shift=$1 and state<>'CLOSED'",id)),"OFFLINE_RECONCILIATION_REQUIRED");
      await clearHandovers(db,id);
      await recordCount(db,id,a.uid,1,b.pieces,"First count",b.countPaise);
      await all(
        "update shifts set counted=$2,closed=now() where id=$1",
        id,
        b.countPaise,
      );
      return { version: 2, state: "COUNTED" };
    case "aliases":
      return {items:await all('select id,sku "skuId",label,kind,1 version from catalogue_aliases where loc=$1 and retired_by is null order by created desc',l)};
    case "retireAlias":
      check(v===1 && await one("update catalogue_aliases set retired_by=$3 where id=$1 and loc=$2 and retired_by is null returning id",id,l,a.uid),"STALE_VERSION",412);
      return {id,retired:true};
    case "addAlias": {
      await lockCatalogue(db);
      const lookup=aliasKey(b.label);
      check(lookup.length>=2&&!/[\u0000-\u001f]/u.test(b.label),"INVALID_NAME",422);
      check(b.kind!=="ISBN"||validISBN(lookup),"INVALID_ISBN",422);
      check(await one("select 1 from products where sku=$1",b.skuId),"UNKNOWN_PRODUCT",422);
      check(!(await one(`select 1 from products p where upper(p.sku)=upper($1)
        or upper(p.barcode)=upper($1) or ${compactScanMatch}`,
        lookup,numericScan(lookup)?[lookup]:[])),"RESERVED_CODE");
      return one("insert into catalogue_aliases(loc,sku,label,lookup,kind,author) values($1,$2,$3,$4,$5,$6) returning id,1 version",l,b.skuId,b.label,lookup,b.kind,a.uid);
    }
    case "counterDiscounts":
      return {
        items: await all(
          `select l.loc "locationId", p.id as previous, p.kind, coalesce(p.value,0)::float8 value,
            coalesce(p.minimum_paise,0)::float8 "minimumPaise", d.id "draftId", d.kind "draftKind",
            d.value::float8 "draftValue", d.minimum_paise::float8 "draftMinimumPaise", d.reason, d.creator
           from (select distinct loc from users where role<>'GUEST' union select loc from counter_discounts) l
           left join lateral (select * from counter_discounts where loc=l.loc and approved order by decided desc limit 1) p on true
           left join counter_discounts d on d.loc=l.loc and d.approved is null
           order by l.loc`,
        ),
      };
    case "proposeCounterDiscount": {
      await all(
        "select pg_advisory_xact_lock(hashtextextended($1,1))",
        "counter-discount:" + b.locationId,
      );
      check(
        await one("select 1 from users where loc=$1 and role<>'GUEST' limit 1", b.locationId),
        "UNKNOWN_LOCATION",
        422,
      );
      const prior = await one(
        "select id,kind,value,minimum_paise from counter_discounts where loc=$1 and approved order by decided desc limit 1",
        b.locationId,
      );
      check((prior?.id ?? null) === (b.previous?.toLowerCase() ?? null), "STALE_VERSION", 412);
      check(
        !prior || prior.kind !== b.kind || Number(prior.value) !== b.value || Number(prior.minimum_paise) !== b.minimumPaise,
        "UNCHANGED",
        422,
      );
      check(prior || b.value > 0, "UNCHANGED", 422);
      const draft = await one(
        "insert into counter_discounts(id,loc,kind,value,minimum_paise,reason,creator) values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing returning id,1 version",
        uuid(),
        b.locationId,
        b.kind,
        b.value,
        b.minimumPaise,
        b.reason,
        a.uid,
      );
      check(draft, "PENDING_DECISION");
      return draft;
    }
    case "decideCounterDiscount": {
      const draft = await one(
        "select loc,creator from counter_discounts where id::text=$1 and approved is null",
        id,
      );
      check(draft && v === 1, "STALE_VERSION", 412);
      check(draft.creator !== a.uid, "INDEPENDENT_REVIEW", 403);
      await all(
        "select pg_advisory_xact_lock(hashtextextended($1,1))",
        "counter-discount:" + draft.loc,
      );
      const decision = await one(
        "update counter_discounts set reviewer=$2,approved=$3,decided=clock_timestamp() where id=$1 and approved is null returning id,approved,2 version",
        id,
        a.uid,
        b.approve,
      );
      check(decision, "STALE_VERSION", 412);
      return decision;
    }
    case "products": {
      check(
        typeof (q.q ?? "") === "string" &&
          (q.q ?? "").length < 200 &&
          typeof (q.cursor ?? "0") === "string" &&
          /^\d{1,7}$/.test(q.cursor ?? "0"),
        "INVALID_QUERY",
        422,
      );
      const term = (q.q ?? "").trim();
      const name = aliasKey(term);
      // Keep exact scans intact. Also try collapsed whitespace for pasted titles.
      const words = term.replace(/\s+/gu, " ");
      const args = [l, term, Number(q.cursor ?? 0), name, words === term ? null : words];
      if (term) {
        const exact = await all(
          `select p.sku "skuId",title,price::int "pricePaise",coalesce(units-held,0) available,barcode from products p left join stock s on p.sku=s.sku and loc=$1 where upper(p.sku)=upper($2) or barcode=$2 order by p.sku`,
          l,
          term,
        );
        if (exact.length) return { items: Number(q.cursor) ? [] : exact, nextCursor: null };
        const compact = name;
        if (validISBN(compact)) {
          const books = await all(
            `select p.sku "skuId",title,price::int "pricePaise",coalesce(units-held,0) available,barcode
             from products p left join stock s on p.sku=s.sku and loc=$1
             where ${compactScanMatch} order by p.sku limit 51`, l, [compact]);
          if (books.length) return {items:Number(q.cursor)?[]:books,nextCursor:null};
        }
        const alias=await one(`select p.sku "skuId",title,price::int "pricePaise",coalesce(units-held,0) available,barcode
          from catalogue_aliases a join products p on a.sku=p.sku left join stock s on s.sku=p.sku and s.loc=a.loc
          where a.loc=$1 and a.lookup=$2 and retired_by is null`,l,name);
        if(alias)return {items:Number(q.cursor)?[]:[alias],nextCursor:null};
      }
      // Both pages and the fallback must agree on what counts as a literal match.
      const literal = `strpos(lower(p.title),lower($2))>0
        or ($5::text is not null and strpos(lower(p.title),lower($5))>0)
        or strpos(lower(p.sku),lower($2))>0 or p.barcode=$2
        or p.sku in (select sku from catalogue_aliases where loc=$1 and retired_by is null
          and strpos(lookup,$4)>0 and $4<>'')`;
      let items = await all(
        `select p.sku "skuId",title,price::int "pricePaise",coalesce(units-held,0) available,barcode
         from products p left join stock s on p.sku=s.sku and loc=$1
         where (${literal})
         order by coalesce(units-held,0) desc,length(p.sku),p.sku limit 51 offset $3`,
        ...args,
      );
      if (!items.length && /^[\p{L}\p{M} .'-]{5,80}$/u.test(name) && /\p{L}/u.test(name)) {
        items = await all(
          `with needle as (select title_grams($4) grams),
           candidates as (
             select sku,search_grams grams from products
               where search_grams && title_grams($4)
             union all
             select sku,title_grams(lookup) from catalogue_aliases
               where loc=$1 and retired_by is null and kind='NAME'
                 and title_grams(lookup) && title_grams($4)
           ), scored as materialized (
             select sku, max(2.0 * (select count(*) from unnest(c.grams) g where g=any(n.grams))
                 / (cardinality(c.grams)+cardinality(n.grams))) score
             from candidates c cross join needle n group by sku
           )
           select p.sku "skuId",p.title,p.price::int "pricePaise",coalesce(units-held,0) available,p.barcode,true suggestion
           from scored join products p using(sku) left join stock s on p.sku=s.sku and loc=$1
           where score>=0.45 and not exists (
             select 1 from products p where ${literal})
           order by score desc,p.sku limit 51 offset $3`,
          ...args,
        );
      }
      return {
        items: items.slice(0, 50),
        nextCursor:
          items.length > 50 ? String(Number(q.cursor ?? 0) + 50) : null,
      };
    }
    case "availability": {
      check(typeof q.skuId==="string" && q.skuId.trim().length>0,"SKU_REQUIRED",422);
      const balance=await one(`select coalesce(s.units,0) usable,coalesce(s.held,0) committed,
        coalesce(s.units-s.held,0) available,now() "asOf",coalesce(s.xmin::text,'0') version
        from products p left join stock s on s.sku=p.sku and s.loc=$1 where p.sku=$2`,l,q.skuId);
      check(balance,"PRODUCT_NOT_FOUND",404);
      return balance;
    }
    case "receive": {
      // Serialize the open-order check with signPurchase at the same site.
      await all("select pg_advisory_xact_lock(hashtextextended($1,1))", l);
      b.reference = b.reference.toUpperCase();
      check(
        !(await one(
          "select 1 from procurement where sku=$1 and destination=$2 and approver is not null and cancelled_at is null and received<quantity",
          b.skuId,
          l,
        )),
        "USE_PURCHASE_RECEIPT",
      );
      const p = await one("select cost from products where sku=$1", b.skuId);
      check(p?.cost != null, "COST_MISSING");
      await move(l, b.skuId, b.quantity, 0, "GR:" + b.reference);
      await post(
        l,
        "GR:" + l + ":" + b.reference + ":" + b.skuId,
        "Inventory",
        "GoodsClearing",
        b.quantity * Number(p.cost),
      );
      return b;
    }
    case "revisePlan":
    case "supplyPlan": {
      check(/^[1-9]\d{0,17}$/.test(id),"INVALID_DRAFT",422);
      if(op==="revisePlan"){
        await all("select pg_advisory_xact_lock(87002)");
        await all("select p.loc from policy p join shortages s using(loc,sku) where s.id=$1 and p.loc=$2 for update of p",id,l);
      }
      const plan=await one(
        `select s.id,p.loc "locationId",p.sku "skuId",p.target,p.pack,p.inbound,
           p.needed_by "neededBy",p.minimum_order minimum,p.plan_version version,
           s.plan_version<>p.plan_version pending,p.seasonal,p.threshold,p.source,p.lead_days "leadDays"
         from shortages s join effective_policy p using(loc,sku)
         where s.id=$1 and p.loc=$2`,id,l);
      check(plan,"NOT_FOUND",404);
      if(op==="revisePlan"){
        check(!plan.seasonal,"SEASONAL_RULE_ACTIVE");
        check(plan.version===v,"STALE_VERSION",412);
        check(!b.neededBy || Date.parse(b.neededBy)>Date.now(),"DEADLINE_PASSED",422);
        const updated=await one(
          `update policy set origin='BASE',target=$3,pack=$4,minimum_order=$5,needed_by=$6,plan_version=plan_version+1
           where loc=$1 and sku=$2 returning plan_version version`,
          l,plan.skuId,b.target,b.pack,b.minimum,b.neededBy);
        await all(`insert into plan_changes(draft,version,actor,reason,prior,settings)
                   values($1,$2,$3,$4,$5,$6)`,id,updated.version,a.uid,b.reason,plan,b);
        return {id,version:updated.version};
      }
      const sources=await all(
        `select kind,reference,remaining,expected_at "expectedAt",
         case when expected_at<now() then 'OVERDUE'
              when $3::timestamptz is null then 'NO_DEADLINE'
              when expected_at>$3 then 'LATE' else 'TIMELY' end status
         from incoming_lines where destination=$1 and sku=$2 order by expected_at,kind,reference`,
        l,plan.skuId,plan.neededBy);
      const changes=await all(
        `select version,actor,reason,changed,(settings->>'target')::int target,
         (settings->>'pack')::int pack,(settings->>'minimum')::int minimum,
         (settings->>'neededBy')::timestamptz "neededBy"
         from plan_changes where draft=$1 order by version desc limit 20`,id);
      const history=await all(
        `select h.revision,s.updated,s.need,s.transfer,s.purchase,s.timely,s.uncertain
         from shortage_history h cross join lateral jsonb_populate_record(null::shortages,h.snapshot) s
         where draft=$1 order by h.revision desc limit 20`,id);
      return {...plan,sources,changes,history};
    }
    case "restock":
      return {
        items: await all(
          'select id,loc "locationId",sku "skuId",need,transfer,purchase,timely,uncertain,coalesce(waiting,0) "prepaidWaiting",revision,updated from shortages left join backorder_demand using(loc,sku) where loc=$1 order by updated desc',
          l,
        ),
        nextCursor: null,
      };
    case "observeEdition": {
      const {recipe,...evidence}=b;
      const snapshot=await one(`select x->>'title' title,x->>'edition' edition,
        (x->>'quantity')::int quantity,(x->>'pricePaise')::float8 "pricePaise"
        from recipes r cross join lateral jsonb_array_elements(r.detail->'items') x
        where r.id=$1 and x->>'skuId'=$2`,recipe,id);
      check(snapshot,"LIST_ITEM_NOT_FOUND",404);
      const differences:string[]=[];
      const same=(left:string,right:string)=>left.normalize("NFC")===right.normalize("NFC");
      if(!same(snapshot.title,b.title))differences.push("title");
      if(snapshot.quantity!==b.quantity)differences.push("quantity");
      if(snapshot.pricePaise!==b.pricePaise)differences.push("pricePaise");
      if(snapshot.edition&&!same(snapshot.edition,b.edition))differences.push("edition");
      if(!same(b.copyEdition,b.edition))differences.push("copyEdition");
      const status=differences.length?"MISMATCH":snapshot.edition?"MATCH":"INCOMPLETE";
      if(!snapshot.edition)differences.push("missingEdition");
      const observation=uuid();
      await all(`insert into edition_observations(id,recipe,sku,maker,snapshot,evidence,outcome,differences)
        values($1,$2,$3,$4,$5,$6,$7,$8)`,observation,recipe,id,a.uid,snapshot,evidence,status,differences);
      return {id:observation,status};
    }
    case "reviewEdition": {
      const row=await one("select maker,outcome from edition_observations where id::text=$1",id);
      check(row,"NOT_FOUND",404);
      check(row.maker!==a.uid,"INDEPENDENT_REVIEW",403);
      check(!b.accepted||row.outcome==="MATCH","EDITION_NOT_MATCHED");
      check(await one(`insert into edition_decisions(observation,reviewer,accepted,reason)
        values($1,$2,$3,$4) on conflict do nothing returning observation`,id,a.uid,b.accepted,b.reason),"ALREADY_REVIEWED");
      return {id,status:b.accepted?"VERIFIED":"DECLINED"};
    }
    case "editionChecks": {
      const {cursor=null,skuId=null,scope="pending"}=q;
      check(cursor===null||(typeof cursor==="string"&&/^[1-9][0-9]{0,17}$/.test(cursor)),"INVALID_CURSOR",422);
      check((skuId===null||typeof skuId==="string"&&/^[\w.-]{1,100}$/.test(skuId))&&
        (scope==="pending"||scope==="all"),"INVALID_FILTER",422);
      const rows=await all(`select o.*,d.reviewer,d.accepted,d.reason,d.decided
        from edition_observations o left join edition_decisions d on d.observation=o.id
        where ($1::bigint is null or o.seq<$1) and ($2::text is null or o.sku=$2)
        and ($3='all' or d.observation is null) order by o.seq desc limit 51`,cursor,skuId,scope);
      return {items:rows.slice(0,50),nextCursor:rows.length>50?rows[49].seq:null};
    }
    case "editionHistory": {
      check(await one("select 1 from products where sku=$1",id),"UNKNOWN_SKU",404);
      const cursor=q.cursor??null;
      check(cursor===null || (typeof cursor==="string" && cursor.length>0 && cursor.length<=256),"INVALID_CURSOR",422);
      // Published snapshots only. Never infer the edition of existing stock
      // from a newer list or group different schools by title alone.
      const rows=await all(`select r.id recipe,r.event,
        coalesce((r.detail->>'recipeVersion')::int,1) as version,
        r.detail->>'academicYear' as year,r.detail->>'classLabel' grade,r.detail->>'section' as section,
        r.detail->>'language2' "language2",r.detail->>'language3' "language3",
        approved.decided published,changed.decided replaced,
        x->>'title' title,x->>'edition' edition,(x->>'quantity')::int quantity,(x->>'pricePaise')::bigint::float8 "pricePaise",
        rr.successor,y->>'edition' "nextEdition",(y->>'pricePaise')::bigint::float8 "nextPricePaise",
        (y->>'quantity')::int "nextQuantity"
        from recipes r cross join lateral jsonb_array_elements(r.detail->'items') x
        left join curriculum_decisions approved on approved.draft::text=r.id and approved.approved
        left join recipe_replacements rr on rr.previous=r.id
        left join recipes n on n.id=rr.successor
        left join curriculum_decisions changed on changed.draft::text=n.id and changed.approved
        left join lateral jsonb_array_elements(n.detail->'items') y on y->>'skuId'=$1
        where x->>'skuId'=$1 and ($2::text is null or r.id collate "C">$2)
        order by r.id collate "C" limit 51`,id,cursor);
      return {skuId:id,items:rows.slice(0,50),nextCursor:rows.length>50?rows[49].recipe:null};
    }
    case "stockHistory": {
      const product=await one('select sku "skuId",title from products where sku=$1',id);
      check(product,"UNKNOWN_SKU",404);
      const cursor=q.cursor??null;
      check(cursor===null||(typeof cursor==="string"&&/^[1-9][0-9]{0,18}$/.test(cursor)
        &&BigInt(cursor)<=9223372036854775807n),"INVALID_CURSOR",422);
      const balances=await all(`with ledger as (
        select loc,sum(units)::int rebuilt,sum(held)::int reserved from moves where sku=$1 group by loc
      ), actual as (select loc,units,held from stock where sku=$1)
      select loc,coalesce(units,0) units,coalesce(held,0) held,coalesce(units-held,0) free,
        coalesce(rebuilt,0) rebuilt,coalesce(reserved,0) "rebuiltHeld",
        case when loc like 'transit:%' or loc like 'sealed:%' then 'Transfer'
             when loc like 'publisher:%' then 'Publisher return'
      when loc like 'replacement:%' then 'Replacement inspection'
      when loc like 'shortage:%' then 'Missing under investigation'
      when loc like 'quarantine:%' then 'Return quarantine'
             when loc like 'inspection:%' or loc like '%#inspection' then 'Inspection'
             when strpos(loc,'#')>0 then 'Bag' else 'Loose' end condition
      from actual full join ledger using(loc) order by loc`,id);
      const rows=await all(`select id::text position,loc,units,held,source,at from moves
        where sku=$1 and ($2::bigint is null or id<$2) order by id desc limit 51`,id,cursor);
      return {...product,balances,movements:rows.slice(0,50),nextCursor:rows.length>50?rows[49].position:null};
    }
    case "seal": {
      await one("select id from events where id=$1 for share",l);
      check(b.bagId.toLowerCase()!=="inspection","RESERVED_BAG_ID",422);
      const r = await one(
        "select detail from published_recipes where id=$1 and event=$2",
        b.recipeId,
        l,
      );
      check(r, "INVALID_RECIPE");
      for (const i of r.detail.items.sort(sort)) {
        await move(l, i.skuId, -i.quantity, 0, "seal:" + b.bagId);
        await move(
          l + "#" + b.bagId,
          i.skuId,
          i.quantity,
          0,
          "seal:" + b.bagId,
        );
      }
      await all(
        "insert into bags values($1,$2,$3,$4)",
        b.bagId,
        l,
        b.recipeId,
        JSON.stringify(r.detail.items),
      );
      await all("insert into packing_history(bag,action,actor,reason) values($1,'PACK',$2,'Single bag')",b.bagId,a.uid);
      await queuePacking(db,l,a.uid,[b.bagId]);
      return b;
    }
    case "bag": {
      const r = await one(
        'select id,recipe "recipeId",items,consumed is not null as used from bags where id=$1 and loc=$2',
        id,
        l,
      );
      check(r, "NOT_FOUND", 404);
      check(!await one("select from blocked_seals where bag=$1",id),"SAMPLE_PENDING");
      return r;
    }
    case "heldCarts": {
      const items=await all(`select d.intent id,d.revision version,d.detail from counter_drafts d
        where d.shift=$1 and d.device=$2 and not cancelled and not exists(select from invoices i where i.intent=d.intent)
        order by d.intent`,a.shift,a.device);
      return {items:items.map(({id,version,detail})=>({id,version,...detail}))};
    }
    case "cancelCart": {
      check(a.shift===b.shiftId.toLowerCase(),"SHIFT_REQUIRED",403);
      await all("select pg_advisory_xact_lock(hashtextextended($1,1))",id);
      check(await one(`update counter_drafts d set cancelled=true where intent=$1 and shift=$2 and device=$3
        and revision=$4 and not cancelled and not exists(select from invoices i where i.intent=d.intent) returning intent`,
        id,a.shift,a.device,v),"STALE_VERSION",412);
      return {id,cancelled:true};
    }
    case "holdCart":
    case "quote": {
      const groupIds=b.groups.map((g:any)=>g.groupId);
      const bagIds=b.groups.map((g:any)=>g.bagId).filter(Boolean);
      check(new Set(groupIds).size===groupIds.length,"DUPLICATE_GROUP",422);
      check(new Set(bagIds).size===bagIds.length,"DUPLICATE_BAG",422);
      const looseDemand=new Map<string,number>();
      check(a.shift === b.shiftId.toLowerCase(), "SHIFT_REQUIRED", 403);
      await all(
        "select pg_advisory_xact_lock(hashtextextended($1,1))",
        b.saleIntentId,
      );
      const snapshot=await cartState(db,b.saleIntentId),old=snapshot.id?snapshot:null;
      check(
        !old || (old.uid === a.uid && old.version < b.cartRevision),
        "STALE_VERSION",
        412,
      );
      const draft=snapshot.draft;
      check(!draft || (!draft.cancelled && draft.shift===a.shift && draft.device===a.device &&
        draft.revision+1===b.cartRevision),"STALE_VERSION",412);
      check(!snapshot.posted,"ALREADY_POSTED");
      if(op==="holdCart" || draft){
        check(!old || old.shift===a.shift,"SHIFT_REQUIRED",403);
        if(!draft) check((await one("select count(*)::int n from counter_drafts d where shift=$1 and not cancelled and not exists(select from invoices i where i.intent=d.intent)",a.shift)).n<20,"CART_LIMIT");
        const skus=b.groups.flatMap((g:any)=>g.items.map((i:any)=>i.skuId));
        const products=new Map((await all(`select p.sku,title,price::int "pricePaise",coalesce(units-held,0) available
          from products p left join stock s on p.sku=s.sku and loc=$1 where p.sku=any($2)`,l,skus)).map(p=>[p.sku,p]));
        const groups=[];
        for(const group of b.groups){
          const bag=group.bagId && await one("select recipe from bags where loc=$1 and id=$2",l,group.bagId);
          check(!group.bagId || bag,"BAG_CONFLICT");
          groups.push({...group,recipeId:bag?.recipe,items:group.items.map((i:any)=>{
            check(products.has(i.skuId),"UNKNOWN_PRODUCT",422);
            return {...products.get(i.skuId),...i};
          })});
        }
        await all(`insert into counter_drafts(intent,shift,device,revision,detail) values($1,$2,$3,$4,$5)
          on conflict(intent) do update set detail=excluded.detail,revision=excluded.revision`,
          b.saleIntentId,a.shift,a.device,b.cartRevision,{groups,fulfilmentMode:b.fulfilmentMode});
        if(op==="holdCart")return {id:b.saleIntentId,version:b.cartRevision};
      }
      if (b.fulfilmentMode === "SEPARATE")
        check(
          await one(
            "select 1 from users where active and role in ('PACKER','WAREHOUSE') and loc=$1 and uid<>$2 limit 1",
            l,
            a.uid,
          ),
          "NO_PICKUP_STAFF",
        );
      // Read all prices and availability in one snapshot. Keep repeated SKUs
      // separate by line, including copies held inside different sealed bags.
      const groups = b.groups;
      for (const g of groups) {
        if (g.bagId) {
          const bag = await one(
            "select recipe,items from bags where loc=$1 and id=$2 and consumed is null",
            l,
            g.bagId,
          );
          check(
            bag &&
              bag.items.length === g.items.length &&
              bag.items.every(
                (x: any) =>
                  g.items.filter(
                    (i: any) =>
                      i.skuId === x.skuId && i.quantity === x.quantity,
                  ).length === 1,
              ),
            "BAG_CONFLICT",
          );
          check(!await one("select from blocked_seals where bag=$1",g.bagId),"SAMPLE_PENDING");
          check(!await one("select from pending_replacements where bag=$1",g.bagId),"WRONG_REPLACEMENT_ROUTE");
          g.recipeId = bag.recipe;
          for(const line of g.items){
            const item=bag.items.find((x:any)=>x.skuId===line.skuId);
            if(item.edition)Object.assign(line,{edition:item.edition,recipeVersion:item.recipeVersion});
          }
        }
      }
      const productAt = await quoteStock(db, l, groups);
      for (const g of groups) {
        for (const i of g.items) {
          if (i.disposition === "LATER")
            check(
              !g.bagId && b.fulfilmentMode === "SEPARATE",
              "BACKORDER_REQUIRES_LOOSE_PICKUP",
              422,
            );
          const p = productAt(g, i.skuId);
          check(p, "UNKNOWN_SKU", 422);
          check(p.costed, "COST_MISSING", 422);
          i.title = p.title;
          i.pricePaise = p.pricePaise;
          i.available = p.available;
          if (i.disposition === "HAND_OVER") {
            const need=i.quantity+(g.bagId ? 0 : looseDemand.get(i.skuId) ?? 0);
            check(i.available >= need, "STOCK_CONFLICT");
            if (!g.bagId) looseDemand.set(i.skuId,need);
          }
        }
        if (g.bagId) {
          const rule = await one(
            "select id,rate_bps from set_prices where recipe=$1 and exists(select from recipes where id=$1 and event=$2) and approved order by decided desc limit 1",
            g.recipeId,l,
          );
          g.pricing = {
            ruleId: rule?.id ?? null,
            ...priceSaleSet(g.items, rule?.rate_bps ?? 0),
          };
        }
      }
      const rule = await counterRule(db, l);
      const counter = rule
        ? priceCounter(
            groups.filter((g: any) => !g.bagId).flatMap((g: any) => g.items),
            rule,
          )
        : null;
      const totalPaise = groups.reduce(
        (s: number, g: any) =>
          s +
          (g.pricing
            ? g.pricing.netPaise
            : g.items
                .filter((i: any) => i.disposition !== "EXCLUDE")
                .reduce(
                  (n: number, i: any) => n + (i.netPaise ?? i.pricePaise * i.quantity),
                  0,
                )),
        0,
      );
      check(totalPaise > 0 && totalPaise <= 1e12, "INVALID_TOTAL", 422);
      const result = {
        fulfilmentMode: b.fulfilmentMode,
        quoteId: uuid(),
        version: b.cartRevision,
        totalPaise,
        groups,
        ...(counter ? { counterDiscount: counter } : {}),
        expiresAt: new Date(Date.now() + 300000),
        currency: "INR",
        discounts: groups
          .filter((g: any) => g.pricing?.discountPaise)
          .map((g: any) => ({
            bagId: g.bagId,
            amountPaise: g.pricing.discountPaise,
          })),
        warnings: groups.flatMap((g: any) =>
          g.items
            .filter((i: any) => i.disposition === "LATER")
            .map(
              (i: any) =>
                i.skuId +
                " · Prepaid backorder · " +
                i.quantity +
                " ordered, " +
                i.available +
                " currently available. No promised arrival date.",
            ),
        ),
      };
      await all(
        "insert into quotes values($1,$2,$3,$4,$5,$6,$7)",
        result.quoteId,
        a.uid,
        a.shift,
        b.saleIntentId,
        b.cartRevision,
        result,
        result.expiresAt,
      );
      return result;
    }
    case "checkout": {
      check(a.shift === b.shiftId.toLowerCase(), "SHIFT_REQUIRED", 403);
      await all(
        "select pg_advisory_xact_lock(hashtextextended($1,1))",
        b.saleIntentId,
      );
      const r=await cartState(db,b.saleIntentId);
      check(!r.posted,"ALREADY_POSTED");
      check(r.id && r.uid===a.uid && r.shift===a.shift,"FORBIDDEN",403);
      const draft=r.draft;
      check(!draft||(!draft.cancelled && draft.device===a.device && draft.revision===v),"STALE_VERSION",412);
      check(r.id === b.quoteId.toLowerCase() && r.version === v, "STALE_VERSION", 412);
      check(r.expires > Date.now(), "QUOTE_EXPIRED");
      const { groups, totalPaise } = r.detail,
        invoiceId = uuid(),
        receiptId = uuid();
      // Keep an approved discount stable until the receipt commits.
      await all("select pg_advisory_xact_lock_shared(hashtextextended($1,1))", "counter-discount:" + l);
      const activeRule = await counterRule(db, l);
      check(
        (activeRule?.id ?? null) === (r.detail.counterDiscount?.ruleId ?? null),
        "QUOTE_CHANGED",
      );
      const tenders = b.tenders;
      check(
        new Set(tenders.map((t: any) => t.kind)).size === tenders.length,
        "DUPLICATE_TENDER",
        422,
      );
      const cash = tenders.find((t: any) => t.kind === "CASH")?.amountPaise ?? 0,
        card = tenders.find((t: any) => t.kind === "CARD")?.amountPaise ?? 0,
        tender = cash + card;
      check(card <= totalPaise, "CARD_OVER_TOTAL", 422);
      check(!cash || card < totalPaise, "INVALID_TENDER", 422);
      check(tender >= totalPaise, "CASH_REQUIRED", 422);
      if (exchangeCreditPaise === undefined) {
        check(canSettleCash(totalPaise - card, cash), "CASH_DENOMINATION", 422);
      } else {
        // Both invoice legs post in full. Only the net crosses the drawer.
        check(!card && cash === totalPaise && countableCash(Math.abs(totalPaise - exchangeCreditPaise)),
          "CASH_DENOMINATION", 422);
      }
      if(card)await reserveCardReference(db,tenders.find((t:any)=>t.kind==="CARD").reference,true);
      const separate = r.detail.fulfilmentMode === "SEPARATE";
      check(
        separate ? b.reservationConfirmed : b.handoverConfirmed,
        "MODE_MISMATCH",
        422,
      );
      if (separate)
        check(
          await one(
            "select uid from users where active and role in ('PACKER','WAREHOUSE') and loc=$1 and uid<>$2 limit 1 for share",
            l,
            a.uid,
          ),
          "NO_PICKUP_STAFF",
        );
      const deferred = groups.some((g: any) =>
        g.items.some((i: any) => i.disposition === "LATER"),
      );
      check(!deferred || b.backorderConfirmed, "CONFIRM_BACKORDER", 422);
      const holds: {
        backorder: boolean;
        loc: string;
        sku: string;
        units: number;
        unitCost: number;
      }[] = [];
      const delta = new Map<string, number>();
      const historical:any[]=[];
      const products=new Map((await all("select sku,price,cost from products where sku=any($1) order by sku for share",groups.flatMap((g:any)=>g.items.map((i:any)=>i.skuId)))).map(p=>[p.sku,p]));
      let cost = 0;
      for (const g of [...groups].sort((x, y) =>
        String(x.bagId).localeCompare(String(y.bagId)),
      )) {
        if (g.bagId) {
          await availableBag(db,g.bagId,l);
          check(g.pricing, "QUOTE_CHANGED");
          checkReturnableSet(g.items);
          await one("select id from recipes where id=$1 for share", g.recipeId);
          const active = await one(
            "select id from set_prices where recipe=$1 and exists(select from recipes where id=$1 and event=$2) and approved order by decided desc limit 1",
            g.recipeId,l,
          );
          check((active?.id ?? null) === g.pricing.ruleId, "QUOTE_CHANGED");
        }
        if (g.bagId)
          check(
            await one(
              "update bags set consumed=$3 where loc=$1 and id=$2 and consumed is null returning id",
              l,
              g.bagId,
              invoiceId,
            ),
            "BAG_CONFLICT",
          );
        for (const i of g.items.sort(sort)) {
          const p=products.get(i.skuId);
          check(p,"UNKNOWN_SKU",422);
          check(
            p.cost != null && Number(p.price) === i.pricePaise,
            "QUOTE_CHANGED",
          );
          const included = i.disposition !== "EXCLUDE";
          if (included) cost += Number(p.cost) * i.quantity;
          if(included&&!separate)historical.push({sku:i.skuId,units:i.quantity,cost:p.cost,edition:i.edition});
          if (separate && included) {
            i.pickupLine = holds.length + 1;
            holds.push({
              backorder: i.disposition === "LATER",
              unitCost: Number(p.cost),
              loc: g.bagId ? l + "#" + g.bagId : l,
              sku: i.skuId,
              units: i.quantity,
            });
            continue;
          }
          if (g.bagId)
            await move(l + "#" + g.bagId, i.skuId, -i.quantity, 0, invoiceId);
          delta.set(
            i.skuId,
            (delta.get(i.skuId) ?? 0) +
              (Number(!!g.bagId) - Number(included)) * i.quantity,
          );
        }
      }
      for (const [sku, n] of [...delta].sort())
        if (n) await move(l, sku, n, 0, invoiceId);
      // Keep the inserted identifiers tied together. This shortens the time
      // other tills wait for the same title while retaining one transaction.
      const invoiceNumber=(await one(`with issued as (
          insert into invoices(id,intent,loc,uid,shift,total,items) values($1,$2,$3,$4,$5,$6,$7) returning id,number
        ), paid as (
          insert into receipts(id,intent,loc,uid,shift,amount,tender,card)
          select $8,$2,$3,$4,$5,$6,$9,$10 from issued returning id
        ), tenders as (
          insert into receipt_tenders(receipt,seq,kind,amount,reference)
          select paid.id,t.n::int,t.item->>'kind',(t.item->>'amountPaise')::bigint,
            case when t.item->>'kind'='CARD' then t.item->>'reference' end
          from paid cross join jsonb_array_elements($11::jsonb) with ordinality t(item,n) order by t.n
        ), costs as (
          insert into cost_history(invoice,source,sku,units,unit_cost,basis,edition)
          select issued.id,issued.id::text,line.sku,line.units,line.cost,'COUNTER',line.edition
          from issued cross join jsonb_to_recordset($12::jsonb) line(sku text,units int,cost bigint,edition text)
        ) select number from issued`,
        invoiceId,b.saleIntentId,l,a.uid,a.shift,totalPaise,JSON.stringify(groups),receiptId,tender,card,
        JSON.stringify(tenders),JSON.stringify(historical))).number;
      const recordedTenders: any[] = [];
      for (const t of tenders) {
        recordedTenders.push(
          t.kind === "CARD"
            ? { kind: "CARD", amountPaise: t.amountPaise, reference: t.reference }
            : { kind: "CASH", amountPaise: t.amountPaise },
        );
      }
      const proof = separate
        ? await reserve(db, invoiceId, cost, holds)
        : undefined;
      if (totalPaise - card > 0)
        await post(
          l,
          invoiceId,
          "Cash",
          separate ? "Advances" : "Sales",
          totalPaise - card,
        );
      if (card)
        await post(l, invoiceId, "Bank", separate ? "Advances" : "Sales", card);

      if (!separate) await commission(db,l,invoiceId,invoiceId,groups);
      if (!separate) await post(l, invoiceId, "COGS", "Inventory", cost);
      return {
        invoiceId,
        invoiceNumber,
        receiptId,
        groups,
        ...(r.detail.counterDiscount
          ? { counterDiscount: r.detail.counterDiscount }
          : {}),
        tenders: recordedTenders,
        paymentStatus: "PAID",
        fulfilmentStatus: separate ? "RESERVED" : "FULFILLED",
        ...(separate
          ? {
              outstandingLines: (
                await one(
                  "select items from pos_outstanding_lines where invoice=$1",
                  invoiceId,
                )
              ).items,
            }
          : {}),
        proof,
        totalPaise,
        changePaise: tender - totalPaise,
        commandId: key,
      };
    }
    case "invoice":
    case "pdf":
    case "recovery": {
      const row = await one(
        `select i.id "invoiceId",i.number "invoiceNumber",r.id "receiptId",i.items groups,i.total::bigint::float8 "totalPaise",(r.tender-r.amount)::float8 "changePaise",r.card::float8 "cardPaise",i.at "postedAt" from invoices i join receipts r using(intent) where (case $1 when 'pdf' then r.id::text when 'invoice' then i.id::text else i.intent end)=$2 and (i.uid=$3 and i.loc=$4 or $5='ADMIN')`,
        op,
        id,
        a.uid,
        l,
        a.role,
      );
      check(row, "NOT_FOUND", 404);
      const tenders = (
        await all(
          "select kind,amount::float8 \"amountPaise\",reference from receipt_tenders where receipt=$1 order by seq",
          row.receiptId,
        )
      ).map((t: any) =>
        t.reference == null
          ? { kind: t.kind, amountPaise: t.amountPaise }
          : { kind: t.kind, amountPaise: t.amountPaise, reference: t.reference },
      );
      if(op==="pdf"){
        row.exchange=await one(`select i.number original, f.amount::float8 credit,p.difference::float8 difference,
          e.tendered::float8 tendered,e.returned::float8 returned,h.reference
          from counter_replacements p join refunds f on f.id=p.request join invoices i on i.id=f.invoice
          left join exchange_tenders e on e.request=p.request left join counter_payment_proofs h on h.request=p.request
          where p.invoice=$1`,row.invoiceId);
      }
      // Family invoices use the current child handovers and paid cases.
      // The invoice's original flat lines alone do not show later pickups.
      let statement: ReturnType<typeof orderStatement> | undefined;
      if (!row.groups[0]?.items) {
        const guest = await one(
          `select o.detail->'items' items, o.state,
            (select coalesce(sum(f.amount),0)::float8
               from guest_cases c join guest_refunds f on f.case_id=c.id and f.receipt=c.receipt
              where c.order_id=o.id and c.receipt=$2::uuid) refunded
            from orders o join invoices i on i.intent=o.id::text and i.loc=o.event
            where i.id=$1 and o.detail->>'invoiceId'=i.id::text
              and o.detail->>'receiptId'=($2::uuid)::text`,
          row.invoiceId, row.receiptId,
        );
        if (guest) {
          statement = orderStatement(guest.items, guest.state, row.totalPaise, guest.refunded);
          if (op === "pdf") row.statement = statement;
        }
      }
      const balance = statement ? undefined : await one(
        "select outstanding::float8 amount,partial,complete,cancelled,c.amount::float8 refund,o.items from pickup_balances left join pos_cancellations c using(invoice) left join pos_outstanding_lines o using(invoice) where invoice=$1",
        row.invoiceId,
      );
      return {
        refundPaise: statement?.refunded ?? balance?.refund ?? 0,
        pendingPaise: statement?.awaiting ?? balance?.amount ?? 0,
        outstandingLines: balance?.items ?? [],
        ...row,
        tenders,
        paymentStatus: "PAID",
        fulfilmentStatus: balance?.cancelled
          ? "CANCELLED"
          : !row.groups[0]?.items
            ? "SEE_ORDER"
            : balance?.partial
              ? "PART_RELEASED"
              : balance && !balance.complete
                ? "RESERVED"
                : "FULFILLED",
      };
    }
    case "command": {
      const c = await one(
        "select result from commands where key=$1 and uid=$2 and role=$3 and loc=$4",
        id,
        a.uid,
        a.role,
        l,
      );
      return c
        ? { state: "SUCCEEDED", result: c.result }
        : { state: "NOT_SEEN" };
    }
    case "guestUpdates":
    case "updates": {
      const cursor = typeof q.cursor==="string" && q.cursor.length<=64 ? q.cursor : "";
      const scope = op==="guestUpdates"
        ? "exists(select 1 from orders o where o.id=e.order_id and o.owner=$1)"
        : ["REVIEWER","CASHIER","PACKER"].includes(a.role)
          ? "e.loc=$2 and (e.order_id is not null or e.actor=$1)"
          : "e.loc=$2 and e.order_id is null and e.actor=$1";
      // Anchor and rows share one MVCC snapshot. A missing or expired
      // anchor requires a fresh snapshot before saving the new checkpoint.
      const data=await one(`with visible as not materialized (
        select * from replay_events e where ${scope}
          and $2::text is not null and published>=now()-interval '7 days'
      ), anchor as (select position from visible where event_id=$3::uuid),
      page as (select position,event_id "eventId",event_id cursor,kind type,
        coalesce(order_id::text,loc) "aggregateId",coalesce(revision::bigint,position)::text revision,
        published "occurredAt" from visible where position>(select position from anchor)
        order by position limit 100)
      select not exists(select from anchor) as "resetRequired",
        coalesce((select jsonb_agg(to_jsonb(p)-'position' order by position) from page p),'[]') items,
        coalesce((select cursor from page order by position desc limit 1),
          (select event_id from visible order by position desc limit 1))::text as "nextCursor"`,
        a.uid,l??"",/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(cursor)?cursor:null);
      return data;
    }
    default:
      check(false, "NOT_FOUND", 404);
  }
}
