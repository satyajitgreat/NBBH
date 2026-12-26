import { check, type DB, sort } from "./core.js";
import { packing } from "./packing.js";

export const deliveryOps = new Set([
  "deliveryDesk",
  "rejectDelivery",
  "returnDelivery",
  "packReplacement",
]);
type Line = { skuId: string; quantity: number };
function verifyCounts(items: Line[], lines: Line[]) {
  const seen = new Map(lines.map((x) => [x.skuId, x.quantity]));
  check(
    lines.length === items.length &&
      seen.size === items.length &&
      items.every((x) => seen.has(x.skuId) && seen.get(x.skuId)! <= x.quantity),
    "COUNT_EVERY_LINE",
    422,
  );
  return seen;
}

// The expected seal is never part of this projection. Show only the matched
// seal on a completed replacement, even to the original station.
async function desk({ all }: DB, a: any) {
  const scope = [a.role === "ADMIN", a.loc];
  const cases = await all(
    `select t.id,t.reference,t.bag "bagId",b.recipe "recipeId",t.origin,t.destination,
 d.expected_recipe expected,d.kind,d.observed,d.reason,d.actor reported,d.created rejected,
 r.counted,r.created returned,r.actor warehouse,r.reference "returnRef",
 coalesce((select sum(remaining) from return_balances q where q.transfer_id=t.id and q.pool='shortage'),0)::int "missingNow",
 (coalesce((select sum(remaining+pending) from return_balances q where q.transfer_id=t.id),0)
 +coalesce((select sum(c.quantity-c.replaced-c.credited-c.returned-c.disposed)
   from return_tasks q join return_inspections l on l.task=q.id join inspection_status c on c.id=l.inspection
   where q.transfer_id=t.id and c.outcome='RETURN'),0))::int "inventoryOpen",
 p.bag "newBag",p.created packed,p.actor packer,
 x.shipment,s.created dispatched,s.sender,s.reference "dispatchRef",
 z.received,z.receiver,z.receipt,
 case when z.received is not null and i.matched and o.matched and i.seal=o.seal then i.seal end seal,
 exists(select from delivery_rejections where transfer_id=x.shipment) "rejectedAgain"
 from delivery_rejections d join sealed_transfers t on t.id=d.transfer_id join bags b on b.id=t.bag
 left join delivery_returns r on r.transfer_id=t.id left join delivery_replacements p on p.transfer_id=t.id
 left join replacement_dispatches x on x.transfer_id=t.id left join sealed_transfers s on s.id=x.shipment
 left join sealed_receipts z on z.transfer_id=x.shipment
 left join transfer_seal_checks i on i.shipment=x.shipment and i.stage='RECEIVE'
 left join transfer_seal_checks o on o.shipment=x.shipment and o.stage='SEND'
 where $1 or $2 in (t.origin,t.destination)
 order by (z.received is not null),d.created desc,t.id`,
    ...scope,
  );
  // A campus may choose a different class only for a school that actually
  // has an open delivery to it. Historical cases retain their original lists.
  const ids = cases.flatMap((c) => [c.recipeId, c.expected]);
  const choices = await all(
    `select r.id,r.event "schoolId",e.name school,r.detail,
 e.logistics and exists(select from published_recipes p where p.id=r.id) active
 from recipes r join school_logistics e on e.id=r.event
 where r.id=any($2::text[]) or (exists(select from published_recipes p where p.id=r.id) and exists(
 select from sealed_transfers t join bags b on b.id=t.bag join recipes g on g.id=b.recipe
 where t.destination=$1 and g.event=r.event and t.origin=g.event
 and not exists(select from sealed_receipts where transfer_id=t.id)
 and not exists(select from delivery_rejections where transfer_id=t.id)))
 order by e.name,r.detail->>'classLabel',r.id`,
    a.loc,
    ids,
  );
  return {
    cases,
    lists: choices.map(({ id, schoolId, school, detail: d, active }) => ({
      active,
      year: d.academicYear ?? "",
      kind: d.kind ?? "",
      id,
      schoolId,
      school: school ?? schoolId,
      grade: d.classLabel,
      description: [
        "Class " + d.classLabel,
        d.section,
        d.language2,
        d.language3,
        d.academicYear,
        d.kind,
        "v" + (d.recipeVersion ?? 1),
      ]
        .filter(Boolean)
        .join(" · "),
      items: d.items.map(({ skuId, title, edition, quantity }: any) => ({
        skuId,
        title,
        edition: edition ?? "",
        quantity,
      })),
    })),
  };
}

