import { supplierPositions } from "./register.js";
import { matchesBookScan } from "./catalogue.js";
import { check, type DB, uuid } from "./core.js";
import { openInspection } from "./inspection.js";
import { claimProjection } from "./publisher.js";

export const returnOps = new Set([
  "returnInventory",
  "searchReturn",
  "inspectReturn",
  "proposeReturnLoss",
  "reviewReturnLoss",
]);

async function queue(db: DB, a: any) {
  const { all } = db;
  const items = await all(
    `select q.id,q.transfer_id "transferId", q.origin,q.dispatch,q.receipt "returnRef",q.returned,
 coalesce(e.name,q.origin) school,coalesce(r.detail->>'classLabel','') grade,q.sku "skuId",
 j->>'title' title,coalesce(j->>'edition','') edition,coalesce(p.barcode,'')<>'' "hasBarcode",
 (j->>'quantity')::int expected,
 (select (x->>'quantity')::int from jsonb_array_elements(d.observed) x where x->>'skuId'=q.sku) observed,
 (select (x->>'quantity')::int from jsonb_array_elements(w.counted) x where x->>'skuId'=q.sku) counted,
 q.pool,q.quantity,q.remaining,q.pending,q.restocked,q.damaged,q.lost,q.proposed,q.publisher,q.version,
 coalesce(s.units,0) held,
 coalesce((select jsonb_agg(h order by h.created,h.id) from return_searches h where h.task=q.id),'[]') searches,
 coalesce((select jsonb_agg(jsonb_build_object(
 'id',c.id,'reference',c.reference,'quantity',c.quantity,'barcode',l.barcode,'condition',l.condition,'search',l.search,
 'actor',c.reported_by,'created',c.created,'reason',c.reason,'state',c.state,'version',c.version,
 'claim',${claimProjection("$1")},
 'reviewer',c.reviewer,'decision',c.decision,'decided',v.decided,'valuePaise',case when $1 then c.quantity*c.cost end)
 order by c.created,c.id)
 from return_inspections l join inspection_status c on c.id=l.inspection
 left join inspection_decisions v on v.case_id=c.id where l.task=q.id),'[]') inspections,
 coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'quantity',f.quantity,'search',f.search,
 'actor',f.actor,'reason',f.reason,'created',f.created,'approved',v.approved,'reviewer',v.reviewer,
 'decision',v.reason,'decided',v.created,'valuePaise',case when $1 then f.quantity*f.cost end)
 order by f.created,f.id)
 from return_losses f left join return_loss_reviews v on v.loss=f.id where f.task=q.id),'[]') losses
 from return_balances q join sealed_transfers t on t.id=q.transfer_id
 join delivery_rejections d on d.transfer_id=t.id join delivery_returns w on w.transfer_id=t.id
 join bags b on b.id=t.bag join recipes r on r.id=b.recipe join events e on e.id=t.origin
 join products p on p.sku=q.sku left join stock s on s.loc=q.bin and s.sku=q.sku
 cross join lateral jsonb_array_elements(b.items) j
 where ($1 or q.origin=$2) and j->>'skuId'=q.sku
 order by (q.remaining+q.pending>0) desc,q.returned desc,q.receipt,q.sku,q.pool`,
    a.role === "ADMIN",
    a.loc,
  );
  const valuation =
    a.role === "ADMIN"
      ? await db.one(`select
 (select coalesce(sum(units*cost),0)::float8 from stock join products using(sku)) inventory,
 (select coalesce(sum(balance),0)::float8 from (${supplierPositions}) positions) payable,
 (select coalesce(sum(case when credit='Payable' then amount else -amount end),0)::float8 from journal
   where credit='Payable' or debit='Payable') "payableLedger",
 (select coalesce(sum(case when debit='Inventory' then amount when credit='Inventory' then -amount else 0 end),0)::float8 from journal) ledger`)
      : null;
  return { items, valuation };
}

