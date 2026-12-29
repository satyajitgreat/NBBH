import { offsetUndo } from "./routeAgreements.js";
import { checkCredit } from "./trade.js";
import { type DB, uuid, check } from "./core.js";

// Receipts on one invoice draw from the same custody balance. Only open
// requests need a separate deduction. Approved reversals are in exposure.
const custodyForReversals = `select e.id, e.custody,
 greatest(0, e.custody - coalesce(p.pending,0)) as available
 from exposure e left join (
   select c.trade_id,sum(r.amount) pending
   from collection_reversals r join collections c on c.id=r.collection
   where c.kind='COLLECT' and not exists(
     select from collection_reviews v where v.request=r.id
   ) group by c.trade_id
 ) p on p.trade_id=e.id`;

export async function collectionData(db: DB) {
  const items =
    await db.all(`select c.id,(select reference from route_terms where id=c.terms_id) terms,(select representative from route_terms where id=c.terms_id) representative,
 coalesce((select jsonb_agg(jsonb_build_object('publisher',publisher,'amountPaise',amount,'available',available) order by publisher) from route_offsets where collection=c.id),'[]') allocations,t.reference invoice,t.debtor,t.authority,c.publisher,c.agreement,c.at recorded,c.kind,c.reference,c.proof,c.creator maker,
 coalesce(c.verifier,d.reviewer) reviewer,d.reason,c.amount::float8 amount,
 case when d.collection is not null then 'DECLINED' when c.verifier is null then 'PENDING'
 when x.used=c.amount then 'REVERSED' when x.used>0 then 'PARTIAL' else 'POSTED' end state,
 case when c.verifier is null then 0 else (c.amount-x.used)::float8 end remaining,
 case when c.verifier is null or not exists(select from journal j where j.source=c.id::text and j.amount=c.amount and j.loc='trade/'||t.debtor) then 0
 when c.kind='COLLECT' then greatest(0,least(c.amount-x.reserved,coalesce(f.available,0)))::float8
 else greatest(0,c.amount-x.reserved)::float8 end available,
 1+x.n version
 from collections c join trade t on t.id=c.trade_id left join collection_declines d on d.collection=c.id
 left join (${custodyForReversals}) f on c.kind='COLLECT' and f.id=c.trade_id
 cross join lateral(select coalesce(sum(r.amount) filter(where v.approved),0) used,
 coalesce(sum(r.amount) filter(where v.approved is not false),0) reserved,count(*)::int n
 from collection_reversals r left join collection_reviews v on v.request=r.id where r.collection=c.id)x order by c.at desc,c.id`);
  const changes =
    await db.all(`select r.id,coalesce((select jsonb_agg(jsonb_build_object('publisher',publisher,'amountPaise',amount) order by publisher) from publisher_undos where request=r.id),'[]') allocations,t.reference invoice,c.kind,c.reference original,r.amount::float8 amount,
 r.reference,r.proof,r.maker,r.reason,v.reviewer,v.reason decision,v.journal_id::text journal,
 case when v.approved then 'APPROVED' when not v.approved then 'DECLINED' else 'PENDING' end state,
 case when v.request is null then 1 else 2 end version
 from collection_reversals r join collections c on c.id=r.collection join trade t on t.id=c.trade_id
 left join collection_reviews v on v.request=r.id order by r.created desc`);
  const disputes =
    await db.all(`select d.id,t.debtor,t.reference invoice,d.reference,d.maker,d.proof,d.reason,d.created,
 v.reviewer,v.reason decision,v.proof evidence,v.reviewed,case when v.dispute is null then 1 else 2 end version
 from route_disputes d join trade t on t.id=d.invoice left join route_resolutions v on v.dispute=d.id order by d.created desc`);
  return { items, changes, disputes };
}

