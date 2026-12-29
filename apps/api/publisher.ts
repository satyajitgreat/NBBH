import { matchesBookScan } from "./catalogue.js";
import { check, uuid, type DB } from "./core.js";

// Initial dispatch and redispatch use the same physical shipment references.
export async function reserveDispatch(db: DB, reference: string) {
  const ref = reference.toUpperCase();
  await db.all("select pg_advisory_xact_lock(hashtextextended($1,87105))", ref);
  check(
    !(await db.one(
      `select from publisher_dispatches where upper(reference)=$1
       union all select from replacement_resends where upper(reference)=$1`,
      ref,
    )),
    "NEW_DISPATCH_REQUIRED",
    422,
  );
  return ref;
}

export const replacementOps = new Set([
  "receivePublisherReplacement",
  "reviewPublisherReplacement",
  "resendPublisherReplacement",
]);

// Both staff screens read the same evidence. Never include prices or invoice
// balances in a warehouse response. The balance covers the entire order.
export function claimProjection(admin: "true" | "false" | "$1") {
  return `case when c.outcome='RETURN' then jsonb_build_object(
    'publisher',c.publisher,'order',c.purchase_reference,'dispatch',c.dispatch_reference,
    'replaced',c.replaced,'checking',c.checking,'credited',c.credited,
    'returned',c.returned,'disposed',c.disposed,
    'transit',case when c.dispatch_reference is null then 0 else
      c.quantity-c.replaced-c.checking-c.credited-c.returned-c.disposed end,
    'replacements',c.replacements,
    'accounts',case when ${admin} then (select jsonb_build_object(
      'invoice',b.invoice,'billedPaise',b.billed,'creditedPaise',b.credited,'paidPaise',b.paid,
      'balancePaise',b.balance,'notes',coalesce(c.history,'[]'::jsonb))
      from procurement p join purchase_balances b on b.id=coalesce(p.parent_id,p.id)
      where p.id=c.purchase_line) end
  ) end`;
}

// The caller already holds the case lock and has checked station and version.
// Only one parcel may be in review per claim. Like-for-like exchange moves
// existing value, without generating a second goods receipt or payable.
export async function replacement(db: DB, op: string, a: any, b: any, c: any) {
  const { one, all, move } = db;
  const transit = "publisher:" + c.id;
  if (op === "receivePublisherReplacement") {
    check(c.state === "DISPATCHED", "DISPATCH_REQUIRED");
    check(
      b.quantity <= c.quantity - c.credited - c.replaced,
      "EXCESS_REPLACEMENT",
      422,
    );
    const p = await one(
      "select barcode from products where sku=$1 for share",
      c.sku,
    );
    check(matchesBookScan(p.barcode, c.sku, b.barcode), "WRONG_BOOK", 422);
    const receipt = uuid();
    await all(
      `insert into publisher_replacements(id,case_id,publisher,reference,quantity,barcode,receiver,reason)
      values($1,$2,$3,$4,$5,$6,$7,$8)`,
      receipt,
      c.id,
      c.publisher,
      b.reference.toUpperCase(),
      b.quantity,
      b.barcode,
      a.uid,
      b.reason,
    );
    await move(transit, c.sku, -b.quantity, 0, "EXCHANGE:" + receipt);
    await move(
      "replacement:" + receipt,
      c.sku,
      b.quantity,
      0,
      "EXCHANGE:" + receipt,
    );
    return;
  }
  const parcel = c.replacements.find((r: any) => r.id === b.receipt.toLowerCase());
  check(
    parcel && !parcel.redispatch && parcel.quantity === c.checking,
    "CHECK_REPLACEMENT",
    422,
  );
  const bin = "replacement:" + parcel.id;
  if (op === "reviewPublisherReplacement") {
    check(
      c.state === "REPLACEMENT_REVIEW" && parcel.approved === null,
      "REVIEW_REQUIRED",
    );
    check(
      ![c.reported_by, c.sender, c.reviewer, parcel.receiver].includes(a.uid),
      "INDEPENDENT_REVIEW",
      403,
    );
    await one("select id from publishers where id=$1 for update", c.publisher);
    await all(
      "insert into replacement_reviews(receipt,reviewer,approved,reason) values($1,$2,$3,$4)",
      parcel.id,
      a.uid,
      b.approved,
      b.reason,
    );
    if (!b.approved) return; // Remains on the inspection shelf until physically handed back.
    await move(bin, c.sku, -parcel.quantity, 0, "ACCEPT-EXCHANGE:" + parcel.id);
    await move(
      c.loc,
      c.sku,
      parcel.quantity,
      0,
      "ACCEPT-EXCHANGE:" + parcel.id,
    );
    return;
  }
  check(
    op === "resendPublisherReplacement" &&
      c.state === "REPLACEMENT_REJECTED" &&
      parcel.approved === false,
    "CHECK_REPLACEMENT",
  );
  const ref = await reserveDispatch(db, b.reference);
  await all(
    "insert into replacement_resends(receipt,reference,sender) values($1,$2,$3)",
    parcel.id,
    ref,
    a.uid,
  );
  await move(bin, c.sku, -parcel.quantity, 0, "RESEND-EXCHANGE:" + parcel.id);
  await move(
    transit,
    c.sku,
    parcel.quantity,
    0,
    "RESEND-EXCHANGE:" + parcel.id,
  );
}
