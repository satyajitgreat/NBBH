import {
  tradePageSize,
  tradeQuery,
} from "../../packages/contracts/tradeQuery.js";
import { settlementTerms } from "./routeAgreements.js";
import { type DB, uuid, check } from "./core.js";
export async function checkCredit(
  db: DB,
  debtorId: string,
  extra: bigint,
  grant?: { amount: string; expires: Date },
) {
  const debtor = await db.one(
    "select credit_limit from debtors where id=$1 for update",
    debtorId,
  );
  const { used } = await db.one(
    `select coalesce((select sum(outstanding) from exposure where debtor=$1 and confirmed_by is not null),0)
 +coalesce((select sum(balance) from opening_due where code=$1 and kind='AR'),0)
 +coalesce((select sum(amount) from credit_reserved where debtor=$1),0) used`,
    debtorId,
  );
  const excess = BigInt(used) + extra - BigInt(debtor.credit_limit);
  if (excess <= 0n) return 0n;
  // Posting a previously held invoice converts committed exposure to debt.
  if (extra === 0n) {
    const { covered } = await db.one(
      "select coalesce(sum(amount),0) covered from credit_relief where debtor=$1",
      debtorId,
    );
    check(excess <= BigInt(covered), "CREDIT_LIMIT");
    return 0n;
  }
  check(
    grant && excess <= extra && excess <= BigInt(grant.amount),
    "CREDIT_LIMIT",
  );
  check(grant!.expires.getTime() > Date.now(), "EXCEPTION_EXPIRED");
  return excess;
}
export async function trade(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
  exchangeCredit = 0,
) {
  const { one, all, move, post } = db;
  if (op === "tradeList") {
    const { account, q, scope, page, pendingPage } = tradeQuery.parse(b);
    const accounts = await all(
      `select debtor,
        coalesce(sum(outstanding) filter(where confirmed_by is not null),0)::text "postedPaise",
        coalesce(sum(outstanding) filter(where confirmed_by is not null
          and due_date < (now() at time zone 'Asia/Kolkata')::date),0)::text "overduePaise"
       from exposure group by debtor order by debtor`,
    );
    const rows = await all(
      `select e.*,
        (select jsonb_agg(jsonb_build_object('publisher',publisher,'remaining',remaining) order by publisher)
         from route_payables where trade_id=e.id and not needs_review) payables,
        (select jsonb_build_object('reference',reference,'methods',methods,'publishers',publishers,
          'valid',valid,'representative',representative) from current_route_terms
          where e.channel='ROUTED' and debtor=e.debtor and authority=e.authority) terms,
        (select reference from disputed_routes where invoice=e.id) dispute,
        t.stock_from, e.due_date::text as due_date, lines.lines,
        case when e.confirmed_by is null or e.outstanding=0 then 0
          else greatest(0,(now() at time zone 'Asia/Kolkata')::date-e.due_date) end as overdue_days
      from (
        select x.id,x.at,x.reference from trade x
        where ($1::text='' or x.debtor=$1)
          and ($2::text='' or strpos(lower(x.reference),lower($2))>0 or strpos(lower(x.debtor),lower($2))>0
            or exists(select 1 from trade_lines l where l.trade_id=x.id and strpos(lower(l.sku),lower($2))>0))
          and ($3::text='all' or ($3='review' and x.confirmed_by is null)
            or ($3 in ('outstanding','overdue') and x.confirmed_by is not null
              and ($3='outstanding' or x.due_date < (now() at time zone 'Asia/Kolkata')::date)
              and exists(select 1 from exposure balance where balance.id=x.id and balance.outstanding>0)))
        order by x.at desc,x.reference,x.id limit $4 offset $5
      ) page
      join exposure e on e.id=page.id
      join trade t on t.id=page.id
      join lateral (select lines from trade_totals where trade_id=page.id) lines on true
      order by page.at desc,page.reference,page.id`,
      account,
      q,
      scope,
      tradePageSize + 1,
      (Number(page) - 1) * tradePageSize,
    );
    const settlements = await all(
      `select c.*,
        (select string_agg(publisher||' INR '||(amount/100.0)::numeric(18,2),', ' order by publisher)
          from publisher_offsets where collection=c.id) allocations,
        (select reference from route_terms where id=c.terms_id) terms
       from collections c join trade t on t.id=c.trade_id
       where c.verifier is null and ($1::text='' or t.debtor=$1)
         and not exists(select from collection_declines where collection=c.id)
       order by c.at,c.reference,c.id limit $2 offset $3`,
      account,
      tradePageSize + 1,
      (Number(pendingPage) - 1) * tradePageSize,
    );
    return {
      accounts,
      items: rows.slice(0, tradePageSize),
      pending: settlements.slice(0, tradePageSize),
      hasMore: rows.length > tradePageSize,
      pendingMore: settlements.length > tradePageSize,
    };
  }
  if (op === "tradeDraft") {
    const { lines, invoice, cost, quantity } = await tradeTerms(db, b);
    const draft = await one(
      "insert into trade(id,debtor,channel,reference,sku,quantity,invoice,cost,due_date,proof,authority,created_by,stock_from) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id,version",
      uuid(),
      b.debtor,
      b.channel,
      b.reference,
      lines.length === 1 ? lines[0].skuId : null,
      quantity,
      invoice,
      cost,
      b.dueDate,
      b.proof,
      b.authority,
      a.uid,
      b.stockFrom,
    );
    for (const x of lines)
      await all(
        "insert into trade_lines values($1,$2,$3,$4,$5)",
        draft.id,
        x.skuId,
        x.quantity,
        x.unitPaise,
        x.costPaise,
      );
    return draft;
  }
  const c =
    op === "verifyCollection"
      ? await one("select * from collections where id=$1 for update", id)
      : null;
  if (op === "verifyCollection")
    check(
      c && !c.verifier && c.creator !== a.uid && v === 1,
      "INDEPENDENT_REVIEW",
    );
  if (c)
    check(
      !(await one("select from collection_declines where collection=$1", c.id)),
      "COLLECTION_DECLINED",
    );
  const t = await one(
    "select * from trade where id=$1 for update",
    c?.trade_id ?? id,
  );
  check(t && (c || t.version === v), "STALE_VERSION", 412);
  const loc = "trade/" + t.debtor;
  if (op === "tradeConfirm") {
    check(!t.confirmed_by && a.uid !== t.created_by, "INDEPENDENT_REVIEW");
    const held = await one(
      "select 1 from credit_deliveries d join credit_holds h using(request_id) where d.invoice_id=$1",
      t.id,
    );
    await checkCredit(
      db,
      t.debtor,
      held ? 0n : BigInt(t.invoice) - BigInt(exchangeCredit),
    );
    const totals = await one(
      "select lines from trade_totals where trade_id=$1 and units=$2 and billed=$3 and costs=$4",
      t.id,
      t.quantity,
      t.invoice,
      t.cost,
    );
    check(totals, "TRADE_LINE_MISMATCH");
    if (t.channel !== "ROUTED" || t.stock_from) {
      for (const line of totals.lines) {
        const rate = await one(
          "select cost from products where sku=$1 for share",
          line.skuId,
        );
        check(Number(rate.cost) === line.costPaise, "CHECK_COST");
        await move(
          t.stock_from ?? "shop",
          line.skuId,
          -line.quantity,
          held ? -line.quantity : 0,
          t.id,
        );
      }
    }
    await post(loc, t.id, "Receivable", "Sales", Number(t.invoice));
    await post(
      loc,
      t.id,
      "COGS",
      t.channel === "ROUTED" && !t.stock_from ? "Payable" : "Inventory",
      Number(t.cost),
    );
    return one(
      "update trade set confirmed_by=$2,version=version+1 where id=$1 returning id,version",
      id,
      a.uid,
    );
  }
  check(t.confirmed_by, "UNCONFIRMED");
  check(
    !(await one("select from disputed_routes where invoice=$1", t.id)),
    "ROUTE_DISPUTED",
  );
  const x = await one("select * from exposure where id=$1", t.id);
  const kind = c?.kind ?? b.kind,
    amount = Number(c?.amount ?? b.amountPaise);
  check(
    kind === "BANK" || (t.channel === "ROUTED" && t.authority !== "NONE"),
    "NO_AUTHORITY",
  );
  check(
    amount > 0 &&
      amount <=
        Number(
          kind === "REMIT" || kind === "SETOFF" ? x.custody : x.outstanding,
        ),
    "OVER_ALLOCATION",
  );
  const terms = await settlementTerms(db, t, c, b, kind, amount);
  if (!c) {
    const row = await one(
      "insert into collections(id,trade_id,kind,amount,reference,proof,creator,publisher,agreement,terms_id) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id,1 version",
      uuid(),
      id,
      kind,
      amount,
      b.reference,
      b.proof,
      a.uid,
      terms.parts.length === 1 ? terms.parts[0].publisher : null,
      b.agreement ?? null,
      terms.id,
    );
    for (const part of terms.parts)
      await all(
        "insert into publisher_offsets values($1,$2,$3)",
        row.id,
        part.publisher,
        part.amountPaise,
      );
    return row;
  }
  await post(
    loc,
    c.id,
    kind === "COLLECT" ? "Custody" : kind === "SETOFF" ? "Payable" : "Bank",
    kind === "REMIT" || kind === "SETOFF" ? "Custody" : "Receivable",
    amount,
  );
  await all("update collections set verifier=$2 where id=$1", id, a.uid);
  return one(
    "update trade set version=version+1 where id=$1 returning id,version",
    t.id,
  );
}