export async function returnInventory(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  version: number,
) {
  if (op === "returnInventory") return queue(db, a);
  const { one, all, move, post } = db,
    review = op === "reviewReturnLoss";
  // Lock first, then read balances in a fresh statement after any concurrent writer.
  check(
    await one(
      `select q.id from return_tasks q join sealed_transfers t on t.id=q.transfer_id
 where q.id=$1 and ($2 or t.origin=$3) for update of q`,
      id,
      review && a.role === "ADMIN",
      a.loc,
    ),
    "FORBIDDEN",
    403,
  );
  const q = await one("select * from return_balances where id=$1", id);
  check(q.version === version, "STALE_VERSION", 412);
  check(q.remaining > 0, "TASK_CLOSED");
  const stock = await one(
    "select units,held from stock where loc=$1 and sku=$2 for update",
    q.bin,
    q.sku,
  );
  check(
    stock && stock.units === q.remaining && !stock.held,
    "RETURN_BALANCE_CONFLICT",
  );
  const shortage = q.pool === "shortage";
  check(shortage || op === "inspectReturn", "SHORTAGE_REQUIRED", 422);
  const result = { taskId: q.id, id: uuid() };
  if (op === "searchReturn") {
    check(!q.proposed, "LOSS_REVIEW_PENDING");
    await all(
      "insert into return_searches(id,task,actor,place,reason) values($1,$2,$3,$4,$5)",
      result.id,
      q.id,
      a.uid,
      b.place,
      b.reason,
    );
    return result;
  }
  const search = shortage
    ? await one(
        "select id from return_searches where task=$1 order by created desc,id desc limit 1",
        q.id,
      )
    : null;
  check(!shortage || search, "SEARCH_REQUIRED");
  const product = await one(
    "select cost,barcode from products where sku=$1 for share",
    q.sku,
  );
  if (review) {
    const f = await one(
      `select * from return_losses where task=$1 and id=$2 and not exists(select from return_loss_reviews where loss=$2)`,
      q.id,
      b.loss,
    );
    check(f && f.quantity <= q.remaining, "NO_PENDING_LOSS");
    check(f.actor !== a.uid, "INDEPENDENT_REVIEW", 403);
    if (b.approved) {
      check(f.cost === product.cost, "COST_CHANGED");
      const source = "RETURN-LOSS:" + f.id;
      await move(q.bin, q.sku, -f.quantity, 0, source);
      await post(
        q.origin,
        source,
        "StockVariance",
        "Inventory",
        Number(f.cost) * f.quantity,
      );
    }
    await all(
      "insert into return_loss_reviews(loss,reviewer,approved,reason) values($1,$2,$3,$4)",
      f.id,
      a.uid,
      b.approved,
      b.reason,
    );
    return { ...result, id: f.id };
  }
  check(!q.proposed, "LOSS_REVIEW_PENDING");
  check(b.quantity <= q.remaining, "EXCESS_RETURN_QUANTITY", 422);
  if (op === "proposeReturnLoss") {
    check(
      Number(product.cost) > 0 &&
        Number.isSafeInteger(Number(product.cost) * b.quantity),
      "COST_REQUIRED",
      422,
    );
    await all(
      `insert into return_losses(id,task,search,quantity,cost,actor,reason)
    values($1,$2,$3,$4,$5,$6,$7)`,
      result.id,
      q.id,
      search.id,
      b.quantity,
      product.cost,
      a.uid,
      b.reason,
    );
    return result;
  }
  check(
    op === "inspectReturn" && matchesBookScan(product.barcode, q.sku, b.barcode),
    "WRONG_BOOK",
    422,
  );
  const code = "QC-" + result.id.toUpperCase();
  await openInspection(
    db,
    a,
    result.id,
    code,
    q.sku,
    b.quantity,
    shortage ? "RECOVERED" : "DELIVERY_RETURN",
    b.reason,
    q.bin,
  );
  await all(
    "insert into return_inspections(inspection,task,search,barcode,condition) values($1,$2,$3,$4,$5)",
    result.id,
    q.id,
    search?.id ?? null,
    b.barcode,
    b.condition,
  );
  return result;
}
