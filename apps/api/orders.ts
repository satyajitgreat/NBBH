import { z } from "zod";
import { findBooklists, publishCollection, shopSchools } from "./bookshop.js";
import { familyRegister, familyReport } from "./family-report.js";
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
  releaseHolds,
} from "./core.js";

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
  const readOrder = `select o.*, exists(
    select from recipe_replacements r where r.previous=o.detail->>'recipeId'
  ) as replaced from orders o`;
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
  if (op === "familyOrders") {
    check(a.role === "GUEST", "FORBIDDEN", 403);
    // Include all pending collections and the latest twenty finished orders.
    // Keep item details, proofs and restore secrets off the switcher.
    const items = await all(
      `with mine as (
         select o.id, o.event "eventId", e.name school, o.state,
                o.detail->>'classLabel' "classLabel", o.detail->>'language2' "language2",
                o.detail->>'language3' "language3", o.created "createdAt",
                o.state in ('CLOSED','CANCELLED','EXPIRED') finished
           from orders o join events e on e.id=o.event where o.owner=$1
       ), recent as (
         select * from mine where finished order by "createdAt" desc, id limit 20
       )
       select * from mine where not finished union all select * from recent
       order by finished, "createdAt" desc, id`,
      a.uid,
    );
    return { items };
  }
  if (op === "restoreToFamily") {
    check(a.role === "GUEST", "FORBIDDEN", 403);
    check(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(b.id), "INVALID_RECOVERY", 403);
    const rotated = secret();
    const restored = await one(
      "update orders set owner=$1,secret=$2,proof=null,version=version+1 where id=$3 and secret=$4 returning *",
      a.uid,
      digest(rotated),
      b.id,
      digest(b.secret),
    );
    check(restored, "INVALID_RECOVERY", 403);
    return { ...view(restored), secret: rotated };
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
  if (op === "queue") {
    check(id === a.loc, "FORBIDDEN", 403);
    const { scope, q, grade, page } = queueFilters.parse(query);
    // Use the same snapshot for the counts and the page. Only load line
    // details for the page, never return staff identities or collection codes.
    const rows = await all(
      `with open_orders as (
         select o.id, o.created, o.state, o.deadline, o.claimant,
                o.detail->>'classLabel' grade, o.detail->>'cashDue' cash_due,
                o.detail->>'packed' packed, o.proof is not null as has_code,
                o.detail->>'language2' second_language, o.detail->>'language3' third_language,
                o.detail->>'section' section, o.detail->>'academicYear' school_year,
                r.previous is not null as replaced
           from orders o left join recipe_replacements r on r.previous=o.detail->>'recipeId'
          where o.event=$1 and o.state in ('SUBMITTED','IN_REVIEW','REVISION_REQUIRED',
                                            'APPROVED','FUNDED','PART_RELEASED')
       ), matches as (
         select id, created, replaced,
           case
             when $2='REVIEWER' and not replaced and state='SUBMITTED' then 'CLAIM'
             when $2='REVIEWER' and not replaced and state='IN_REVIEW'
               and claimant=$3 and deadline>now() then 'REVIEW'
             when $2='CASHIER' and state='APPROVED' and cash_due='true'
               and deadline>now() then 'CASH'
             when $2='PACKER' and state='FUNDED' and packed='false' then 'PACK'
             when $2='PACKER' and state in ('FUNDED','PART_RELEASED')
               and packed='true' and has_code then 'RELEASE'
             else 'WAIT' end as action
           from open_orders where ($4='' or grade=$4)
             and ($5='' or strpos(lower(concat_ws(' ',id,second_language,third_language,section,school_year)),
                                  lower($5))>0)
       ), totals as (
         select count(*)::int as matched, (count(*) filter(where action<>'WAIT'))::int as ready,
                array(select distinct grade from open_orders where grade is not null order by grade) as grades
           from matches
       ), current_page as (
         select * from matches where $6='all' or action<>'WAIT'
          order by created, id limit $7 offset $8
       )
       select t.*, p.replaced, p.action, o.id, o.event, o.detail, o.version, o.state, o.deadline, o.created
         from totals t left join current_page p on true left join orders o on o.id=p.id
         order by p.created,p.id`,
      id, a.role, a.uid, grade, q, scope, pageSize, (page - 1) * pageSize,
    );
    const { matched, ready, grades } = rows[0];
    const more = page * pageSize < (scope === "ready" ? ready : matched);
    return {
      items: rows.filter((o) => o.id).map((o) => ({ ...view(o), action: o.action })),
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
  if (op === "track") return view(o);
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
  // Publication takes the matching event lock exclusively. Check in a fresh
  // statement after acquiring the shared lock, even for an unchanged price.
  const replaced = async () => !!(await one(
    "select 1 from recipe_replacements where previous=$1",
    d.recipeId,
  ));
  if (["submit", "claim", "approve", "revise", "amend"].includes(op))
    check(
      await one("select 1 from published_recipes where id=$1 and event=$2", d.recipeId, l),
      "RECIPE_REPLACED",
      412,
    );
  let proof;
  switch (op) {
    case "estimate": {
      state("DRAFT", "SUBMITTED", "IN_REVIEW", "REVISION_REQUIRED");
      if (o.state !== "DRAFT") check(await replaced(), "INVALID_STATE");
      const raw = (
        await one(
          "select detail from published_recipes where event=$1 and id=$2",
          l,
          b.recipeId,
        )
      )?.detail;
      const r = raw && publicCatalogue.shape.items.element.parse(raw);
      if (!r)
        check(!(await one("select 1 from recipes where event=$1 and id=$2", l, b.recipeId)), "RECIPE_REPLACED", 412);
      check(
        r && new Set(b.exclude).size === b.exclude.length &&
          b.exclude.every((s: string) =>
            r.items.some((i: any) => i.skuId === s),
          ),
        "INVALID_COMBINATION",
        422,
      );
      const items = r.items.filter((i: any) => !b.exclude.includes(i.skuId));
      check(items.length, "NO_ITEMS", 422);
      // Rebuild from scratch. A former review claim, omitted title, language
      // or revision reason must never carry into a different class list.
      o.state = "DRAFT";
      o.claimant = null;
      o.deadline = null;
      o.detail = {
        cashDue: false,
        packed: false,
        ...r,
        items,
        exclude: b.exclude,
        omittedItems: r.items.filter((i: any) => b.exclude.includes(i.skuId)),
        totalPaise: total(items),
        quoteId: uuid(),
      };
      break;
    }
    case "revise":
    case "amend": {
      state(op === "revise" ? "IN_REVIEW" : "APPROVED");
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
      check(
        b.remove.length ||
          total(next) !== d.totalPaise ||
          next.some(
            (x: any, i: number) => x.pricePaise !== prior[i].pricePaise,
          ),
        "NO_CHANGES",
        422,
      );
      await releaseHolds(db, o);
      d.previous = {
        items: prior,
        totalPaise: d.totalPaise,
        quoteId: d.quoteId,
      };
      d.changeReason = op === "revise" ? b.reason : "Requested by customer";
      d.omittedItems = [
        ...(d.omittedItems ?? []),
        ...prior.filter((i: any) => b.remove.includes(i.skuId)),
      ];
      d.exclude = [...d.exclude, ...b.remove];
      d.items = next;
      d.totalPaise = total(next);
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
        await move(l, i.skuId, 0, i.quantity, source);
      }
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
      const items = d.items.filter(
        (i: any) => !i.released && b.skuIds.includes(i.skuId),
      );
      check(items.length === b.skuIds.length, "ALREADY_RELEASED");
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
      const historical:any[]=[];
      let cost = 0;
      for (const i of items.sort(sort)) {
        await move(l, i.skuId, -i.quantity, -i.quantity, source);
        const p = await one("select cost from products where sku=$1 for share", i.skuId);
        check(p.cost != null, "COST_MISSING");
        cost += Number(p.cost) * i.quantity;
        historical.push({sku:i.skuId,units:i.quantity,cost:p.cost,edition:i.edition});
        i.released = true;
      }
      await recordCosts(db,d.invoiceId,source,historical,"GUEST");
      await post(l, source, "Advances", "Sales", total(items));
      await post(l, source, "COGS", "Inventory", cost);
      await commission(db,l,d.invoiceId,source,items);
      o.state = d.items.every((i: any) => i.released)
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
