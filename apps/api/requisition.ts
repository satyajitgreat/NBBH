import { check, uuid, type DB } from "./core.js";
import { quoteCost } from "./costing.js";
import { proposals } from "./replenish.js";
import { purchasing } from "./purchasing.js";
import { stockDesk } from "./stock.js";

// A request may outlive the term that priced it. Display the same stale
// decision in the approval queue and both document formats.
const changedTerms = `(r.kind='PURCHASE' and (
  r.publisher is distinct from x.publisher
  or (p.ceiling is not null and r.unit_cost::numeric * r.quantity > p.ceiling)
  or coalesce((r.evidence#>>'{pricing,standard}')::bigint,r.unit_cost) is distinct from x.cost
  or ((r.evidence ? 'pricing') and (r.evidence#>>'{pricing,list}')::bigint is distinct from x.price)
  or (r.evidence#>>'{pricing,term}')::uuid is distinct from (
    select t.id from publisher_terms t join publisher_term_reviews v on v.term=t.id
    where v.approved and t.publisher=r.publisher and (t.sku=r.sku or t.sku is null)
    and t.edition is null and r.quantity between t.minimum and t.maximum
    and (now() at time zone 'Asia/Kolkata')::date between t.starts and t.ends
    order by (t.sku is not null) desc limit 1)
))`;

