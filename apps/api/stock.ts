import { stockFilters } from "./stockFilters.js";
import { checkRecipeDiscount } from "./setPricing.js";
import { type DB, check, uuid } from "./core.js";
import {purchaseList,purchasing} from "./purchasing.js";
export const deskOps = new Set([
  "setPrices",
  "proposePrice",
  "decidePrice",
  "stockDesk",
  "dispatch",
  "acknowledge",
  "countStart",
  "countSubmit",
  "countReview","resolveCount",
  "purchase","purchasePdf","purchaseExcel","proposeCorrection","reviewCorrection",
  "signPurchase","closePurchaseDraft",
  "acceptGoods",
  "splitInvoice","matchInvoice",
  "eventSwitch",
  "serviceEvents",
]);
const summary = `id,reference,sku "skuId",quantity,received,quantity-received remaining,destination,expected_at "expectedAt",version`;
const shipment =
  summary +
  `,origin,sender,case when received=quantity then 'RECEIVED' when received>0 then 'PARTIAL' else 'IN_TRANSIT' end state`;
const form = 'id,loc,sku "skuId",counter,state,version,created';
export async function stockDesk(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
  fromStagedBin = false,
) {
  const { one, all, move, post } = db,
    admin = a.role === "ADMIN",
    loc = a.loc;
  if (op === "setPrices")
    return {
      items: await all(
        `select r.id, p.id as previous, coalesce(p.rate_bps,0) "rateBps", d.id "draftId", d.rate_bps "draftBps",d.reason,d.creator from recipes r left join lateral (select * from set_prices where recipe=r.id and approved order by decided desc limit 1) p on true left join set_prices d on d.recipe=r.id and d.approved is null order by r.id`,
      ),
    };
  if (op === "proposePrice") {
    check(
      await one("select id from recipes where id=$1 for update", b.recipeId),
      "UNKNOWN_RECIPE",
      422,
    );
    const prior = await one(
      "select id, rate_bps from set_prices where recipe=$1 and approved order by decided desc limit 1",
      b.recipeId,
    );
    check((prior?.id ?? null) === b.previous, "STALE_VERSION", 412);
    check((prior?.rate_bps ?? 0) !== b.rateBps, "UNCHANGED", 422);
    await checkRecipeDiscount(db, b.recipeId, b.rateBps);
    const draft = await one(
      "insert into set_prices(id,recipe,rate_bps,reason,creator) values($1,$2,$3,$4,$5) on conflict do nothing returning id,1 version",
      uuid(),
      b.recipeId,
      b.rateBps,
      b.reason,
      a.uid,
    );
    check(draft, "PENDING_DECISION");
    return draft;
  }
  if (op === "decidePrice") {
    const draft = await one(
      "select recipe,creator,rate_bps from set_prices where id::text=$1 and approved is null",
      id,
    );
    check(draft && v === 1, "STALE_VERSION", 412);
    check(draft.creator !== a.uid, "INDEPENDENT_REVIEW", 403);
    await one("select id from recipes where id=$1 for update", draft.recipe);
    if (b.approve) await checkRecipeDiscount(db, draft.recipe, draft.rate_bps);
    const decision = await one(
      "update set_prices set reviewer=$2,approved=$3,decided=clock_timestamp() where id=$1 and approved is null returning id,approved,2 version",
      id,
      a.uid,
      b.approve,
    );
    check(decision, "STALE_VERSION", 412);
    return decision;
  }
  if (op === "serviceEvents")
    return {
      items: await all(
        "select id,name,active,version from events order by name",
      ),
      nextCursor: null,
    };
  if (op === "eventSwitch") {
    if (b.active) {
      check(await one("select from events where id=$1 and version=$2 for update", id, v), "STALE_VERSION", 412);
      const school = await one("select lists,missing from school_readiness where id=$1", id);
      check(!school || (school.lists > 0 && !school.missing.length), "SCHOOL_NOT_READY");
    }
    const row = await one(
      "update events set active=$2,version=version+1 where id=$1 and version=$3 returning id,name,active,version",
      id,
      b.active,
      v,
    );
    check(row, "STALE_VERSION", 412);
    return row;
  }
  const counts =
    form +
    (a.role === "WAREHOUSE"
      ? ""
      : `,case when counted is not null and state<>'REVIEW' then expected end expected,
        case when state<>'REVIEW' then counted end counted,recount,reason,cutoff,reviewer,
        (select actor from count_decisions where count_id=physical_counts.id) "resolvedBy",
        (select reason from count_decisions where count_id=physical_counts.id) resolution,
        (select delta from count_decisions where count_id=physical_counts.id) delta,
        (select replacement from count_decisions where count_id=physical_counts.id) replacement`);
  if (op === "stockDesk") {
    const filter = stockFilters(b);
    const destinations = await all(
      "select distinct loc from users where role='WAREHOUSE' and active and ($1 or loc<>$2) order by loc",
      admin,
      loc,
    );
    const transfer = filter("transfer");
    const transfers = transfer.select(await all(
      `select ${shipment} from consignments
       where ($1 or $2 in(origin,destination)) and ($3 or quantity>received)
       and ($4::text='' or position(lower($4) in lower(concat_ws(' ',reference,sku,origin,destination)))>0)
       order by (quantity>received) desc,created desc,id limit $5 offset $6`,
      admin, loc, ...transfer.args,
    ));
    const purchases = await purchaseList(db,a,filter("purchase"));
    const count = filter("count");
    const checks = count.select(await all(
      `select ${counts} from physical_counts
       where ($1 or loc=$2) and ($3 or state in ('OPEN','REVIEW','INVESTIGATE'))
       and ($4::text='' or position(lower($4) in lower(concat_ws(' ',sku,loc,counter)))>0)
       order by (state in ('OPEN','REVIEW','INVESTIGATE')) desc,created desc,id limit $5 offset $6`,
      admin, loc, ...count.args,
    ));
    return {
      destinations: destinations.map((x) => x.loc),
      transfers: transfers.items,
      purchases: purchases.items,
      checks: checks.items,
      pages: { transfers: transfers.meta, purchases: purchases.meta, checks: checks.meta },
      asOf: new Date(),
    };
  }
  const ref = b.reference?.toUpperCase();
  if(["purchase","signPurchase","closePurchaseDraft","splitInvoice","matchInvoice","acceptGoods","purchasePdf","purchaseExcel","proposeCorrection","reviewCorrection"].includes(op))
    return purchasing(db,op,a,b,id,v);
  if (op === "dispatch") {
    check(Date.parse(b.expectedAt) > Date.now(), "ARRIVAL_IN_PAST", 422);
    check(
      await one(
        "select 1 from users where role='WAREHOUSE' and loc=$1 and active",
        b.destination,
      ),
      "RECEIVER_REQUIRED",
      422,
    );
    const product = await one(
      "select * from products where sku=$1 for share",
      b.skuId,
    );
    check(product, "UNKNOWN_SKU", 422);
    const source = uuid();
    check(b.destination !== loc, "SAME_LOCATION", 422);
    await move(loc, b.skuId, -b.quantity, fromStagedBin ? -b.quantity : 0, source);
    await move("transit:" + source, b.skuId, b.quantity, 0, source);
    return one(
      `insert into consignments(id,reference,sku,origin,destination,expected_at,sender,quantity) values($1,$2,$3,$4,$5,$6,$7,$8) returning ${shipment}`,
      source,
      ref,
      b.skuId,
      loc,
      b.destination,
      b.expectedAt,
      a.uid,
      b.quantity,
    );
  }
  if (op === "acknowledge") {
    const t = await one(
      "select * from consignments where id=$1 and destination=$2 for update",
      id,
      loc,
    );
    check(t && t.sender !== a.uid, "FORBIDDEN", 403);
    id = t.id;
    check(t.version === v, "STALE_VERSION", 412);
    check(t.received + b.quantity <= t.quantity, "EXCESS_RECEIPT");
    await all(
      "insert into receiving_notes(reference,transfer_id,quantity,receiver) values($1,$2,$3,$4)",
      ref,
      id,
      b.quantity,
      a.uid,
    );
    await move("transit:" + id, t.sku, -b.quantity, 0, "transfer:" + ref);
    await move(loc, t.sku, b.quantity, 0, "transfer:" + ref);
    return one(
      `update consignments set received=received+$2,version=version+1 where id=$1 returning ${shipment}`,
      id,
      b.quantity,
    );
  }
  const snapshot = async (location: string, sku: string) => {
    const s = await one(
      "select units from stock where loc=$1 and sku=$2 for update",
      location,
      sku,
    );
    check(s, "UNKNOWN_STOCK", 422);
    const cutoff = await one(
      "select coalesce(max(id),0) pos from moves where loc=$1 and sku=$2",
      location,
      sku,
    );
    return { units: s.units, cutoff: cutoff.pos };
  };
  if (op === "countStart") {
    const s = await snapshot(loc, b.skuId);
    return one(
      `insert into physical_counts(id,loc,sku,counter,cutoff,expected) values($1,$2,$3,$4,$5,$6) returning ${form}`,
      uuid(),
      loc,
      b.skuId,
      a.uid,
      s.cutoff,
      s.units,
    );
  }
  const item = await one(
    "select * from physical_counts where id=$1 and ($2 or loc=$3) for update",
    id,
    admin,
    loc,
  );
  check(item, "FORBIDDEN", 403);
  id = item.id;
  check(item.version === v, "STALE_VERSION", 412);
  const s = await snapshot(item.loc, item.sku);
  if(op==="resolveCount"){
    check(item.state==="INVESTIGATE","CHECK_COUNT");
    check(a.uid!==item.counter&&a.uid!==item.reviewer,"INDEPENDENT_REVIEW",403);
    let replacement=null,cost=null,delta=0;
    const state=b.action==="ADJUST"?"ADJUSTED":"RECOUNT";
    if(state==="ADJUSTED"){
      check(s.cutoff===item.cutoff&&s.units===item.expected,"COUNT_MOVED");
      check(item.counted===item.recount&&item.counted!==item.expected,"RECOUNT_REQUIRED");
      check(!(await one("select 1 from physical_counts where loc=$1 and sku=$2 and created>(select created from physical_counts where id=$3)",item.loc,item.sku,id)),"NEWER_COUNT");
      cost=Number((await one("select cost from products where sku=$1 for share",item.sku)).cost);
      check(cost>0,"COST_REQUIRED");
      delta=item.counted-item.expected;
      const source="COUNT:"+id;
      await move(item.loc,item.sku,delta,0,source);
      await post(item.loc,source,delta>0?"Inventory":"StockVariance",delta>0?"StockVariance":"Inventory",Math.abs(delta)*cost);
    }else{
      const current=await one("select id from physical_counts where loc=$1 and sku=$2 and state in ('OPEN','REVIEW')",item.loc,item.sku);
      replacement=current?.id??uuid();
      if(!current){
        const counter=await one("select uid from users where loc=$1 and active and role in ('WAREHOUSE','MANAGER') order by (uid=$2) desc,uid limit 1",item.loc,item.counter);
        check(counter,"COUNTER_REQUIRED");
        await all("insert into physical_counts(id,loc,sku,counter,cutoff,expected) values($1,$2,$3,$4,$5,$6)",replacement,item.loc,item.sku,counter.uid,s.cutoff,s.units);
      }
    }
    await all("insert into count_decisions(count_id,actor,reason,outcome,delta,cost,replacement) values($1,$2,$3,$4,$5,$6,$7)",id,a.uid,b.reason,state,delta,cost,replacement);
    return one(`update physical_counts set state=$2,version=version+1 where id=$1 returning ${counts}`,id,state);
  }
  if (op === "countSubmit") {
    check(item.counter === a.uid && item.state === "OPEN", "FORBIDDEN", 403);
    const state =
      s.cutoff !== item.cutoff || s.units !== item.expected
        ? "STALE"
        : item.expected === b.quantity
          ? "MATCHED"
          : "REVIEW";
    return one(
      `update physical_counts set state=$2,counted=$3,version=version+1 where id=$1 returning ${counts}`,
      id,
      state,
      b.quantity,
    );
  }
  check(
    op === "countReview" && item.counter !== a.uid && item.state === "REVIEW",
    "INDEPENDENT_REVIEW",
    403,
  );
  const state =
    s.cutoff === item.cutoff && s.units === item.expected && item.expected === b.quantity
      ? "CONFIRMED"
      : "INVESTIGATE";
  return one(
    `update physical_counts set state=$2,recount=$3,reason=$4,reviewer=$5,version=version+1 where id=$1 returning ${counts}`,
    id,
    state,
    b.quantity,
    b.reason,
    a.uid,
  );
}