export async function tradeTerms(db: DB, b: any) {
  const { one, all } = db;
  check(!b.stockFrom || b.channel === "ROUTED", "INVALID_ROUTE", 422);
  const debtor = await one("select * from debtors where id=$1", b.debtor);
  check(
    debtor && debtor.kind === (b.channel === "ROUTED" ? "SCHOOL" : b.channel),
    "UNKNOWN_DEBTOR",
  );
  const lines: any[] = b.lines ?? [b];
  const ids = lines.map((x) => x.skuId);
  check(new Set(ids).size === ids.length, "DUPLICATE_SKU", 422);
  const products = await all(
    "select sku,cost from products where sku=any($1) order by sku for share",
    ids,
  );
  check(products.length === ids.length, "UNKNOWN_SKU", 422);
  const rates = new Map(products.map((p) => [p.sku, Number(p.cost)]));
  let invoice = 0,
    cost = 0,
    quantity = 0;
  for (const x of lines) {
    check(
      (b.channel === "ROUTED" && !b.stockFrom) ||
        rates.get(x.skuId) === x.costPaise,
      "CHECK_COST",
    );
    invoice += x.unitPaise * x.quantity;
    cost += x.costPaise * x.quantity;
    quantity += x.quantity;
  }
  check(
    Number.isSafeInteger(invoice) && Number.isSafeInteger(cost),
    "INVALID_TOTAL",
    422,
  );
  return { lines, invoice, cost, quantity };
}
