import type { DB } from "./core.js";
import { dispatchPolicy } from "./schoolRoutes.js";
import type { Fulfilment } from "../../packages/contracts/fulfilment.js";

// A recipe is a specific published school, class and language version. Never
// group by display name or infer the receiving location from a bin label.
export async function schoolFulfilment(
  db: DB,
  actor: { role: string; loc: string },
): Promise<Fulfilment> {
  const { all } = db;
  const admin = actor.role === "ADMIN",
    site = actor.loc;
  const history = `left join packing_history h on h.bag=g.id and h.action='PACK'
 left join lateral (
   select s.recorded from sample_members m join sample_status s on m.sample=s.id
   where m.bag=g.id and s.stage='PACK' and s.state='PASSED' order by s.recorded desc limit 1
 ) qc on true`;
  // Use the immutable transfer as the unit of history. A received bag may
  // subsequently travel again. Never return an outstanding bag's expected seal.
  const shipments = await all(
    `select t.id,t.bag "bagId",g.recipe "recipeId",t.origin,t.destination,t.reference,t.sender,
 (select orig.reference from replacement_dispatches x join sealed_transfers orig on orig.id=x.transfer_id where x.shipment=t.id) "replacementFor",
 h.created packed,qc.recorded reviewed,t.created sent,t.expected_at "expectedAt",t.seal_required "sealRequired",
 coalesce(o.matched and o.actor=t.sender,false) verified,r.receipt,r.receiver,r.received,
 case when r.received is not null and i.matched and o.matched and i.seal=o.seal and o.actor=t.sender and i.actor=r.receiver then i.seal end seal
 from sealed_transfers t join bags g on g.id=t.bag
 left join sealed_receipts r on r.transfer_id=t.id
 left join transfer_seal_checks o on o.shipment=t.id and o.stage='SEND'
 left join transfer_seal_checks i on i.shipment=t.id and i.stage='RECEIVE'
 ${history}
 where ($1 or t.origin=$2 or t.destination=$2) and not exists(select from delivery_rejections where transfer_id=t.id)
 order by t.created desc,t.id`,
    admin,
    site,
  );
  const waiting = await all(
    `select g.id,g.recipe "recipeId",g.loc site,h.created packed,qc.recorded reviewed,
 (select destination from pending_replacements where bag=g.id) "replacementDestination",
 exists(select 1 from stock where loc=g.loc||'#'||g.id and held>0) reserved,
 s.stage,s.state "check",s.requester,s.destination,
 case when s.stage='DISPATCH' and s.state='PASSED' then s.recorded+interval '24 hours' end "validUntil"
 from bags g join recipes r on r.id=g.recipe and g.loc=r.event
 ${history}
 left join blocked_seals s on s.bag=g.id
 where g.consumed is null and ($1 or g.loc=$2) order by h.created,g.id`,
    admin,
    site,
  );
  const recipes = [
    ...new Set([...shipments, ...waiting].map((x) => x.recipeId)),
  ];
  const rows = await all(
    `select r.id,r.event,coalesce(e.name,r.event) school,r.detail,
 ($1 or r.event=$2) station,p.id is not null and e.logistics active,
 coalesce((select json_agg(json_build_object('site',b.loc,'label',b.label,'target',b.sets,'due',b.due::text) order by b.due,b.label)
 from sort_bins b where b.recipe=r.id and ($1 or r.event=$2)),'[]'::json) bins,
 case when $1 or r.event=$2 then coalesce((select min(coalesce(s.units-s.held,0)/(x->>'quantity')::int)
 from jsonb_array_elements(r.detail->'items') x left join stock s on s.loc=r.event and s.sku=x->>'skuId'),0) else 0 end buildable
 from recipes r join school_logistics e on e.id=r.event left join published_recipes p on p.id=r.id
 where r.id=any($3::text[]) or (($1 or r.event=$2) and e.logistics and (p.id is not null or exists(
   select from delivery_rejections d join delivery_returns v using(transfer_id)
   join sealed_transfers t on t.id=d.transfer_id where d.expected_recipe=r.id and t.origin=r.event
   and not exists(select from delivery_replacements x where x.transfer_id=d.transfer_id))))
 order by e.name,r.detail->>'classLabel',r.id`,
    admin,
    site,
    recipes,
  );
  const plans = rows.map(
    ({ id, event, school, detail: d, station, active, bins, buildable }) => ({
      id,
      schoolId: event,
      school,
      station,
      active,
      bins,
      buildable,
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
          edition?: string;
          quantity: number;
        }) => ({
          skuId: x.skuId,
          title: x.title,
          edition: x.edition ?? "",
          quantity: x.quantity,
        }),
      ),
    }),
  );
  const routing =
    actor.role === "WAREHOUSE" && plans.some((p) => p.station)
      ? await dispatchPolicy(db,site)
      : { destinations: [] };
  return {
    plans,
    waiting,
    shipments,
    ...routing,
    openExceptions: (await all(`select count(*)::int n from delivery_rejections d
 join sealed_transfers t on t.id=d.transfer_id left join replacement_dispatches x on x.transfer_id=t.id
 where ($1 or $2 in (t.origin,t.destination)) and x.shipment is null`,admin,site))[0].n,
    asOf: new Date().toISOString(),
  };
}
