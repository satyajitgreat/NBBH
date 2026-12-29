import { type DB, check, uuid } from "./core.js";
import { trade, tradeTerms, checkCredit } from "./trade.js";
import { packing } from "./packing.js";
import { workPageSize, workQuery } from "../../packages/contracts/workQuery.js";

const packOps = [
  "packingSlipExcel",
  "packingRequests",
  "requestPacking",
  "packingDecision",
  "fulfilPacking",
  "cancelPacking",
];
export const workOps = new Set([
  ...packOps,
  "creditQuoteExcel",
  "creditPickExcel",
  "challanExcel",
  "requestCreditException",
  "reviewCreditException",
  "reserveCredit",
  "releaseCredit",
  "creditQuotes",
  "quoteCredit",
  "quoteDecision",
  "acceptCreditQuote",
  "cancelCreditQuote",
  "deliverCreditQuote",
]);

async function packTerms(
  db: DB,
  loc: string,
  recipeId: string,
  target: number,
  exclude: string | null,
) {
  const { one, all } = db;
  await one("select id from events where id=$1 for update", loc);
  const recipe = await one(
    "select detail from published_recipes where id=$1 and event=$2",
    recipeId,
    loc,
  );
  check(recipe, "INVALID_RECIPE", 422);
  const pending = await all(
    "select detail,state from current_requests where loc=$1 and kind='PACK' and state in ('SUBMITTED','APPROVED') and id is distinct from $2",
    loc,
    exclude,
  );
  check(
    !pending.some((r) =>
      (r.detail.plans ?? [r.detail]).some((x: any) => x.recipeId === recipeId),
    ),
    "OPEN_PACKING_REQUEST",
  );
  const skus = recipe.detail.items.map((x: any) => x.skuId);
  await all(
    "select sku from stock where loc=$1 and sku=any($2) order by sku for update",
    loc,
    skus,
  );
  const desk = await packing(db, "packingDesk", { loc }, {}, "");
  const entry = desk.recipes.find((r: any) => r.id === recipeId);
  check(entry, "STALE_RECIPE", 412);
  const quantity = target - entry.sealed;
  check(quantity > 0 && quantity <= 50, "CHECK_UNCOVERED_TARGET", 422);
  const components = recipe.detail.items.map((item: any) => {
    const free = desk.stock.find((s: any) => s.sku === item.skuId)?.free ?? 0;
    const allocated = pending
      .filter((p) => p.state === "APPROVED")
      .reduce(
        (n, r) =>
          n +
          (r.detail.components.find((x: any) => x.skuId === item.skuId)
            ?.required ?? 0),
        0,
      );
    const required = item.quantity * quantity;
    check(free - allocated >= required, "STOCK_CONFLICT");
    return {
      skuId: item.skuId,
      title: item.title,
      edition: item.edition ?? null,
      free,
      allocated,
      required,
    };
  });
  return { recipeId, target, sealed: entry.sealed, quantity, components };
}