export async function requisition(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  const { one, all } = db,
    admin = a.role === "ADMIN",
    warehouse = a.role === "WAREHOUSE" && a.loc === "warehouse";
  if (op === "requisitionPdf" || op === "requisitionExcel") {
    check(admin, "FORBIDDEN", 403);
    const slip = await one(
      `select 'REQ-'||r.number ref,r.kind,r.state,r.version,r.draft,r.revision,r.destination,r.sku,x.title,
       r.quantity,r.unit_cost,r.publisher,r.received,r.document,r.needed_by,r.expected_at,po.quantity amended,po.expected_at revised_eta,po.cancelled_at,
       h.snapshot,r.evidence,r.evidence->'settings' settings,s.revision current_revision,
       s.transfer current_transfer,s.purchase current_purchase,s.timely current_timely,
       s.uncertain current_uncertain, to_char(now() at time zone 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') generated,
       s.revision<>r.revision or p.plan_version<>r.plan_version or r.expected_at<=now() or
       ${changedTerms} stale
       from requisition_status r join products x on x.sku=r.sku join shortages s on s.id=r.draft
       left join procurement po on po.id=r.purchase_id
       join effective_policy p on p.loc=s.loc and p.sku=s.sku
       join shortage_history h on h.draft=r.draft and h.revision=r.revision
       where r.id::text=lower($1) and r.destination=$2`,
      id,
      a.loc,
    );
    check(slip, "NOT_FOUND", 404);
    return {
      ...slip,
      events: await all(
        "select actor,state,reason,posted from requisition_events where requisition=$1 order by version",
        id,
      ),
    };
  }
  if (op === "requisitions") {
    check(admin || warehouse, "FORBIDDEN", 403);
    return {
      items: await all(
        `select r.id,'REQ-'||r.number "number",r.draft,r.revision,r.version,r.sku "skuId",coalesce(po.quantity,r.quantity) quantity,r.kind,r.destination,
       coalesce(po.expected_at,r.expected_at) "expectedAt",r.needed_by "neededBy",r.maker,case when po.cancelled_at is not null then 'CANCELLED' else r.state end state,r.actor,r.received,r.document,
       case when r.kind='PURCHASE' then s.purchase else s.transfer end "currentQuantity",
       (s.revision<>r.revision or p.plan_version<>r.plan_version or r.expected_at<=now()
        or ${changedTerms}) stale,
       po.cancelled_at is null and coalesce(po.expected_at,r.expected_at)<=now() and r.received<coalesce(po.quantity,r.quantity) late,
       ${
         admin
           ? `r.reason,r.decision,r.publisher,r.unit_cost::float8 "unitCostPaise",
        (select jsonb_agg(jsonb_build_object('actor',actor,'state',state,'reason',reason,'posted',posted) order by version)
         from requisition_events where requisition=r.id) events`
           : `'' reason,'' decision`
       }
     from requisition_status r join shortages s on s.id=r.draft join effective_policy p on p.loc=s.loc and p.sku=s.sku
     join products x on x.sku=r.sku left join procurement po on po.id=r.purchase_id
     where (($1 and r.destination=$2) or (not $1 and r.kind='TRANSFER' and r.state='APPROVED'))
     order by (r.state in ('APPROVED','SUBMITTED')) desc,r.number desc`,
        admin,
        a.loc,
      ),
    };
  }
  const submit = op === "submitRequisition";
  check(
    submit ? /^[1-9]\d{0,17}$/.test(id) : /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id),
    "INVALID_ID",
    422,
  );
  // Use the worker's transaction lock before reading a draft and its shared source allocation.
  await all("select pg_advisory_xact_lock(87002)");
  const r = submit
    ? null
    : await one("select * from requisition_status where id=$1", id);
  if (!submit) {
    check(
      r &&
        ((admin && r.destination === a.loc) ||
          (warehouse && r.kind === "TRANSFER")),
      "FORBIDDEN",
      403,
    );
    id = r.id;
    check(
      r.version === v && ["SUBMITTED", "APPROVED"].includes(r.state),
      "STALE_VERSION",
      412,
    );
  }
  const s = await one(
    "select * from shortages where id=$1 for update",
    submit ? id : r.draft,
  );
  check(s && (!submit || s.loc === a.loc), "NOT_FOUND", 404);
  const kind = submit ? b.kind : r.kind;
  const event = async (
    state: string,
    reason: string,
    purchase: string | null = null,
    shipment: string | null = null,
  ) => {
    const version = submit ? 1 : v + 1;
    await all(
      "insert into requisition_events(requisition,version,state,actor,reason,purchase_id,shipment_id) values($1,$2,$3,$4,$5,$6,$7)",
      id,
      version,
      state,
      a.uid,
      reason,
      purchase,
      shipment,
    );
    return { id, version };
  };
  if (op === "reviewRequisition") {
    if (b.decision === "CANCELLED" || b.decision === "SUPERSEDED")
      return event(b.decision, b.reason);
    check(
      r.state === "SUBMITTED" && r.maker !== a.uid,
      "INDEPENDENT_REVIEW",
      403,
    );
    if (b.decision === "REJECTED") return event(b.decision, b.reason);
  }
  if (op === "convertRequisition") {
    check(r.state === "APPROVED", "REVIEW_REQUIRED");
    check(
      kind === "TRANSFER" ? warehouse : admin && a.uid === r.actor,
      "FORBIDDEN",
      403,
    );
  }
  // Follow the site -> product -> publisher lock order used by a direct PO.
  if (kind === "PURCHASE" && op === "convertRequisition")
    await all("select pg_advisory_xact_lock(hashtextextended($1,1))", s.loc);
  const product = await one(
    "select publisher,cost from products where sku=$1 for update",
    s.sku,
  );
  await all(
    "select loc from policy where sku=$1 order by loc for update",
    s.sku,
  );
  await all(
    "select loc from stock where sku=$1 order by loc for update",
    s.sku,
  );
  const live = (await proposals(all, s.sku)).find((x) => x.row.loc === s.loc);
  check(
    live &&
      s.revision === (submit ? v : r.revision) &&
      live.row.plan_version === (submit ? b.planVersion : r.plan_version) &&
      s.plan_version === live.row.plan_version &&
      s.need === live.need &&
      s.transfer === live.transfer &&
      s.purchase === live.purchase &&
      s.timely === live.row.timely &&
      s.uncertain === live.row.uncertain,
    "STALE_VERSION",
    412,
  );
  const quantity = kind === "TRANSFER" ? s.transfer : s.purchase;
  check(
    quantity > 0 &&
      quantity === (submit ? b.quantity : r.quantity) &&
      quantity <= 100000,
    "CHECK_QUANTITY",
    422,
  );
  const expected = submit ? new Date(b.expectedAt) : r.expected_at;
  check(
    live!.row.needed_by &&
      expected.getTime() > Date.now() &&
      expected <= live!.row.needed_by,
    "CHECK_DEADLINE",
    422,
  );
  if(kind==="PURCHASE"&&live!.row.seasonal){
    check(!live!.row.preferred||live!.row.preferred===product.publisher,"CHECK_PREFERRED_SUPPLIER");
    if(submit)check(expected.getTime()>=Date.now()+live!.row.lead_days*86400000,"CHECK_LEAD_TIME");
  }
  let pricing;
  if (kind === "PURCHASE") {
    check(product.publisher && Number(product.cost) > 0, "CHECK_TERMS");
    // Term approval takes an exclusive lock on this publisher. Hold our
    // shared lock through creation and signature of the linked purchase.
    await one("select id from publishers where id=$1 for share", product.publisher);
    const quote = await quoteCost(db, product.publisher, { skuId: s.sku, quantity });
    check(Number.isSafeInteger(quote.amount * quantity), "BAD_AMOUNT", 422);
    if (live!.row.seasonal)
      check(BigInt(quote.amount) * BigInt(quantity) <= BigInt(live!.row.ceiling), "PURCHASE_LIMIT");
    pricing = {
      term: quote.term ?? null, amount: quote.amount,
      standard: String(product.cost), list: String(quote.price),
    };
    if (!submit) {
      const saved = r.evidence.pricing;
      check(
        r.publisher === product.publisher && Number(r.unit_cost) === pricing.amount &&
        (saved ? saved.term === pricing.term && saved.standard === pricing.standard &&
          saved.list === pricing.list : !pricing.term),
        "REQUISITION_PRICE_CHANGED", 412,
      );
    }
    // The agreed rate can exceed the standard cost used to value stock.
    if (live!.row.seasonal) {
      check(
        BigInt(pricing.amount) * BigInt(quantity) <= BigInt(live!.row.ceiling),
        "PURCHASE_LIMIT",
      );
    }
  }
  if (submit) {
    check(
      !(await one(
        "select 1 from requisition_status where draft=$1 and state in ('SUBMITTED','APPROVED')",
        id,
      )),
      "OPEN_REQUISITION",
    );
    const evidence = {
      pricing,
      free: live!.row.free,
      committed: live!.row.waiting,
      legacyInbound: live!.row.inbound,
      settings: {
        target: live!.row.target,
        pack: live!.row.pack,
        minimum: live!.row.minimum_order,seasonal:live!.row.seasonal,source:live!.row.source,threshold:live!.row.threshold,leadDays:live!.row.lead_days,ceilingPaise:live!.row.ceiling,preferred:live!.row.preferred,
      },
      movements: await all(
        "select id,source,units,held from moves where sku=$1 and loc=$2 order by id desc limit 10",
        s.sku,
        s.loc,
      ),
      incoming: await all(
        "select kind,reference,remaining,expected_at from incoming_lines where sku=$1 and destination=$2 order by expected_at,reference",
        s.sku,
        s.loc,
      ),
    };
    id = uuid();
    await all(
      `insert into requisitions(id,draft,revision,plan_version,kind,sku,destination,quantity,publisher,unit_cost,expected_at,needed_by,maker,reason,evidence)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      id,
      s.id,
      v,
      b.planVersion,
      kind,
      s.sku,
      s.loc,
      quantity,
      kind === "PURCHASE" ? product.publisher : null,
      pricing?.amount ?? null,
      expected,
      live!.row.needed_by,
      a.uid,
      b.reason,
      evidence,
    );
    return event("SUBMITTED", b.reason);
  }
  if (op === "reviewRequisition") return event("APPROVED", b.reason);
  const reference = "REQ-" + r.number;
  const body = {
    reference,
    destination: r.destination,
    skuId: r.sku,
    quantity,
    expectedAt: expected.toISOString(),
  };
  if (kind === "TRANSFER") {
    const sent = await stockDesk(db, "dispatch", a, body, "", 0);
    return {
      ...(await event("CONVERTED", reference, null, sent.id)),
      document: sent.id,
      reference,
    };
  }
  // The immutable requisition supplies the order maker and the independent reviewer signs now.
  const po = await purchasing(
    db,
    "purchase",
    a,
    { ...body, publisher: r.publisher },
    "",
    0,
    r.maker,
  );
  await purchasing(db, "signPurchase", a, {}, po.id, po.version);
  return {
    ...(await event("CONVERTED", reference, po.id)),
    document: po.id,
    reference,
  };
}
