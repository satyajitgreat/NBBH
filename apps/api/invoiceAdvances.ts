import { check, type DB } from "./core.js";
import { heldForReturn } from "./suppliers.js";

// Use the same serialization as trade settlements and supplier decisions.
// Resolve the invoice again under lock at independent approval.
export async function invoiceTarget(
  db: DB,
  batch: string,
  source: any,
  reference: string,
  amount: number,
  reversing = false,
) {
  const { one } = db;
  const ar =
    source.kind === "CUSTOMER_ADVANCE" || source.credit === "Receivable";
  if (ar) {
    const trade = await one(
      "select id,stock_from,channel from trade where reference=$1 and debtor=$2 and confirmed_by is not null for update",
      reference,
      source.code,
    );
    check(
      trade &&
        (trade.stock_from ??
          (trade.channel === "ROUTED" ? "trade" : "shop")) === source.loc,
      "ADVANCE_MISMATCH",
    );
    check(
      !(await one("select from disputed_routes where invoice=$1", trade.id)),
      "ROUTE_DISPUTED",
    );
    const invoice = await one(
      "select outstanding from exposure where id=$1",
      trade.id,
    );
    check(
      reversing || BigInt(invoice.outstanding) >= BigInt(amount),
      "OVER_SETTLEMENT",
    );
    await one(
      "update trade set version=version+1 where id=$1 returning id",
      trade.id,
    );
    return { tradeId: trade.id, purchaseId: null };
  }
  const po = await one(
    "select id,creator from procurement where reference=$1 and publisher=$2 and destination=$3 and parent_id is null for update",
    reference,
    source.code,
    source.loc,
  );
  check(po, "ADVANCE_MISMATCH");
  await one("select id from publishers where id=$1 for update", source.code);
  const due = await one(
    `select balance,${heldForReturn} pending from purchase_balances b where id=$1`,
    po.id,
  );
  check(due, "MATCHED_PURCHASE_REQUIRED");
  check(reversing || !due.pending, "PUBLISHER_RETURN_PENDING");
  check(reversing || BigInt(due.balance) >= BigInt(amount), "OVER_SETTLEMENT");
  const { reviewer } = await one(
    "select reviewer from control_reviews where batch=$1",
    batch,
  );
  check(
    reviewer !== po.creator &&
      !(await one(
        `select from receiving_notes n join procurement p on p.id=n.po_id
    where coalesce(p.parent_id,p.id)=$1 and n.receiver=$2`,
        po.id,
        reviewer,
      )),
    "INDEPENDENT_REVIEW",
    403,
  );
  return { tradeId: null, purchaseId: po.id };
}
