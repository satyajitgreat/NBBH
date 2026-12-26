import { check, uuid, type DB } from "./core.js";
import { purchasing } from "./purchasing.js";

export async function dockIssues(db: DB, loc: string) {
  return db.all(
    `select carton,line_no "lineNo",ordinal,carrier,lr,publisher,
    purchase_ref "purchaseReference",description,quantity,remaining,version,
    reported_by "reportedBy",checked_at "checkedAt",history,
    coalesce((select json_agg(json_build_object('skuId',p.sku,'remaining',p.quantity-p.received,
       'title',t.title) order by p.sku) from procurement p join products t on t.sku=p.sku
       where coalesce(p.parent_id,p.id)=x.purchase_id and p.cancelled_at is null and p.received<p.quantity),'[]'::json) outstanding
    from dock_issue_lines x where loc=$1
    order by (remaining>0) desc,pending desc,checked_at,ordinal,line_no`,
    loc,
  );
}
export async function handleDockIssue(
  db: DB,
  op: string,
  a: any,
  b: any,
  carton: string,
  version: number,
) {
  const { all, one } = db;
  const site = await one(
    "select loc from dock_issue_lines where carton=$1 and line_no=$2",
    carton,
    b.lineNo,
  );
  check(site && (a.role === "ADMIN" || site.loc === a.loc), "FORBIDDEN", 403);
  await all("select pg_advisory_xact_lock(hashtextextended($1,1))", site.loc);
  const issue = await one(
    "select * from dock_issue_lines where carton=$1 and line_no=$2",
    carton,
    b.lineNo,
  );
  check(issue.version === version, "STALE_VERSION", 412);
  check(issue.remaining > 0, "ISSUE_CLOSED");
  if (op === "proposeDockIssue") {
    check(a.role === "WAREHOUSE", "FORBIDDEN", 403);
    check(!issue.pending, "REVIEW_PENDING");
    check(b.quantity <= issue.remaining, "CHECK_ISSUE_QUANTITY", 422);
    const reference = b.reference.toUpperCase();
    check(
      !issue.history.some(
        (x: any) => x.reference === reference && x.approved !== false,
      ),
      "EVIDENCE_ALREADY_USED",
    );
    if (b.action === "RECOUNT") {
      check(
        await one(
          `select 1 from procurement where coalesce(parent_id,id)=$1 and sku=$2
        and approver is not null and cancelled_at is null and quantity-received>=$3 and matched_at is null`,
          issue.purchase_id,
          b.skuId,
          b.quantity,
        ),
        "CHECK_PO_BALANCE",
        422,
      );
    }
    const id = uuid();
    await all(
      `insert into dock_issue_proposals(id,carton,line_no,quantity,action,sku,reference,reason,actor)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      id,
      carton,
      b.lineNo,
      b.quantity,
      b.action,
      b.skuId,
      reference,
      b.reason,
      a.uid,
    );
    return { id };
  }
  check(
    op === "reviewDockIssue" && ["ADMIN", "MANAGER"].includes(a.role),
    "FORBIDDEN",
    403,
  );
  const p = await one(
    `select a.* from dock_issue_proposals a left join dock_issue_reviews r on r.proposal=a.id
    where a.carton=$1 and a.line_no=$2 and a.id=$3 and r.proposal is null for update of a`,
    carton,
    b.lineNo,
    b.proposalId,
  );
  check(
    p && issue.pending === 1 && p.quantity <= issue.remaining,
    "STALE_VERSION",
    412,
  );
  check(
    a.uid !== p.actor && a.uid !== issue.reported_by,
    "INDEPENDENT_REVIEW",
    403,
  );
  let receipt = null;
  if (b.approve && p.action === "RECOUNT") {
    // Only an authorised warehouse counter can attest to physical receipt.
    // Standard receiving still checks PO balance, independence, other cartons,
    // location, reserved copies, valuation, invoice and all journal entries.
    const receiver = await one(
      "select uid,role,loc from users where active and uid=$1 and role='WAREHOUSE' and loc=$2 for share",
      p.actor,
      site.loc,
    );
    check(receiver, "RECEIVER_REQUIRED", 422);
    const head = await one(
      "select version from procurement where id=$1 for update",
      issue.purchase_id,
    );
    receipt = "RC-" + p.id.toUpperCase();
    await purchasing(
      db,
      "acceptGoods",
      receiver,
      {
        reference: receipt,
        lines: [{ skuId: p.sku, quantity: p.quantity }],
      },
      issue.purchase_id,
      head.version,
    );
  }
  await all(
    `insert into dock_issue_reviews(proposal,reviewer,approved,reason,receipt) values($1,$2,$3,$4,$5)`,
    p.id,
    a.uid,
    b.approve,
    b.reason,
    receipt,
  );
  return { id: p.id, receipt };
}
