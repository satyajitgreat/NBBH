import { check, type DB } from "./core.js";
import {
  allocate,
  draftLimit,
  eligibleCopies,
  type Bin,
  type Stack,
  type Supply,
} from "../../packages/sorting.js";

export const variant = (d: any) =>
  [
    d.academicYear,
    "Class " + d.classLabel,
    d.section,
    d.language2,
    d.language3,
    d.kind,
    "v" + (d.recipeVersion || 1),
  ]
    .filter(Boolean)
    .join(" · ");
const day = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);

export async function state(
  { all }: DB,
  loc: string,
  exclude: string | null = null,
) {
  const rows = await all(
    `select b.id,b.label,b.sets,b.due::text,r.id recipe,r.detail,r.event,e.name,
      p.id is not null and e.logistics active from sort_bins b join recipes r on r.id=b.recipe
      join school_logistics e on e.id=r.event left join published_recipes p on p.id=r.id
      where b.loc=$1 order by b.due,b.label`,
    loc,
  );
  const ledger = await all(
    `select bin,sku,count(*)::int entries,
      sum(case when action in ('PLACE','PICK') then quantity else -quantity end)::int placed,
      sum(case when action='SEND' then quantity else 0 end)::int sent
      from sort_log where loc=$1 and bin is not null group by bin,sku`,
    loc,
  );
  const records = new Map(ledger.map((x) => [x.bin + ":" + x.sku, x]));
  const bins: (Bin & { version: number; event: string })[] = rows.map((r) => {
    let version = 1;
    const items = r.detail.items.map((item: any) => {
      const x = records.get(r.id + ":" + item.skuId);
      version += x?.entries ?? 0;
      return {
        skuId: item.skuId,
        title: item.title,
        edition: item.edition ?? "",
        quantity: item.quantity,
        placed: x?.placed ?? 0,
        sent: x?.sent ?? 0,
      };
    });
    return {
      id: r.id,
      label: r.label,
      sets: r.sets,
      due: r.due,
      school: r.name,
      recipeId: r.recipe,
      event: r.event,
      active: r.active,
      variant: variant(r.detail),
      version,
      items,
    };
  });
  const stacks: (Stack & { version: number })[] = await all(
    `select carton,sku "skuId",count(*)::int as version,
    sum(case when action='STAGE' then quantity else -quantity end)::int units
    from sort_log where loc=$1 and carton is not null group by carton,sku
    having sum(case when action='STAGE' then quantity else -quantity end)>0 order by min(created),carton,sku`,
    loc,
  );
  const skus = [...new Set(bins.flatMap((b) => b.items.map((x) => x.skuId)))];
  const supply: Supply[] = await all(
    `select p.sku "skuId",coalesce(p.publisher,'') publisher,coalesce(s.units-s.held,0) free,
    coalesce((select sum(q.quantity)::bigint from procurement q
      where q.sku=p.sku and q.destination=$1 and q.approver is null and q.expected_at>now()
      and coalesce(q.parent_id,q.id) is distinct from $3::uuid
      and not exists (select 1 from purchase_draft_closures c where c.purchase_id=coalesce(q.parent_id,q.id))),0)::float8 pending,
    coalesce((select json_agg(json_build_object('quantity',i.remaining,'eta',
      (i.expected_at at time zone 'Asia/Kolkata')::date::text)) from incoming_lines i
      where i.sku=p.sku and i.destination=$1),'[]'::json) incoming
    from products p left join stock s on p.sku=s.sku and s.loc=$1 where p.sku=any($2) order by p.sku`,
    loc,
    skus,
    exclude,
  );
  return { location: loc, today: day(), bins, stacks, supply };
}

// Both callers hold the site lock. When reviewing an existing draft, leave
// only that draft out of pending supply. Other commitments still count.
export async function validateSchoolDraft(
  db: DB,
  id: string,
  b: {
    lines: { skuId: string; quantity: number }[];
    expectedAt: string;
    publisher: string;
  },
  exclude?: string,
) {
  const { all } = db;
  // Serialise with routing, recipe replacement, receipts and other drafts.
  await all(
    "select e.id from events e join recipes r on r.event=e.id join sort_bins b on b.recipe=r.id where b.loc=$1 order by e.id for share of e",
    id,
  );
  await all(
    "select sku from stock where loc=$1 and sku=any($2) order by sku for update",
    id,
    b.lines.map((l: { skuId: string }) => l.skuId),
  );
  const data = await state(db, id, exclude);
  const { needs, coverage } = allocate(
    data.bins,
    data.stacks,
    data.supply,
    data.today,
  );
  const arrival = new Date(Date.parse(b.expectedAt) + 19800000)
    .toISOString()
    .slice(0, 10);
  for (const line of b.lines) {
    const need = needs.find((n) => n.skuId === line.skuId);
    check(
      need &&
        need.publisher === b.publisher &&
        line.quantity <= draftLimit(need),
      "SHORTAGE_CHANGED",
      412,
    );
    check(
      line.quantity <= eligibleCopies(coverage, line.skuId, arrival),
      "ARRIVAL_AFTER_PACK_DATE",
      422,
    );
  }
}
