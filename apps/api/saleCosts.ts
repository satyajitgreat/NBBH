import { type DB, uuid, check } from "./core.js";

const gaps =
  "select loc,source,invoice,expected::float8 expected,booked::float8 booked from sale_cost_gaps";
const lines = `select h.id::text id,i.loc,i.number::text invoice,h.source,h.sku,h.units,(h.unit_cost*h.units)::float8 booked,s.purchase,s.reference,
 coalesce((select jsonb_agg(jsonb_build_object('purchase',a.purchase,'units',a.units,'reference',g.reference) order by a.seq) from supplier_parts a join landed_goods g on g.id=a.purchase where a.line=h.id),'[]') parts
from cost_history h join invoices i on i.id=h.invoice join events e on e.id=i.loc left join supplier_links s on s.line=h.id
where h.units>0 and exists(select from journal j where j.source=h.source and j.loc=i.loc and j.credit='Sales')`;
const purchases =
  "select id,reference,sku,publisher,units::float8 units,used::float8 used,landed::float8 landed from linked_basis";
export async function saleCosts(
  db: DB,
  op: string,
  uid: string,
  b: any,
  id: string,
  v: number,
) {
  const { one, all } = db;
  if (op === "saleCosts")
    return {
      gaps: await all(gaps + " order by loc,source"),
      lines: await all(lines + " order by h.id desc"),
      purchases: await all(purchases + " order by reference,sku"),
      requests:
        await all(`select q.id,q.reference,q.maker,q.reason,q.source,q.evidence->>'summary' summary,
 case when q.line is null then 'REPAIR' when q.purchase is null then 'UNLINK' when q.evidence ? 'parts' then 'SPLIT' else 'LINK' end action,
 case when r.request is null then 'PENDING' when r.approved then 'APPROVED' else 'DECLINED' end state,
 r.reviewer,r.reason decision,r.posting::text posting,case when r.request is null then 1 else 2 end version
 from sale_cost_requests q left join sale_cost_reviews r on q.id=r.request order by q.created desc`),
    };
  await one("select pg_advisory_xact_lock(57001,1)");
  await one("select pg_advisory_xact_lock(53001,1)");
  const propose = op === "requestSaleCost";
  const q = propose
    ? b
    : await one(
        "select * from sale_cost_requests q where id::text=lower($1) and not exists(select from sale_cost_reviews where request=q.id)",
        id,
      );
  if (!propose) {
    check(q && v === 1, "STALE_VERSION", 412);
    id = q.id;
    check(q.maker !== uid, "INDEPENDENT_REVIEW", 403);
  }
  let posting = null;
  const parts = propose
    ? q.parts?.map((p: any) => ({ ...p, purchase: p.purchase.toLowerCase() }))
    : q.evidence.parts;
  if (propose && parts) check(q.line && !q.purchase, "INVALID_SPLIT", 422);
  if (propose || b.approve) {
    let evidence;
    if (q.line) {
      const sale = await one(
        lines + " and h.id=$1 and h.source=$2",
        q.line,
        q.source,
      );
      check(sale, "SALE_LINE_REQUIRED", 422);
      if (propose && q.purchase) q.purchase = q.purchase.toLowerCase();
      if (!propose && !q.evidence.sale?.parts) delete sale.parts;
      if (parts) {
        check(
          new Set(parts.map((x: any) => x.purchase)).size === parts.length &&
            parts.reduce((n: number, x: any) => n + x.units, 0) === sale.units,
          "SPLIT_QUANTITIES",
          422,
        );
        check(
          !parts.every(
            (x: any, i: number) =>
              sale.parts[i]?.purchase === x.purchase &&
              sale.parts[i].units === x.units,
          ),
          "UNCHANGED_LINK",
        );
        const basis = [];
        for (const part of parts) {
          const p = await one(purchases + " where id=$1", part.purchase);
          check(p && p.sku === sale.sku, "MATCHED_SKU_REQUIRED", 422);
          const own =
            sale.parts.find((x: any) => x.purchase === p.id)?.units ?? 0;
          check(
            p.landed >= 0 && p.units >= p.used - own + part.units,
            "INSUFFICIENT_RETAINED_UNITS",
          );
          basis.push(p);
        }
        evidence = {
          sale,
          parts,
          basis,
          summary: [
            sale.loc,
            "Invoice " + sale.invoice,
            sale.sku + " × " + sale.units,
            "Previous " + (sale.reference ?? "unlinked"),
            ...basis.map(
              (p, i) =>
                p.publisher +
                " · " +
                p.reference +
                " × " +
                parts[i].units +
                " · " +
                p.landed +
                " paise / " +
                p.units +
                " retained",
            ),
          ].join(" · "),
        };
      } else {
        check(
          sale.parts?.length > 1 ||
            (sale.purchase ?? null) !== (q.purchase ?? null),
          "UNCHANGED_LINK",
        );
        const p = q.purchase
          ? await one(purchases + " where id=$1", q.purchase)
          : null;
        if (!propose && p && !q.evidence.p?.publisher) delete p.publisher;
        if (q.purchase) {
          check(p && p.sku === sale.sku, "MATCHED_SKU_REQUIRED", 422);
          check(
            p.landed >= 0 &&
              p.units >=
                p.used -
                  (sale.parts?.find((x: any) => x.purchase === p.id)?.units ??
                    0) +
                  sale.units,
            "INSUFFICIENT_RETAINED_UNITS",
          );
        }
        evidence = {
          sale,
          p,
          summary: [
            sale.loc,
            "Invoice " + sale.invoice,
            sale.sku + " × " + sale.units,
            "Booked " + sale.booked + " paise",
            sale.reference ?? "Unlinked",
            p
              ? p.reference +
                " · " +
                p.landed +
                " paise / " +
                p.units +
                " retained units · " +
                p.used +
                " linked"
              : "Remove link",
          ].join(" · "),
        };
      }
    } else {
      check(!q.purchase, "SALE_LINE_REQUIRED", 422);
      const g = await one(gaps + " where source=$1", q.source);
      check(g, "NO_COST_GAP");
      const delta = g.expected - g.booked;
      check(Number.isSafeInteger(delta) && delta !== 0, "BAD_AMOUNT", 422);
      evidence = {
        g,
        delta,
        summary: [
          g.loc,
          "Invoice " + g.invoice,
          "Recorded " + g.booked + " → " + g.expected + " paise",
          "COGS change " + delta + " paise",
        ].join(" · "),
      };
    }
    if (propose)
      return one(
        "insert into sale_cost_requests(id,reference,maker,reason,line,purchase,source,evidence) values($1,$2,$3,$4,$5,$6,$7,$8) returning id,1 version",
        uuid(),
        b.reference.toUpperCase(),
        uid,
        b.reason,
        b.line,
        b.purchase ?? parts?.[0].purchase,
        b.source,
        evidence,
      );
    check(
      (await one("select $1::jsonb=$2::jsonb ok", q.evidence, evidence)).ok,
      "STALE_VERSION",
      412,
    );
    if (evidence.delta) {
      const up = evidence.delta > 0;
      posting = (
        await one(
          "insert into journal(loc,source,debit,credit,amount) values($1,$2,$3,$4,$5) returning id",
          evidence.g.loc,
          "REPAIR:" + id,
          up ? "COGS" : "Inventory",
          up ? "Inventory" : "COGS",
          Math.abs(evidence.delta),
        )
      ).id;
    }
  }
  return one(
    "insert into sale_cost_reviews(request,reviewer,approved,reason,posting) values($1,$2,$3,$4,$5) returning request id,2 version",
    id,
    uid,
    b.approve,
    b.reason,
    posting,
  );
}
