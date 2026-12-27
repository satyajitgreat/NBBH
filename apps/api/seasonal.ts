import { z } from "zod";
import { check, type DB } from "./core.js";
import { seasonal } from "../../packages/seasonal.js";
const filters = z.strictObject({
  location: z.string().regex(/^[\w.-]{1,100}$/),
  cutoff: z.iso.date().optional(),
  after: z.string().min(1).max(100).optional(),
});
export async function seasonalReport(db: DB, query: unknown) {
  const { location, cutoff, after } = filters.parse(query);
  const day = await db.one(
    "select (now() at time zone 'Asia/Kolkata')::date::text today",
  );
  const end = cutoff ?? day.today;
  check(end <= day.today && end >= "1902-01-01", "INVALID_PERIOD", 422);
  const rows = await db.all(
    `with grouped as (
 select h.sku,(($1::date-1-(h.at at time zone 'Asia/Kolkata')::date)/7)::int w,sum(h.units) units
 from cost_history h join invoices i on i.id=h.invoice
 where i.loc=$2 and h.units>0 and h.at >= (($1::date-728)::timestamp at time zone 'Asia/Kolkata')
 and h.at < ($1::date::timestamp at time zone 'Asia/Kolkata') and ($3::text is null or h.sku>$3)
 group by 1,2)
 select sku,jsonb_object_agg(w,units::text) weekly from grouped group by sku order by sku limit 101`,
    end,
    location,
    after ?? null,
  );
  const items = rows.slice(0, 100).map((row) => {
    const units = Array.from({ length: 104 }, (_, n) =>
      Number(row.weekly[103 - n] ?? 0),
    );
    check(
      units.every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 99999999),
      "REPORT_VALUE_LIMIT",
      422,
    );
    return { sku: row.sku, units, ...seasonal(units) };
  });
  return {
    location,
    cutoff: end,
    items,
    nextCursor: rows.length > 100 ? items[99].sku : null,
  };
}