export async function deliveries(
  db: DB,
  op: string,
  a: any,
  body: any,
  id: string,
) {
  if (op === "deliveryDesk") return desk(db, a);
  const { one, all, move } = db;
  check(
    /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
    "INVALID_TRANSFER",
    422,
  );
  const reject = op === "rejectDelivery";
  const t = await one(
    `select t.*,b.recipe,b.items,g.event,g.detail from sealed_transfers t
 join bags b on b.id=t.bag join recipes g on g.id=b.recipe
 where t.id=$1 and (case when $3 then t.destination else t.origin end)=$2 for update of t`,
    id,
    a.loc,
    reject,
  );
  check(t && t.origin === t.event, "FORBIDDEN", 403);
  id = t.id;
  check(
    !(await one("select from sealed_receipts where transfer_id=$1", id)),
    "ALREADY_RECEIVED",
  );
  const prior = await one(
    "select * from delivery_rejections where transfer_id=$1",
    id,
  );
  if (reject) {
    check(!prior, "DELIVERY_REJECTED");
    check(body.bagId === t.bag, "WRONG_SEAL");
    if (body.kind === "WRONG_CLASS") {
      const plan = await one(
        "select detail from published_recipes where id=$1 and event=$2 and exists(select from school_logistics where id=$2 and logistics)",
        body.expected,
        t.event,
      );
      check(
        plan &&
          plan.detail.classLabel !== t.detail.classLabel &&
          plan.detail.academicYear === t.detail.academicYear &&
          plan.detail.kind === t.detail.kind,
        "INVALID_REPLACEMENT_CLASS",
        422,
      );
    } else check(body.expected === t.recipe, "INVALID_REPLACEMENT_CLASS", 422);
    if (body.kind === "MISSING_BOOKS") {
      const seen = verifyCounts(t.items, body.observed);
      check(
        t.items.some((x: Line) => seen.get(x.skuId)! < x.quantity),
        "NO_SHORTAGE",
        422,
      );
    } else check(!body.observed.length, "UNEXPECTED_COUNTS", 422);
    await all(
      "insert into delivery_rejections(transfer_id,kind,expected_recipe,observed,reason,actor) values($1,$2,$3,$4,$5,$6)",
      id,
      body.kind,
      body.expected,
      JSON.stringify(body.observed),
      body.reason,
      a.uid,
    );
    return { id, bagId: t.bag };
  }
  check(prior, "REJECTION_REQUIRED");
  const received = await one(
    "select from delivery_returns where transfer_id=$1",
    id,
  );
  if (op === "returnDelivery") {
    check(!received, "ALREADY_RETURNED");
    check(t.bag === body.bagId, "WRONG_SEAL");
    const transit = "sealed:" + id,
      bin = transit + "#" + t.bag,
      source = "DELIVERY-RETURN:" + id;
    check(
      await one(
        "select id from bags where id=$1 and loc=$2 and consumed is null for update",
        t.bag,
        transit,
      ),
      "BAG_CONFLICT",
    );
    const rows = await all(
      "select sku,units,held from stock where loc=$1 and units>0 order by sku for update",
      bin,
    );
    check(
      rows.length === t.items.length &&
        t.items.every((x: Line) =>
          rows.some(
            (s) => s.sku === x.skuId && s.units === x.quantity && !s.held,
          ),
        ),
      "SEAL_VARIANCE",
    );
    const counted = verifyCounts(t.items, body.counted);
    await all(
      "insert into delivery_returns(transfer_id,reference,counted,actor) values($1,$2,$3,$4)",
      id,
      body.reference.toUpperCase(),
      JSON.stringify(body.counted),
      a.uid,
    );
    for (const item of t.items.sort(sort)) {
      const n = counted.get(item.skuId)!;
      await move(bin, item.skuId, -item.quantity, 0, source);
      // Suspense preserves carrying value pending investigation. Neither pool
      // is a selling or packing location. Never invent a receipt or a write-off.
      if (n) await move("quarantine:" + id, item.skuId, n, 0, source);
      if (n < item.quantity)
        await move("shortage:" + id, item.skuId, item.quantity - n, 0, source);
    }
    await all(
      "update bags set loc=$2,consumed=$3 where id=$1",
      t.bag,
      "quarantine:" + id,
      "return:" + id,
    );
    return { id, bagId: t.bag };
  }
  check(received, "RETURN_REQUIRED");
  check(
    !(await one("select from delivery_replacements where transfer_id=$1", id)),
    "ALREADY_REPLACED",
  );
  check(
    body.recipeId === prior.expected_recipe,
    "INVALID_REPLACEMENT_CLASS",
    422,
  );
  check(
    await one("select from school_logistics where id=$1 and logistics for share", a.loc),
    "INVALID_RECIPE",
    422,
  );
  const result = await packing(
    db,
    "bulkPack",
    a,
    {
      plans: [{ recipeId: body.recipeId, quantity: 1 }],
      checked: true,
      reason: "Replacement for " + t.reference,
    },
    "",
    id,
  );
  const bagId = result.items[0].id;
  await all(
    "insert into delivery_replacements(transfer_id,bag,actor) values($1,$2,$3)",
    id,
    bagId,
    a.uid,
  );
  return { id, bagId };
}
