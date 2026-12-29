import { createHash } from "node:crypto";
import type { DB } from "./core.js";
import type {
  QuotationInput,
  QuotationResult,
} from "../../packages/contracts/quotation.js";

type Basis = QuotationResult["lines"][number];
function requireValue(ok: unknown, code = "QUOTE_TOO_LARGE"): asserts ok {
  if (!ok) throw Object.assign(new Error(code), { code, status: 422 });
}

// Keep all cash in paise. Match commission_due's half-up rounding on the
// cumulative eligible amount, including at the last affordable basis point.
const fee = (amount: number, bps: number) =>
  Number((BigInt(amount) * BigInt(bps) + 5000n) / 10000n);
function margin(value: number, sales: number) {
  const n =
    (BigInt(Math.abs(value)) * 10000n + BigInt(sales) / 2n) / BigInt(sales);
  return Number.isSafeInteger(Number(n)) ? Math.sign(value) * Number(n) : null;
}
function safe(value: number) {
  requireValue(Number.isSafeInteger(value) && value >= 0 && value <= 1e14);
  return value;
}

export function estimate(q: QuotationInput, lines: Basis[]): QuotationResult {
  let sets = 0,
    list = 0,
    cost = 0,
    books = 0;
  for (const row of q.source.kind === "manual" ? [q.source] : lines) {
    requireValue(row.booksPaise <= row.pricePaise, "QUOTE_BOOKS_EXCEED_PRICE");
    sets += row.sets;
    list = safe(list + safe(row.pricePaise * row.sets));
    cost = safe(cost + safe(row.costPaise * row.sets));
    books = safe(books + safe(row.booksPaise * row.sets));
  }
  const discount = fee(list, q.discountBps);
  const sales = list - discount;
  requireValue(sales > 0, "QUOTE_NO_SALES");
  const eligible =
    q.basis === "all" ? sales : books - fee(books, q.discountBps);
  const gross = sales - cost;
  const variable = safe(q.perSetPaise * sets);
  const before = gross - variable - q.fixedPaise;
  const commission = (rate: number) =>
    Math.min(q.capPaise ?? Infinity, fee(eligible, rate));
  const meets = (net: number, target: number) =>
    BigInt(net) * 10000n >= BigInt(sales) * BigInt(target);
  const scenario = (rateBps: number) => {
    const commissionPaise = commission(rateBps);
    const netPaise = before - commissionPaise;
    return {
      rateBps,
      commissionPaise,
      netPaise,
      marginBps: margin(netPaise, sales),
      meetsTarget: meets(netPaise, q.targetBps),
    };
  };
  // Binary search also handles plateaus from the cap and paise rounding.
  function ceiling(target: number) {
    if (!meets(before, target)) return null;
    let lo = 0,
      hi = 10000;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (meets(before - commission(mid), target)) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }
  const breakEvenBps = ceiling(0),
    targetLimitBps = ceiling(q.targetBps);
  const rates = new Set([
    0,
    Math.max(0, q.commissionBps - 500),
    q.commissionBps,
    Math.min(10000, q.commissionBps + 500),
    q.compareBps,
  ]);
  if (targetLimitBps !== null) rates.add(targetLimitBps);
  if (breakEvenBps !== null) rates.add(breakEvenBps);
  return {
    sets,
    listPaise: list,
    discountPaise: discount,
    salesPaise: sales,
    eligiblePaise: eligible,
    costPaise: cost,
    grossPaise: gross,
    grossMarginBps: margin(gross, sales),
    variablePaise: variable,
    fixedPaise: q.fixedPaise,
    breakEvenBps,
    targetLimitBps,
    proposed: scenario(q.commissionBps),
    comparison: scenario(q.compareBps),
    scenarios: [...rates].sort((a, b) => a - b).map(scenario),
    lines,
  };
}

// Include the ordered publication and product inputs even when changes
// offset one another in the displayed totals. Never store this on the offer.
function preview(
  q: QuotationInput,
  lines: Basis[],
  inputs: unknown[],
  schoolName: string | null = null,
) {
  const result = estimate(q, lines);
  const previewDigest = createHash("sha256")
    .update("school-quotation-v1\n")
    .update(JSON.stringify([q, inputs, result]))
    .digest("hex");
  return { ...result, previewDigest, schoolName };
}

