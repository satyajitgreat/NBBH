import type { DB } from "./core.js";
import type {
  Workflow,
  WorkflowEvent,
} from "../../packages/contracts/workflow.js";

// One repeatable-read snapshot, scoped at each source. Carton provenance ends at
// the bin. Packing uses pooled stock and must never be joined to a PO by SKU.
export async function schoolWorkflow(
  { all }: DB,
  actor: { role: string; loc: string },
): Promise<Workflow> {
  const admin = actor.role === "ADMIN",
    site = actor.loc;
  const scoped = (sql: string) => all(sql, admin, site);
  const bins = await scoped(
    `select id,label,loc site,recipe "recipeId",sets target from sort_bins where $1 or loc=$2 order by loc,label`,
  );
  const events: WorkflowEvent[] = [];
  const loads =
    await scoped(`select d.id,d.created as "at",d.actor,p.destination site,p.reference po,d.carrier,d.lr,d.cartons
 from dock_loads d join procurement p on p.id=d.purchase_id where $1 or p.destination=$2`);
  for (const l of loads)
    events.push({ ...l, kind: "LOAD", id: "load/" + l.id });
  const estimates =
    await scoped(`select u.load_id id,u.version,u.eta,u.actor,u.created as "at",
    d.carrier,d.lr,p.destination site,p.reference po from carrier_updates u
    join dock_loads d on d.id=u.load_id join procurement p on p.id=d.purchase_id
    where $1 or p.destination=$2`);
  for (const entry of estimates)
    events.push({
      ...entry,
      kind: "ETA",
      id: "eta/" + entry.id + "/" + entry.version,
    });
  const cartons =
    await scoped(`select c.id,x.checked_at as "at",x.actor,p.destination site,p.reference po,d.carrier,d.lr,c.ordinal,
 x.reference,x.lines,x.exceptions from dock_checks x join dock_cartons c on c.id=x.carton
 join dock_loads d on d.id=c.load_id join procurement p on p.id=d.purchase_id where $1 or p.destination=$2`);
  for (const c of cartons)
    events.push({ ...c, kind: "CARTON", id: "carton/" + c.id });
  // A proposal is evidence only. Post the effect at the independent decision,
  // so replay before approval still shows every piece on the review shelf.
  const cases =
    await scoped(`select a.id,a.created,a.actor,a.action,a.quantity,a.line_no "lineNo",a.reference,
    a.sku edition,h.destination site,h.reference po,l.carrier,l.lr,c.ordinal,
    r.decided,r.reviewer,r.approved,r.receipt
    from dock_issue_proposals a join dock_cartons c on c.id=a.carton join dock_loads l on l.id=c.load_id
    join procurement h on h.id=l.purchase_id left join dock_issue_reviews r on r.proposal=a.id
    where $1 or h.destination=$2`);
  for (const {
    id,
    created,
    actor,
    decided,
    reviewer,
    approved,
    receipt,
    ...entry
  } of cases) {
    events.push({
      ...entry,
      kind: "DOCK_CHECK",
      id: "evidence/" + id,
      at: created,
      actor,
    });
    if (decided)
      events.push({
        ...entry,
        kind: "DOCK_REVIEW",
        id: "review/" + id,
        at: decided,
        actor: reviewer,
        approved,
        receipt,
      });
  }
  // The SEND log references the actual loose consignment. Each partial
  // acknowledgement has its own timestamp and reference. STAGE is covered by
  // the carton check and must not add a second copy to the arrival count.
  const moves =
    await scoped(`select l.id,l.created as "at",l.actor,l.loc site,l.action kind,l.bin "binId",b.recipe "recipeId",
 l.sku "skuId",l.quantity,t.destination,coalesce(t.reference,x.reference) reference,d.lr,d.carrier,p.reference po,c.ordinal
 from sort_log l left join sort_bins b on b.id=l.bin
 left join dock_checks x on x.carton=l.carton left join dock_cartons c on c.id=l.carton
 left join dock_loads d on d.id=c.load_id left join procurement p on p.id=d.purchase_id
 left join consignments t on t.id=case when l.action='SEND' then l.reason::uuid end
 where l.action<>'STAGE' and ($1 or l.loc=$2)`);
  for (const m of moves) events.push({ ...m, id: "sort/" + m.id });
  const notes =
    await scoped(`select n.reference,n.at,n.receiver actor,t.origin site,t.destination,t.sku "skuId",
 n.quantity,l.bin "binId",b.recipe "recipeId" from sort_log l join sort_bins b on b.id=l.bin
 join consignments t on t.id=case when l.action='SEND' then l.reason::uuid end
 join receiving_notes n on n.transfer_id=t.id where $1 or $2 in (t.origin,t.destination)`);
  for (const n of notes)
    events.push({
      ...n,
      kind: "ACK",
      id: "note/" + n.reference,
      lr: null,
      carrier: null,
      po: null,
      ordinal: null,
    });
  // PACK always happens at the booklist station. A subsequent break at a
  // different site consumes the original bag there, fixing its last location.
  const packing =
    await scoped(`select h.bag "bagId",h.created as "at",h.action kind,h.actor,g.recipe "recipeId",
 case when h.action='PACK' then r.event else g.loc end site
 from packing_history h join bags g on g.id=h.bag join recipes r on r.id=g.recipe
 where $1 or (case when h.action='PACK' then r.event else g.loc end)=$2`);
  for (const h of packing) events.push({ ...h, id: h.kind + "/" + h.bagId });
  const checks =
    await scoped(`select s.id,s.stage,s.loc site,s.selected "bagId",g.recipe "recipeId",k.attempt,k.recorded as "at",
 k.reviewer actor,k.passed,(select count(*)::int from sample_members m where m.sample=s.id) quantity
 from bag_samples s join sample_checks k on k.sample=s.id join bags g on g.id=s.selected
 where $1 or s.loc=$2`);
  for (const { stage, id, attempt, ...c } of checks)
    events.push({
      ...c,
      kind: stage === "PACK" ? "BATCH" : "INSPECT",
      id: "check/" + id + "/" + attempt,
    });
  // Only the RECEIVE event contains the matched seal. Never load the pending
  // value, failed attempt input, or a seal belonging to another trip.
  const legs =
    await scoped(`select t.id transfer,t.bag "bagId",g.recipe "recipeId",t.reference,t.origin site,t.destination,
 t.created as "at",t.sender actor,t.expected_at "expectedAt",coalesce(o.matched and o.actor=t.sender,false) verified,
 exists(select from replacement_dispatches link where link.shipment=t.id) replacement,
 r.receipt,r.received,r.receiver,
 case when r.received is not null and i.matched and o.matched and i.seal=o.seal
   and t.sender=o.actor and r.receiver=i.actor then i.seal end seal
 from sealed_transfers t join bags g on g.id=t.bag left join sealed_receipts r on r.transfer_id=t.id
 left join transfer_seal_checks o on o.shipment=t.id and o.stage='SEND'
 left join transfer_seal_checks i on i.shipment=t.id and i.stage='RECEIVE'
 where $1 or $2 in (t.origin,t.destination)`);
  for (const {
    at,
    actor: sender,
    verified,
    expectedAt,
    receipt,
    received,
    receiver,
    seal,
    ...leg
  } of legs) {
    events.push({
      ...leg,
      kind: "DISPATCH",
      id: "dispatch/" + leg.transfer,
      at,
      actor: sender,
      expectedAt,
      verified,
    });
    if (received)
      events.push({
        ...leg,
        kind: "RECEIVE",
        id: "receive/" + leg.transfer,
        at: received,
        actor: receiver,
        receipt,
        seal,
      });
  }
  const returns =
    await scoped(`select t.id transfer,t.bag "bagId",g.recipe "recipeId",t.reference,t.origin site,t.destination,
 d.created as "at",d.actor,d.kind issue,w.actor clerk,w.created returned
 from sealed_transfers t join delivery_rejections d on t.id=d.transfer_id join bags g on g.id=t.bag
 left join delivery_returns w on w.transfer_id=t.id where $1 or $2 in (t.origin,t.destination)`);
  for (const { clerk, returned, ...leg } of returns) {
    events.push({ ...leg, kind: "REJECT", id: "reject/" + leg.transfer });
    if (returned)
      events.push({
        ...leg,
        actor: clerk,
        at: returned,
        kind: "RETURN",
        id: "return/" + leg.transfer,
      });
  }
  const refused =
    await scoped(`select a.id,a.at,a.actor,t.id transfer,t.bag "bagId",g.recipe "recipeId",t.reference,t.origin site,t.destination,
 case a.reason when 'WRONG_SECURITY_SEAL' then 'SEAL' when 'WRONG_SEAL' then 'BAG' when 'ALREADY_RECEIVED' then 'DUPLICATE' else 'UNKNOWN' end cause
 from audit a join sealed_transfers t on lower(a.ref)=t.id::text and a.loc=t.destination join bags g on g.id=t.bag
 where a.op='receiveBag' and a.outcome='DENIED' and a.role='WAREHOUSE' and ($1 or a.loc=$2)`);
  for (const entry of refused)
    events.push({ ...entry, id: "denied/" + entry.id, kind: "DENIED" });
  const ids = new Set<string>(bins.map((b) => b.recipeId));
  for (const e of events)
    if ("recipeId" in e && e.recipeId) ids.add(e.recipeId);
  const plans = await all(
    `select r.id,r.event "schoolId",coalesce(e.name,r.event) school,r.detail
 from recipes r join events e on e.id=r.event where r.id=any($1::text[]) order by e.name,r.detail->>'classLabel',r.id`,
    [...ids],
  );
  return {
    asOf: new Date().toISOString(),
    bins,
    events,
    plans: plans.map(({ id, schoolId, school, detail: d }) => ({
      id,
      schoolId,
      school,
      year: d.academicYear ?? "",
      classLabel: d.classLabel,
      section: d.section ?? "",
      languages: [d.language2, d.language3].filter(Boolean).join(" / "),
      kind: d.kind ?? "",
      version: d.recipeVersion ?? 1,
      items: d.items.map(
        (x: {
          skuId: string;
          title: string;
          quantity: number;
          edition?: string;
        }) => ({
          skuId: x.skuId,
          title: x.title,
          quantity: x.quantity,
          edition: x.edition ?? "",
        }),
      ),
    })),
  };
}
