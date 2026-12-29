import type Excel from "exceljs";
import type { DB } from "./core.js";

// Every transfer has at most one decision. A replacement is a fresh transfer,
// often against a different recipe when the original class was incorrect.
export async function deliveryRegister(db: DB) {
  return db.all(`select t.id,t.reference,t.bag,t.origin,t.destination,t.sender,t.created,
    g.recipe,r.event,e.name,r.detail->>'academicYear' as year,
    r.detail->>'classLabel' as class,r.detail->>'section' as section,
    concat_ws(' / ',nullif(r.detail->>'language2',''),nullif(r.detail->>'language3','')) as languages,
    r.detail->>'kind' as kind,coalesce(r.detail->>'recipeVersion','1') as version,
    original.reference as replaces,issue.kind as issue,expected.detail->>'classLabel' as expected_class,
    issue.expected_recipe,dr.reference as return_ref,receipt.receipt,receipt.receiver,receipt.received,
    case when issue.transfer_id is not null then 'REJECTED'
      when receipt.received is not null then 'ACKNOWLEDGED'
      else 'IN TRANSIT' end as status,
    case when receipt.received is not null and outgoing.matched and incoming.matched
        and outgoing.seal=incoming.seal and outgoing.actor=t.sender and incoming.actor=receipt.receiver then 'VERIFIED'
      when issue.transfer_id is not null then 'REJECTED'
      when not t.seal_required then 'LEGACY'
      when receipt.received is null then 'PENDING'
      else 'CHECK EVIDENCE' end as seal_status
    from sealed_transfers t join bags g on g.id=t.bag join recipes r on r.id=g.recipe
    join events e on e.id=r.event
    left join delivery_rejections issue on issue.transfer_id=t.id
    left join recipes expected on expected.id=issue.expected_recipe
    left join delivery_returns dr on dr.transfer_id=t.id
    left join replacement_dispatches link on link.shipment=t.id
    left join sealed_transfers original on original.id=link.transfer_id
    left join sealed_receipts receipt on receipt.transfer_id=t.id
    left join transfer_seal_checks outgoing on outgoing.shipment=t.id and outgoing.stage='SEND'
    left join transfer_seal_checks incoming on incoming.shipment=t.id and incoming.stage='RECEIVE'
    order by e.name,r.event,year,class,section,languages,g.recipe,t.destination,t.created,t.id`);
}

type Tab = (name: string, columns: string[]) => Excel.Worksheet;
export function addDeliveryRegister(
  tab: Tab,
  rows: Awaited<ReturnType<typeof deliveryRegister>>,
) {
  const identity = [
    "School",
    "School ID",
    "Academic year",
    "Class sent",
    "Section",
    "Languages",
    "Set type",
    "Version",
    "Recipe ID",
    "From",
    "Destination",
  ];
  const grouped = tab("Delivery by class", [
    ...identity,
    "Dispatch attempts",
    "Rejections",
    "In transit",
    "Acknowledged",
    "Verified seals",
    "Replacement receipts",
  ]);
  const detail = tab("Transfer history", [
    ...identity,
    "Transfer reference",
    "Bag ID",
    "Sent UTC",
    "Sender",
    "Status",
    "Seal check",
    "Receipt",
    "Received UTC",
    "Receiver",
    "Replaces",
    "Rejection",
    "Expected class",
    "Expected recipe",
    "Return reference",
    "Transfer ID",
  ]);
  const totals = new Map<
    string,
    {
      label: string[];
      attempts: number;
      rejected: number;
      inTransit: number;
      ack: number;
      verified: number;
      replaced: number;
    }
  >();
  for (const x of rows) {
    const group = JSON.stringify([x.recipe, x.origin, x.destination]);
    const label = [
      x.name,
      x.event,
      x.year,
      x.class,
      x.section,
      x.languages,
      x.kind,
      x.version,
      x.recipe,
      x.origin,
      x.destination,
    ];
    const summary = totals.get(group) ?? {
      label,
      attempts: 0,
      rejected: 0,
      inTransit: 0,
      ack: 0,
      verified: 0,
      replaced: 0,
    };
    summary.attempts++;
    if (x.status === "REJECTED") summary.rejected++;
    else if (x.status === "IN TRANSIT") summary.inTransit++;
    else if (x.status === "ACKNOWLEDGED") {
      summary.ack++;
      if (x.replaces) summary.replaced++;
      if (x.seal_status === "VERIFIED") summary.verified++;
    } else throw Error("Unknown transfer outcome");
    totals.set(group, summary);
    detail.addRow([
      ...label,
      x.reference,
      x.bag,
      x.created.toISOString(),
      x.sender,
      x.status,
      x.seal_status,
      x.receipt,
      x.received?.toISOString(),
      x.receiver,
      x.replaces,
      x.issue,
      x.expected_class,
      x.expected_recipe,
      x.return_ref,
      x.id,
    ]);
  }
  for (const r of totals.values()) {
    grouped.addRow([
      ...r.label,
      r.attempts,
      r.rejected,
      r.inTransit,
      r.ack,
      r.verified,
      r.replaced,
    ]);
  }
  for (const sheet of [grouped, detail]) {
    sheet.views = [{ state: "frozen", ySplit: 1, xSplit: 1 }];
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: sheet.columnCount },
    };
    sheet.columns.forEach((column, i) => {
      const name = String(sheet.getCell(1, i + 1).value);
      column.width = /ID|recipe|reference|Receipt|Bag|Replaces/.test(name)
        ? 40
        : Math.max(17, name.length + 4);
      if (name === "School" || name.endsWith("UTC")) column.width = 30;
    });
  }
}