export async function simulateQuotation(db: DB, q: QuotationInput) {
  if (q.source.kind === "manual") return preview(q, [], []);
  return (await publishedQuotation(db, q)).forecast;
}

type CatalogueLabel = {
  school: string;
  year: string | null;
  label: string;
  extras: boolean;
};

// Fetch the facts for the school copy in the same statement as the price and
// stock cost. The HTTP simulator returns only forecast, never the working rows.
export async function publishedQuotation(db: DB, q: QuotationInput) {
  if (q.source.kind !== "lists")
    throw new Error("Published booklists required");
  const { school, lines } = q.source;
  const ids = lines.map((x) => x.recipeId);
  requireValue(new Set(ids).size === ids.length, "QUOTE_DUPLICATE_LIST");
  // One snapshot for all selected lists. Prices are the school's published
  // prices. Unit costs are the product costs used at family handover.
  const rows = await db.all(
    `
    with chosen as materialized (
      select r.id, r.detail, r.shop_index, e.name,
        encode(sha256(convert_to(r.detail::text,'UTF8')),'hex') as publication
      from published_recipes r join family_events e on e.id=r.event and e.active
      where r.event=$1 and r.id=any($2::text[])
    )
    select r.id, r.name, r.publication, r.detail->>'academicYear' as year,
           r.shop_index->>'grade' as grade, r.detail->>'section' as section,
           r.detail->>'language2' as second_language, r.detail->>'language3' as third_language,
           r.detail->>'kind' as kind,
           (item->>'quantity')::int as units, (item->>'pricePaise')::bigint as price,
           coalesce((item->>'optional')::boolean,false) as optional,
           p.category,p.cost
    from chosen r
    cross join lateral jsonb_array_elements(r.detail->'items') with ordinality as x(item,position)
    left join products p on p.sku=item->>'skuId'
    order by r.id collate "C", x.position`,
    school,
    ids,
  );
  const labels = new Map<string, CatalogueLabel>();
  const selected = new Map<string, Basis>();
  const options = new Map(lines.map((x) => [x.recipeId, x]));
  const years = new Set<string>();
  for (const r of rows) {
    const line = options.get(r.id)!;
    if (!labels.has(r.id)) {
      labels.set(r.id, {
        school: r.name,
        year: r.year,
        label: [
          "Class " + r.grade,
          r.section,
          r.second_language,
          r.third_language,
          r.kind,
        ]
          .filter(Boolean)
          .join(" · "),
        extras: false,
      });
    }
    if (r.optional) labels.get(r.id)!.extras = true;
    if (r.optional && !line.includeOptional) continue;
    years.add(r.year);
    requireValue(r.cost != null && r.category != null, "QUOTE_COST_MISSING");
    requireValue(r.price != null && r.units > 0, "QUOTE_LIST_UNAVAILABLE");
    const row = selected.get(r.id) ?? {
      recipeId: r.id,
      sets: line.sets,
      pricePaise: 0,
      costPaise: 0,
      booksPaise: 0,
    };
    const price = safe(Number(r.price) * r.units);
    row.pricePaise = safe(row.pricePaise + price);
    row.costPaise = safe(row.costPaise + safe(Number(r.cost) * r.units));
    if (r.category === "books") row.booksPaise += price;
    selected.set(r.id, row);
  }
  requireValue(selected.size === lines.length, "QUOTE_LIST_UNAVAILABLE");
  requireValue(years.size === 1, "QUOTE_MIXED_YEARS");
  return { forecast: preview(
    q,
    ids.map((id) => selected.get(id)!),
    rows
      .filter((r) => !r.optional || options.get(r.id)!.includeOptional)
      .map((r) => [
        r.id,
        r.name,
        r.publication,
        r.category,
        r.cost,
        r.units,
        r.price,
      ]),
    rows[0].name,
  ), labels };
}