export async function collectionChange(
  db: DB,
  op: string,
  uid: string,
  b: any,
  id: string,
  v: number,
) {
  if (op === "collectionDesk") return collectionData(db);
  id = id.toLowerCase();
  const { one, all } = db;
  if (op === "disputeRoute" || op === "resolveRoute") {
    const closing = op === "resolveRoute";
    const prior = closing
      ? await one("select * from route_disputes where id=$1", id)
      : null;
    if (closing) check(prior, "STALE_VERSION", 412);
    const invoice = await one(
      "select * from trade where id=$1 for update",
      prior?.invoice ?? id,
    );
    check(
      invoice?.confirmed_by && invoice.channel === "ROUTED",
      "ROUTED_INVOICE_REQUIRED",
    );
    const active = await one(
      "select * from disputed_routes where invoice=$1",
      invoice.id,
    );
    check(
      closing ? v === 1 && active?.id === id : v === invoice.version && !active,
      "STALE_VERSION",
      412,
    );
    await all("update trade set version=version+1 where id=$1", invoice.id);
    if (closing) {
      check(active.maker !== uid, "INDEPENDENT_REVIEW", 403);
      return one(
        "insert into route_resolutions(dispute,reviewer,reason,proof) values($1,$2,$3,$4) returning dispute id,2 version",
        id,
        uid,
        b.reason,
        b.proof,
      );
    }
    return one(
      "insert into route_disputes(id,invoice,reference,maker,proof,reason) values($1,$2,$3,$4,$5,$6) returning id,1 version",
      uuid(),
      id,
      b.reference.toUpperCase(),
      uid,
      b.proof,
      b.reason,
    );
  }
  const review = op === "reviewCollectionReversal";
  const req = review
    ? await one("select * from collection_reversals where id=$1 for update", id)
    : null;
  if (review) {
    check(
      req &&
        v === 1 &&
        !(await one("select from collection_reviews where request=$1", id)),
      "STALE_VERSION",
      412,
    );
    check(req.maker !== uid, "INDEPENDENT_REVIEW", 403);
  }
  const c = await one(
    "select * from collections where id=$1 for update",
    req?.collection ?? id,
  );
  check(
    c &&
      !(await one("select from collection_declines where collection=$1", c.id)),
    "STALE_VERSION",
    412,
  );
  const t = await one("select * from trade where id=$1 for update", c.trade_id);
  if (op === "declineCollection") {
    check(!c.verifier && v === 1, "STALE_VERSION", 412);
    check(c.creator !== uid, "INDEPENDENT_REVIEW", 403);
    return one(
      "insert into collection_declines(collection,reviewer,reason) values($1,$2,$3) returning collection id,2 version",
      id,
      uid,
      b.reason,
    );
  }
  check(c.verifier, "UNVERIFIED_COLLECTION");
  const amount = Number(req?.amount ?? b.amountPaise);
  let journal = null;
  if (!review || b.approve) {
    const prior = await one(
      `select count(*)::int n,coalesce(sum(r.amount) filter(where d.approved or ($2 and d.request is null)),0) used
 from collection_reversals r left join collection_reviews d on d.request=r.id where r.collection=$1`,
      c.id,
      !review,
    );
    if (!review) check(v === prior.n + 1, "STALE_VERSION", 412);
    check(amount <= Number(c.amount) - Number(prior.used), "OVER_REVERSAL");
    if (c.kind === "COLLECT") {
      // New proposals reserve room under the invoice lock. When reviewing,
      // check actual funds again, without deducting the proposal itself.
      const e = await one(custodyForReversals + " where e.id=$1", t.id);
      check(
        amount <= Number(review ? e.custody : e.available),
        "REVERSE_REMITTANCE_FIRST",
      );
    }
    const original = await one(
      "select * from journal where source=$1 and amount=$2 and loc=$3",
      c.id,
      c.amount,
      "trade/" + t.debtor,
    );
    check(
      original &&
        original.debit ===
          (c.kind === "COLLECT"
            ? "Custody"
            : c.kind === "SETOFF"
              ? "Payable"
              : "Bank") &&
        original.credit ===
          (c.kind === "REMIT" || c.kind === "SETOFF"
            ? "Custody"
            : "Receivable"),
      "MISSING_ORIGINAL",
    );
    const parts = await offsetUndo(db, c, req, b, amount);
    if (!review) {
      const ref = b.reference.toUpperCase();
      check(ref !== c.reference.toUpperCase(), "NEW_REFERENCE_REQUIRED", 422);
      await all("insert into customer_bank_refs values($1)", ref);
      const row = await one(
        "insert into collection_reversals(id,collection,reference,proof,amount,maker,reason) values($1,$2,$3,$4,$5,$6,$7) returning id,1 version",
        uuid(),
        id,
        ref,
        b.proof,
        amount,
        uid,
        b.reason,
      );
      for (const part of parts)
        await all(
          "insert into publisher_undos values($1,$2,$3)",
          row.id,
          part.publisher,
          part.amountPaise,
        );
      return row;
    }
    journal = (
      await one(
        "insert into journal(loc,source,debit,credit,amount) values($1,$2,$3,$4,$5) returning id",
        original.loc,
        id,
        original.credit,
        original.debit,
        amount,
      )
    ).id;
    await all("update trade set version=version+1 where id=$1", t.id);
  }
  const result = await one(
    "insert into collection_reviews(request,approved,reviewer,reason,journal_id) values($1,$2,$3,$4,$5) returning request id,2 version",
    id,
    b.approve,
    uid,
    b.reason,
    journal,
  );
  if (b.approve && (c.kind === "BANK" || c.kind === "COLLECT"))
    await checkCredit(db, t.debtor, 0n);
  return result;
}