async function groupTerms(db: DB, loc: string, input: any, id: string | null) {
  if (!input.plans) return packTerms(db, loc, input.recipeId, input.target, id);
  const plans = [],
    components = new Map<string, any>();
  let quantity = 0;
  check(
    new Set(input.plans.map((x: any) => x.recipeId)).size ===
      input.plans.length,
    "DUPLICATE_RECIPE",
    422,
  );
  for (const x of input.plans) {
    const p = await packTerms(db, loc, x.recipeId, x.target, id);
    plans.push(p);
    quantity += p.quantity;
    check(quantity <= 50, "PACK_LIMIT", 422);
    for (const c of p.components) {
      const required = (components.get(c.skuId)?.required ?? 0) + c.required;
      check(c.free - c.allocated >= required, "STOCK_CONFLICT");
      components.set(c.skuId, { ...c, required });
    }
  }
  return { plans, quantity, components: Array.from(components.values()) };
}
export async function workOrders(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  const { one, all } = db;
  // Work requests and delivery paths both carry UUIDs. Keep movement keys canonical.
  if (id) id = id.toLowerCase();
  const isPack = packOps.includes(op),
    kind = isPack ? "PACK" : "QUOTE",
    admin = a.role === "ADMIN";
  if (op === "challanExcel" || op === "creditPickExcel") {
    const pick = op === "creditPickExcel";
    const order = await one(
      `select w.number,w.customer_order,w.detail,w.state,t.reference,t.proof,
 case when $3 then w.version else d.version end as version
 from current_requests w left join credit_deliveries d on d.request_id=w.id and not $3
 left join trade t on t.id=d.invoice_id
 where w.kind='QUOTE' and w.loc=$2 and (case when $3 then w.id else t.id end)::text=$1`,
      id,
      a.loc,
      pick,
    );
    check(order, "NOT_FOUND", 404);
    if (pick)
      check(
        ["RESERVED", "PARTIAL"].includes(order.state) &&
          (order.detail.channel !== "ROUTED"||order.detail.stockFrom),
        "NO_PICK",
      );
    const lines = await all(
      pick
        ? "select sku,available quantity from credit_picks where request_id=$1 and available>0 order by sku"
        : "select sku,quantity from trade_lines where trade_id=$1 order by sku",
      id,
    );
    if (pick) check(lines.length > 0, "NO_PICK");
    const { debtor, channel, stockFrom, titles } = order.detail;
    const bySku = new Map<string, string>(
      titles.map((p: { sku: string; title: string }) => [p.sku, p.title]),
    );
    const cartons = pick
      ? []
      : await all(
          "select reference,lines from delivery_cartons where invoice_id=$1 order by reference",
          id,
        );
    // Neither handover document needs negotiated prices or credit history.
    return {
      number: order.number,
      version: order.version,
      customerOrder: order.customer_order,
      reference: order.reference,
      proof: order.proof,
      debtor,
      channel,
      stockFrom,
      lines: lines.map(({ sku, quantity }) => ({ sku, title: bySku.get(sku), quantity })),
      cartons: cartons.map(({ reference, lines }) => ({
        reference,
        lines: lines.map(({ skuId, quantity }: { skuId: string; quantity: number }) => ({
          sku: skuId, title: bySku.get(skuId), quantity,
        })),
      })),
    };
  }
  if (op === "creditQuoteExcel" || op === "packingSlipExcel") {
    const r = await one(
      `select id,number,reference,version,loc,detail,expires,state,reason,created from current_requests
      where id::text=$1 and kind=$2 and (loc=$3 or $4)`,
      id,
      kind,
      a.loc,
      isPack && admin,
    );
    check(r, "NOT_FOUND", 404);
    check(
      (isPack
        ? ["APPROVED", "PACKED"]
        : [
            "APPROVED",
            "ACCEPTED",
            "CREDIT_REVIEW",
            "CREDIT_APPROVED",
            "CREDIT_DECLINED",
            "RESERVED",
            "PARTIAL",
            "RELEASED",
            "DELIVERED",
          ]
      ).includes(r.state),
      "REVIEW_REQUIRED",
    );
    if (isPack)
      return {
        ...r,
        labels: await all(
          "select bag,recipe from request_bags join bags on bags.id=bag where request_id=$1 order by recipe,bag",
          id,
        ),
      };
    // A customer quotation can be reprinted during a private credit review.
    // Only the agreed commercial fields cross into the document renderer.
    const titles = new Map<string, string>(
      r.detail.titles.map((p: { sku: string; title: string }) => [p.sku, p.title]),
    );
    const { number, reference, version, created, expires } = r;
    return {
      number,
      reference,
      version,
      created,
      expires,
      terms: r.reason,
      debtor: r.detail.debtor,
      dueDate: r.detail.dueDate,
      invoice: r.detail.invoice,
      lines: r.detail.lines.map(
        ({ skuId, quantity, unitPaise }: { skuId: string; quantity: number; unitPaise: number }) => ({
          skuId,
          title: titles.get(skuId),
          quantity,
          unitPaise,
        }),
      ),
    };
  }
  if (op === "packingRequests" || op === "creditQuotes") {
    const { q, scope, before } = workQuery.parse(b);
    // Select a bounded window before expanding histories, labels and balances.
    const rows = await all(
      `select r.id,r.version,r.loc,r.reference,r.maker,r.reason,r.state,r.expires,r.detail,
    r.kind||'-'||r.number "number",r.customer_order "customerOrder",r.invoice_id "invoiceId",
    (select jsonb_build_object('limitPaise',p.credit_limit,
    'usedPaise',coalesce((select sum(balance) from opening_due where code=p.id and kind='AR'),0)+coalesce((select sum(outstanding) from exposure where debtor=p.id and confirmed_by is not null),0)
    +coalesce((select sum(amount) from credit_reserved where debtor=p.id),0),
    'excessPaise',coalesce((select excess from credit_holds where request_id=r.id),0))
    from debtors p where p.id=r.detail->>'debtor') credit,
    case when r.state in ('ACCEPTED','CREDIT_REVIEW','CREDIT_APPROVED','CREDIT_DECLINED','RESERVED','PARTIAL') then
    coalesce((select jsonb_agg(jsonb_build_object('skuId',sku,'available',available,'free',free,'unallocated',unallocated) order by sku) from credit_picks where request_id=r.id),'[]') else '[]'::jsonb end "stockHolds",
    (select jsonb_build_object('amountPaise',e.amount,'expires',e.expires,'requester',d.actor,'reason',d.reason)
    from credit_exceptions e join work_decisions d using(request_id,version) where e.request_id=r.id order by e.version desc limit 1) "exception",
    coalesce((select amount from credit_reserved where request_id=r.id),0)::float8 "reservedPaise",
    coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'reference',t.reference,'proof',t.proof,'cartons',coalesce((select jsonb_agg(jsonb_build_object('reference',c.reference,'lines',c.lines) order by c.reference) from delivery_cartons c where c.invoice_id=t.id),'[]'),'confirmed',t.confirmed_by is not null,'lines',x.lines) order by d.version)
    from credit_deliveries d join trade t on t.id=d.invoice_id join trade_totals x on x.trade_id=t.id where d.request_id=r.id),'[]') deliveries,
    coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'recipeId',b.recipe,'items',b.items) order by b.id)
    from request_bags x join bags b on b.id=x.bag where x.request_id=r.id and b.loc=r.loc and b.consumed is null),'[]') bags,
    coalesce((select jsonb_agg(jsonb_build_object('actor',d.actor,'reason',d.reason,'posted',d.posted,'state',d.state) order by version)
    from work_decisions d where request_id=r.id),'[]') history
    from (
      select w.* from current_requests w
      where w.kind=$1 and (w.loc=$2 or $3)
        and ($4::bigint is null or w.number<$4::bigint)
        and ($5::boolean or w.state in ('SUBMITTED','APPROVED','ACCEPTED','CREDIT_REVIEW',
          'CREDIT_APPROVED','CREDIT_DECLINED','RESERVED','PARTIAL')
          or (w.state='DELIVERED' and exists(
            select 1 from credit_deliveries cd join trade t on t.id=cd.invoice_id
            where cd.request_id=w.id and t.confirmed_by is null)))
        and ($6::text='' or strpos(lower(w.reference),lower($6))>0
          or strpos(lower(w.kind||'-'||w.number),lower($6))>0
          or strpos(lower(w.loc),lower($6))>0
          or strpos(lower(w.customer_order),lower($6))>0
          or strpos(lower(w.detail->>'debtor'),lower($6))>0
          or strpos(lower(w.detail->>'recipeId'),lower($6))>0
          or exists(select 1 from jsonb_array_elements(w.detail->'plans') p
            where strpos(lower(p->>'recipeId'),lower($6))>0)
          or exists(select 1 from jsonb_array_elements(coalesce(w.detail->'lines',w.detail->'components')) item
            where strpos(lower(item->>'skuId'),lower($6))>0)
          or exists(select 1 from request_bags rb join bags bag on bag.id=rb.bag
            where rb.request_id=w.id and bag.loc=w.loc and bag.consumed is null
              and strpos(lower(rb.bag),lower($6))>0)
          or exists(select 1 from credit_deliveries cd join trade t on t.id=cd.invoice_id
            left join delivery_cartons c on c.invoice_id=t.id
            where cd.request_id=w.id and (strpos(lower(t.reference),lower($6))>0
              or strpos(lower(c.reference),lower($6))>0)))
      order by w.number desc limit $7
    ) r order by r.number desc`,
      kind,
      a.loc,
      isPack && admin,
      before ?? null,
      scope === "all",
      q,
      workPageSize + 1,
    );
    const items = rows.slice(0, workPageSize);
    if (rows.length <= workPageSize) return { items };
    return {
      items,
      nextBefore: items[items.length-1].number.slice(kind.length + 1),
    };
  }
  if (op === "requestPacking" || op === "quoteCredit") {
    check(Date.parse(b.expires) > Date.now(), "EXPIRED", 422);
    let detail;
    if (isPack) detail = await groupTerms(db, a.loc, b, null);
    else {
      const { invoice, cost, quantity } = await tradeTerms(db, b);
      check(
        await one(
          "select 1 where $1::date>=($2::timestamptz at time zone 'Asia/Kolkata')::date",
          b.dueDate,
          b.expires,
        ),
        "INVALID_DUE_DATE",
        422,
      );
      detail = {
        debtor: b.debtor,
        channel: b.channel,stockFrom:b.stockFrom,
        authority: b.authority,
        dueDate: b.dueDate,
        lines: b.lines,
        titles: await all(
          "select sku,title from products where sku=any($1) order by sku",
          b.lines.map((x: any) => x.skuId),
        ),
        invoice,
        cost,
        quantity,
      };
    }
    return one(
      "insert into work_requests(id,kind,loc,maker,reference,reason,detail,expires) values($1,$2,$3,$4,$5,$6,$7,$8) returning id,1 version",
      uuid(),
      kind,
      a.loc,
      a.uid,
      b.reference.toUpperCase(),
      b.reason,
      detail,
      b.expires,
    );
  }
  check(
    /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
    "INVALID_ID",
    422,
  );
  await one("select id from work_requests where id=$1 for update", id);
  const r = await one(
    "select * from current_requests where id=$1 and kind=$2 and (loc=$3 or $4)",
    id,
    kind,
    a.loc,
    isPack && admin,
  );
  check(r, "NOT_FOUND", 404);
  check(r.version === v, "STALE_VERSION", 412);
  const d = r.detail;
  async function record(
    state: string,
    reason: string,
    invoice: string | null = null,
  ) {
    // The current_requests view uses transaction time, which can predate a
    // long wait for inventory or the request lock. Accepted orders stay valid.
    if (["APPROVED", "ACCEPTED", "PACKED"].includes(state))
      check(r.expires.getTime() > Date.now(), "EXPIRED", 422);
    await all(
      "insert into work_decisions(request_id,version,actor,state,reason,customer_order,debtor,invoice_id) values($1,$2,$3,$4,$5,$6,$7,$8)",
      id,
      v,
      a.uid,
      state,
      reason,
      b.customerOrder?.toUpperCase() ?? null,
      b.customerOrder ? d.debtor : null,
      invoice,
    );
    return { id, version: v + 1 };
  }
  if (op === "cancelPacking" || op === "cancelCreditQuote") {
    check(admin || r.maker === a.uid, "FORBIDDEN", 403);
    check(["SUBMITTED", "APPROVED"].includes(r.state), "CLOSED_REQUEST");
    return record("CANCELLED", b.reason);
  }
  if (op === "packingDecision" || op === "quoteDecision") {
    check(r.state === "SUBMITTED", "CLOSED_REQUEST");
    check(r.maker !== a.uid, "INDEPENDENT_REVIEW", 403);
    if (!b.approve) return record("REJECTED", b.reason);
  }
  if (isPack) {
    check(op !== "fulfilPacking" || r.state === "APPROVED", "REVIEW_REQUIRED");
    const live = await groupTerms(db, r.loc, d, id);
    if ("plans" in live)
      check(
        live.plans.every(
          (p, i) =>
            p.quantity === d.plans[i].quantity &&
            p.components.every(
              (c: any, j: number) =>
                c.skuId === d.plans[i].components[j]?.skuId &&
                c.required === d.plans[i].components[j].required &&
                c.edition === d.plans[i].components[j].edition,
            ),
        ),
        "STALE_RECIPE",
        412,
      );
    check(
      live.quantity === d.quantity &&
        live.components.length === d.components.length &&
        live.components.every((x: any, i: number) => {
          const old = d.components[i];
          return (
            old.skuId === x.skuId &&
            old.edition === x.edition &&
            old.required === x.required
          );
        }),
      "STALE_RECIPE",
      412,
    );
    if (op === "packingDecision") return record("APPROVED", b.reason);
    const result = await packing(
      db,
      "bulkPack",
      a,
      {
        reason: "PACK-" + r.number,
        plans: (d.plans ?? [d]).map(({ recipeId, quantity }: any) => ({
          recipeId,
          quantity,
        })),
      },
      id,
    );
    for (const bag of result.items)
      await all("insert into request_bags values($1,$2)", id, bag.id);
    return {
      ...(await record("PACKED", "Sealed for independent inspection")),
      items: result.items,
    };
  }
  const unheld = ["ACCEPTED", "CREDIT_APPROVED", "CREDIT_DECLINED"].includes(
    r.state,
  );
  if (op === "requestCreditException") {
    check(unheld, "CUSTOMER_ORDER_REQUIRED");
    check(
      Date.parse(b.expires) > Date.now() && b.amountPaise <= d.invoice,
      "INVALID_EXCEPTION",
      422,
    );
    const next = await record("CREDIT_REVIEW", b.reason);
    await all(
      "insert into credit_exceptions values($1,$2,$3,$4)",
      id,
      v,
      b.amountPaise,
      b.expires,
    );
    return next;
  }
  if (op === "reviewCreditException") {
    check(r.state === "CREDIT_REVIEW", "NO_EXCEPTION");
    const proposal = await one(
      "select actor,expires from credit_exceptions join work_decisions using(request_id,version) where request_id=$1 and version=$2",
      id,
      v - 1,
    );
    check(proposal.actor !== a.uid, "INDEPENDENT_REVIEW", 403);
    check(
      !b.approve || proposal.expires.getTime() > Date.now(),
      "EXCEPTION_EXPIRED",
    );
    return record(b.approve ? "CREDIT_APPROVED" : "CREDIT_DECLINED", b.reason);
  }
  if (op === "releaseCredit") {
    // A short order can be closed before its first successful reservation.
    if (unheld || r.state === "CREDIT_REVIEW")
      return record("RELEASED", b.reason);
    check(["RESERVED", "PARTIAL"].includes(r.state), "NO_RESERVATION");
    check(
      !(await one(
        "select 1 from credit_deliveries d join trade t on t.id=d.invoice_id where d.request_id=$1 and t.confirmed_by is null",
        id,
      )),
      "POST_PENDING_DELIVERY",
    );
    if (d.channel !== "ROUTED"||d.stockFrom)
      for (const x of await all(
        "select sku,available remaining from credit_picks where request_id=$1 and available>0 order by sku",
        id,
      ))
        await db.move(d.stockFrom??"shop", x.sku, 0, -x.remaining, "credit-release:" + id);
    return record("RELEASED", b.reason);
  }
  await tradeTerms(db, d);
  if (op === "quoteDecision") return record("APPROVED", b.reason);
  if (op === "acceptCreditQuote") {
    check(r.state === "APPROVED", "REVIEW_REQUIRED");
    return record("ACCEPTED", b.reason);
  }
  check(
    unheld || ["RESERVED", "PARTIAL"].includes(r.state),
    "CUSTOMER_ORDER_REQUIRED",
  );
  const reserving = op === "reserveCredit";
  if (unheld) {
    const grant =
      r.state === "CREDIT_APPROVED"
        ? await one(
            "select * from credit_exceptions where request_id=$1 and version=$2",
            id,
            v - 2,
          )
        : undefined;
    const excess = await checkCredit(db, d.debtor, BigInt(d.invoice), grant);
    await all(
      "insert into credit_holds(request_id,actor,exception_version,excess) values($1,$2,$3,$4)",
      id,
      a.uid,
      excess > 0n ? grant.version : null,
      excess.toString(),
    );
  }
  if (unheld || reserving) {
    if (d.channel === "ROUTED"&&!d.stockFrom)
      check(unheld && (!reserving || !b.lines), "INVALID_ROUTED_HOLD", 422);
    else {
      const pending = await all(
        "select * from credit_picks where request_id=$1 and unallocated>0 order by sku",
        id,
      );
      const wanted =
        reserving && b.lines
          ? b.lines
          : pending.map((x) => ({ skuId: x.sku, quantity: x.unallocated }));
      check(wanted.length, "ALREADY_RESERVED");
      check(
        new Set(wanted.map((x: any) => x.skuId)).size === wanted.length,
        "DUPLICATE_SKU",
        422,
      );
      const source = (unheld ? "credit-hold:" : "credit-topup:") + id + ":" + v;
      for (const x of [...wanted].sort((a, b) =>
        a.skuId < b.skuId ? -1 : 1,
      )) {
        const p = pending.find((y) => y.sku === x.skuId);
        check(p && p.unallocated >= x.quantity, "OVER_RESERVATION", 422);
        await db.move(d.stockFrom??"shop", x.skuId, 0, x.quantity, source);
        await all(
          "insert into credit_allocations values($1,$2,$3,$4,$5)",
          id,
          v,
          x.skuId,
          x.quantity,
          source,
        );
      }
    }
    if (reserving)
      return record(r.state === "PARTIAL" ? "PARTIAL" : "RESERVED", b.reason);
  }
  const open = await all(
    "select sku,remaining from credit_remaining where request_id=$1 and remaining>0 order by sku",
    id,
  );
  const picks = await all(
    "select sku,available from credit_picks where request_id=$1",
    id,
  );
  const selected =
    b.lines ?? open.map((x) => ({ skuId: x.sku, quantity: x.remaining }));
  if (b.cartons) {
    check(d.channel === "WHOLESALE", "WHOLESALE_ONLY", 422);
    const totals = new Map<string, number>();
    for (const c of b.cartons) {
      check(
        new Set(c.lines.map((x: any) => x.skuId)).size === c.lines.length,
        "DUPLICATE_SKU",
        422,
      );
      for (const l of c.lines)
        totals.set(l.skuId, (totals.get(l.skuId) ?? 0) + l.quantity);
    }
    check(
      totals.size === selected.length &&
        selected.every((x: any) => totals.get(x.skuId) === x.quantity),
      "CARTON_MISMATCH",
      422,
    );
  }
  const lines = selected.map((x: any) => {
    const balance = open.find((y) => y.sku === x.skuId);
    check(balance && x.quantity <= balance.remaining, "OVER_DELIVERY", 422);
    if (d.channel !== "ROUTED"||d.stockFrom)
      check(
        picks.find((p) => p.sku === x.skuId)?.available >= x.quantity,
        "UNRESERVED_STOCK",
      );
    return {
      ...d.lines.find((y: any) => y.skuId === x.skuId),
      quantity: x.quantity,
    };
  });
  const complete = open.every((x) =>
    lines.some((l: any) => l.skuId === x.sku && l.quantity === x.remaining),
  );
  const invoice = await trade(
    db,
    "tradeDraft",
    a,
    { ...d, lines, reference: b.reference.toUpperCase(), proof: b.proof },
    "",
    0,
  );
  const next = await record(
    complete ? "DELIVERED" : "PARTIAL",
    b.proof,
    complete ? invoice.id : null,
  );
  await all(
    "insert into credit_deliveries values($1,$2,$3,$4)",
    invoice.id,
    id,
    v,
    b.proof.toUpperCase(),
  );
  for (const c of b.cartons ?? [])
    await all(
      "insert into delivery_cartons values($1,$2,$3)",
      c.reference.toUpperCase(),
      invoice.id,
      JSON.stringify(c.lines),
    );
  return {
    ...next,
    invoiceId: invoice.id,
  };
}
