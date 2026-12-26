import { check, uuid, type DB } from "./core.js";
export const costOps = new Set([
  "allocateLegacyCost",
  "reviewLegacyCost",
  "costDesk",
  "proposePublisherTerm",
  "reviewPublisherTerm",
]);
export async function costing(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  const { one, all } = db;
  if (op === "costDesk")
    return {
      exceptions: await all(
        "select i.number::text invoice,d.loc,d.source,d.sku,d.units expected,d.moved,d.recorded from delivery_evidence d join invoices i on i.id=d.invoice where d.units<>d.moved or d.units<>d.recorded order by i.number,d.source,d.sku",
      ),
      unallocated: await all("select * from unallocated_sales order by bill"),
      allocations: await all(
        "select a.*,q.source from allocation_register a join allocation_requests q using(id) order by a.reference",
      ),
      items: await all(
        "select r.*,t.alternate from publisher_term_register r join publisher_terms t using(id) order by r.publisher,r.starts desc,r.reference",
      ),
      purchases: await all(
        `select p.reference,p.sku,c.edition,t.reference term,c.quantity,c.list_price::float8 "listPaise",c.standard::float8 "standardPaise",c.quoted::float8 "quotedPaise",p.unit_cost::float8 "agreedPaise",p.received from purchase_costs c join procurement p on p.id=c.purchase left join publisher_terms t on t.id=c.term order by c.created desc`,
      ),
      history: await all(
        `select h.id::text id,i.number::text invoice,h.source,h.sku,h.edition,h.units,h.unit_cost::float8 "unitPaise",h.basis,h.original::text original,i.loc from cost_history h join invoices i on i.id=h.invoice order by h.id desc limit 500`,
      ),
    };
  if (op === "allocateLegacyCost") {
    const rows = await all(
      "select * from unallocated_sales where invoice=$1 and ($2::text is null or source=$2)",
      b.invoice,
      b.source,
    );
    check(rows.length <= 1, "DELIVERY_SOURCE_REQUIRED", 422);
    const sale = rows[0];
    check(sale, "NO_UNALLOCATED_COST");
    const costs = new Map<string, number>(
      b.lines.map((x: any) => [x.sku, x.cost]),
    );
    const lines = sale.lines.map((x: any) => ({
      ...x,
      cost: costs.get(x.sku),
    }));
    check(
      lines.length === b.lines.length &&
        lines.every((x: any) => x.cost != null),
      "COST_LINES_REQUIRED",
      422,
    );
    const value = lines.reduce(
      (n: bigint, x: any) => n + BigInt(x.cost) * BigInt(x.units),
      0n,
    );
    check(
      sale.partial
        ? lines.every((x: any) => x.cost > 0) &&
            value <= BigInt(Number.MAX_SAFE_INTEGER) &&
            (!sale.totalPaise || value < BigInt(sale.totalPaise))
        : sale.totalPaise === 0
          ? lines.every((x: any) => x.cost > 0) &&
            value <= BigInt(Number.MAX_SAFE_INTEGER)
          : value === BigInt(sale.totalPaise),
      "COST_TOTAL_MISMATCH",
    );
    return one(
      "insert into allocation_requests(id,invoice,source,maker,reason,reference,lines,delivery_snapshot) values($1,$2,$3,$4,$5,$6,$7,$8) returning id,1 version",
      uuid(),
      b.invoice,
      sale.source,
      a.uid,
      b.reason,
      b.reference.toUpperCase(),
      JSON.stringify(lines),
      sale,
    );
  }
  if (op === "reviewLegacyCost") {
    const req = await one(
      "select * from allocation_requests where id=$1 for update",
      id,
    );
    check(
      req &&
        v === 1 &&
        !(await one("select from allocation_reviews where request=$1", id)),
      "STALE_VERSION",
      412,
    );
    check(req.maker !== a.uid, "INDEPENDENT_REVIEW", 403);
    if (b.approve) {
      await one(
        "select pg_advisory_xact_lock(hashtext($1))",
        "allocate:" + req.invoice,
      );
      check(
        await one(
          `select from unallocated_sales s where invoice=$1 and source=$2 and
          (case when $4::jsonb is not null then to_jsonb(s)=$4 else not partial and
           lines=(select jsonb_agg(l-'cost' order by l->>'sku') from jsonb_array_elements($3::jsonb) l)
           and ("totalPaise"=0 or "totalPaise"=(select sum((l->>'units')::numeric*(l->>'cost')::numeric) from jsonb_array_elements($3::jsonb) l)) end)`,
          req.invoice,
          req.source,
          JSON.stringify(req.lines),
          req.delivery_snapshot,
        ),
        "NO_UNALLOCATED_COST",
      );
      await recordCosts(
        db,
        req.invoice,
        req.source,
        req.lines,
        "REVIEWED_HISTORY",
      );
    }
    await all(
      "insert into allocation_reviews(request,reviewer,approved,reason) values($1,$2,$3,$4)",
      id,
      a.uid,
      b.approve,
      b.reason,
    );
    return { id, version: 2 };
  }
  if (op === "proposePublisherTerm") {
    check(
      b.starts <= b.ends &&
        b.minimum <= b.maximum &&
        (b.fixedPaise != null) !== (b.discountBps != null) &&
        (!b.edition || b.sku),
      "INVALID_TERMS",
      422,
    );
    check(
      await one("select id from publishers where id=$1", b.publisher),
      "UNKNOWN_PUBLISHER",
      422,
    );
    check(!b.alternate || b.sku, "ALTERNATE_SKU_REQUIRED", 422);
    if (b.sku)
      check(
        await one(
          "select sku from products where (publisher<>$1)=$3 and sku=$2",
          b.publisher,
          b.sku,
          !!b.alternate,
        ),
        "WRONG_PUBLISHER",
        422,
      );
    return one(
      `insert into publisher_terms(id,reference,publisher,sku,edition,starts,ends,minimum,maximum,fixed,discount,maker,reason,alternate)
values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id,1 version`,
      uuid(),
      b.reference.toUpperCase(),
      b.publisher,
      b.sku,
      b.edition,
      b.starts,
      b.ends,
      b.minimum,
      b.maximum,
      b.fixedPaise,
      b.discountBps,
      a.uid,
      b.reason,
      !!b.alternate,
    );
  }
  const t = await one(
    "select * from publisher_terms where id=$1 for update",
    id,
  );
  check(
    t &&
      v === 1 &&
      !(await one("select from publisher_term_reviews where term=$1", id)),
    "STALE_VERSION",
    412,
  );
  check(t.maker !== a.uid, "INDEPENDENT_REVIEW", 403);
  if (b.approve) {
    await one("select id from publishers where id=$1 for update", t.publisher);
    check(
      !(await one(
        `select from publisher_terms x join publisher_term_reviews r on r.term=x.id join publisher_terms y on y.id=$1
where r.approved and (x.publisher,x.sku,x.edition) is not distinct from (y.publisher,y.sku,y.edition)
and x.starts<=y.ends and x.ends>=y.starts and x.minimum<=y.maximum and x.maximum>=y.minimum`,
        id,
      )),
      "TERM_OVERLAP",
    );
  }
  await all(
    "insert into publisher_term_reviews(term,reviewer,approved,reason) values($1,$2,$3,$4)",
    id,
    a.uid,
    b.approve,
    b.reason,
  );
  return { id, version: 2 };
}
export async function quoteCost(db: DB, publisher: string, line: any) {
  const term = await db.one(
    `select t.id,t.fixed,t.discount,t.alternate from publisher_terms t join publisher_term_reviews r on t.id=r.term
where r.approved and t.publisher=$1 and (t.sku=$2 or t.sku is null) and (t.edition=$3 or t.edition is null)
and (now() at time zone 'Asia/Kolkata')::date between starts and ends and $4 between minimum and maximum
order by (t.edition is not null) desc,(t.sku is not null) desc limit 1`,
    publisher,
    line.skuId,
    line.edition,
    line.quantity,
  );
  const p = await db.one(
    "select price,cost from products where sku=$1",
    line.skuId,
  );
  const amount = term
    ? Number(
        term.fixed ??
          (BigInt(p.price) * BigInt(10000 - term.discount) + 5000n) / 10000n,
      )
    : Number(p.cost);
  check(Number.isSafeInteger(amount) && amount > 0, "INVALID_COST");
  return { term: term?.id, alternate: term?.alternate, amount, price: p.price };
}
export async function recordCosts(
  db: DB,
  invoice: string,
  source: string,
  lines: any[],
  basis: string,
) {
  await db.all(
    `insert into cost_history(invoice,source,sku,units,unit_cost,basis,edition)
select $1,$2,l.sku,l.units,l.cost,$4,l.edition from jsonb_to_recordset($3) l(sku text,units int,cost bigint,edition text)`,
    invoice,
    source,
    JSON.stringify(lines),
    basis,
  );
}
export async function returnCost(db: DB, loc: string, f: any, prior: number) {
  const sold = await db.all(
    "select * from cost_history where invoice=$1 and sku=$2 and units>0 order by id",
    f.invoice,
    f.sku,
  );
  let left = f.qty,
    total = 0;
  for (const x of sold) {
    if (prior >= x.units) {
      prior -= x.units;
      continue;
    }
    const n = Math.min(left, x.units - prior);
    prior = 0;
    await db.all(
      "insert into cost_history(invoice,source,sku,units,unit_cost,basis,original,edition) values($1,$2,$3,$4,$5,'RETURN',$6,$7)",
      f.invoice,
      f.id,
      f.sku,
      -n,
      x.unit_cost,
      x.id,
      x.edition,
    );
    total += n * Number(x.unit_cost);
    left -= n;
    if (!left) break;
  }
  check(!left, "HISTORICAL_COST_REQUIRED");
  await db.post(loc, f.id, "Inventory", "COGS", total);
  const current = await db.one(
    "select cost from products where sku=$1 for share",
    f.sku,
  );
  check(current?.cost != null, "COST_MISSING");
  await costVariance(db, loc, f.id, Number(current.cost) * f.qty - total);
}
export async function costVariance(
  db: DB,
  loc: string,
  source: string,
  delta: number,
) {
  await db.post(
    loc,
    "COST:" + source,
    delta > 0 ? "Inventory" : "CostVariance",
    delta > 0 ? "CostVariance" : "Inventory",
    Math.abs(delta),
  );
}
