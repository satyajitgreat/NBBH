import { reorder } from "../../packages/planning.js";
import type { DB } from "./core.js";
export async function proposals(all: DB["all"], sku: string | null = null) {
  const result = [];
  const surplus = new Map<string, number>();
  for (const row of await all(
    `select p.*,coalesce(d.waiting,0) waiting,inbound+coalesce(a.timely,0)::integer timely,coalesce(a.uncertain,0)::integer uncertain,coalesce(units-held,0) free,x.id,coalesce(w.spare,0) spare from policy p left join backorder_demand d using(loc,sku) left join stock using(loc,sku) left join shortages x using(loc,sku) left join (select sku,greatest(0,units-held-protected) spare from stock join policy using(loc,sku) where loc='warehouse') w using(sku)
left join lateral (
 select sum(remaining) filter(where expected_at>=now() and expected_at<=p.needed_by) timely,
 sum(remaining) filter(where expected_at<now() or p.needed_by is null or expected_at>p.needed_by) uncertain
 from scheduled_supply where destination=p.loc and sku=p.sku
) a on true where ($1::text is null or p.sku=$1) order by p.sku,p.loc`,
    sku,
  )) {
    // A title can be below its free-stock target before its last copy sells.
    // Never discard existing drafts, which must also refresh back to zero.
    if (row.free > 0 && !row.id && !row.waiting &&
        (row.target == null || row.free + row.timely >= row.target)) continue;
    const avail = surplus.get(row.sku) ?? row.spare;
    const { need, transfer, purchase } =
      row.target == null
        ? {
            need: row.waiting ? Math.max(0, row.waiting - row.timely) : null,
            transfer: 0,
            purchase: null,
          }
        : reorder(
            row.free,
            row.waiting,
            row.target,
            row.timely,
            row.loc === "warehouse" ? 0 : avail,
            row.pack,
            row.minimum_order,
          );
    surplus.set(row.sku, avail - transfer);
    result.push({ row, need, transfer, purchase });
  }
  return result;
}
