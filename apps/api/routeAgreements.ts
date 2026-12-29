import { reviewReference, validateEvidence } from "./routeChecks.js";
import { type DB, check, uuid } from "./core.js";

export async function routeRegister(db: DB) {
  const items =
    await db.all(`select a.*,a.expires::text expires,a.issued::text issued,i.reference identity_ref,i.display_name,d.reviewer,d.decision,d.reviewed,
 case when d.approved=false then 'DECLINED' when d.approved is null then 'PENDING'
 when c.id<>a.id then 'SUPERSEDED' when cardinality(a.methods)=0 then 'SUSPENDED' when a.expires<(now() at time zone 'Asia/Kolkata')::date then 'EXPIRED' when not c.valid then 'REVALIDATE' else 'ACTIVE' end state,
 case when d.proposal is null then 1 else 2 end version
 from route_terms a left join route_decisions d on d.proposal=a.id
 left join current_route_terms c using(debtor,authority) left join route_checks i on i.id=a.identity_id order by a.created desc`);
  const balances =
    await db.all(`select t.reference invoice,t.debtor,t.authority,t.due_date::text due,p.publisher,
 p.cost::float8 cost,p.applied::float8 applied,p.remaining::float8 remaining
 from route_payables p join trade t on t.id=p.trade_id order by due,invoice,p.publisher`);
  // Net reversals against their original receipt, then consume the oldest receipts first.
  const exposure = await db.all(`with receipts as (
 select c.trade_id,c.id,j.at,c.amount-coalesce((select sum(r.amount) from collection_reversals r
 join collection_reviews v on v.request=r.id and v.approved where r.collection=c.id),0) net
 from collections c join collection_events j on j.id=c.id where c.kind='COLLECT' and c.verifier is not null
 ), aged as (
 select *,sum(net) over(partition by trade_id order by at,id) cumulative from receipts
 )
 select e.reference invoice,e.debtor,e.authority,a.representative,e.due_date::text due,
 e.outstanding::float8 debt,e.custody::float8 custody,e.remitted::float8 remitted,e.offset_amount::float8 applied,
 (select greatest(0,(now() at time zone 'Asia/Kolkata')::date-(r.at at time zone 'Asia/Kolkata')::date)
 from aged r where r.trade_id=e.id and r.cumulative>e.remitted+e.offset_amount and r.net>0 order by r.at,r.id limit 1) days
 from exposure e left join current_route_terms a using(debtor,authority)
 where e.channel='ROUTED' and e.confirmed_by is not null order by days desc nulls last,due,invoice`);
  return { items: items.map(reviewReference), balances, exposure };
}

export async function routeAgreement(
  db: DB,
  op: string,
  uid: string,
  b: any,
  id: string,
  v: number,
) {
  if (op === "routeAgreements") return routeRegister(db);
  const { one } = db;
  const review = op === "reviewRouteTerms";
  const p = review
    ? await one(
        "select *,issued::text issued,expires::text expires from route_terms where id=$1 for update",
        id,
      )
    : b;
  if (review) {
    check(
      p &&
        v === 1 &&
        !(await one("select from route_decisions where proposal=$1", id)),
      "STALE_VERSION",
      412,
    );
    check(p.maker !== uid, "INDEPENDENT_REVIEW", 403);
  }
  if (!review || b.approve) {
    check(
      p.fingerprint && (!review || p.fingerprint === b.fingerprint),
      "DOCUMENT_MISMATCH",
      422,
    );
    await validateEvidence(db, p);
    check(
      p.authority.toUpperCase() !== "NONE" &&
        (await one(
          "select from debtors where id=$1 and kind='SCHOOL' for update",
          p.debtor,
        )),
      "CHECK_SCHOOL_AUTHORITY",
    );
    const old = await one(
      "select * from current_route_terms where debtor=$1 and authority=$2",
      p.debtor,
      p.authority,
    );
    check(
      (old?.revision ?? 0) + (review ? 1 : 0) === p.revision,
      "STALE_VERSION",
      412,
    );
    check(old||p.methods.length,"UNKNOWN_AUTHORITY");
    check(
      !old || old.representative === p.representative,
      "NEW_AUTHORITY_REQUIRED",
    );
    check(
      await one(
        "select 1 where $1::date >= (now() at time zone 'Asia/Kolkata')::date",
        p.expires,
      ),
      "EXPIRED_TERMS",
    );
    check(
      p.methods.length === new Set(p.methods).size &&
        p.methods.includes("SETOFF") === p.publishers.length > 0 &&
        (!p.publishers.length ||
          (
            await one(
              "select count(*)::int n from publishers where id=any($1::text[])",
              p.publishers,
            )
          ).n === p.publishers.length),
      "CHECK_METHODS",
      422,
    );
    check(
      !(await one(
        "select from route_checks where fingerprint=$1 and kind='IDENTITY'",
        p.fingerprint,
      )),
      "DISTINCT_EVIDENCE_REQUIRED",
      422,
    );
    if (p.methods.length) {
      const identity = await one(
        "select *,expires::text expires from route_identities where debtor=$1 and authority=$2 and representative=$3 and valid",
        p.debtor,
        p.authority,
        p.representative,
      );
      check(
        identity && (!review || identity.id === p.identity_id),
        "VERIFIED_REPRESENTATIVE_REQUIRED",
      );
      check(identity.expires >= p.expires, "AGREEMENT_OUTLASTS_IDENTITY", 422);
      p.identity_id = identity.id;
    }
  }
  if (review)
    return one(
      "insert into route_decisions(proposal,reviewer,approved,decision) values($1,$2,$3,$4) returning proposal id,2 version",
      id,
      uid,
      b.approve,
      b.reason,
    );
  return one(
    "insert into route_terms(id,reference,debtor,authority,representative,methods,publishers,expires,revision,maker,proof,reason,identity_id,issuer,issued,fingerprint) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning id,1 version",
    uuid(),
    p.reference,
    p.debtor,
    p.authority,
    p.representative,
    p.methods,
    p.publishers,
    p.expires,
    p.revision + 1,
    uid,
    p.proof,
    p.reason,
    p.identity_id ?? null,
    p.issuer,
    p.issued,
    p.fingerprint,
  );
}

export async function settlementTerms(
  db: DB,
  t: any,
  c: any,
  b: any,
  kind: string,
  amount: number,
) {
  const { one, all } = db;
  const input = c ?? b;
  if (kind !== "SETOFF")
    check(
      !input.publisher && !input.agreement && !b.allocations,
      "UNEXPECTED_AGREEMENT",
      422,
    );
  if (t.channel !== "ROUTED") return { id: null, parts: [] };
  await one("select from debtors where id=$1 for share", t.debtor);
  const terms = await one(
    "select * from current_route_terms where debtor=$1 and authority=$2",
    t.debtor,
    t.authority,
  );
  if (!terms && kind === "BANK" && t.authority === "NONE")
    return { id: null, parts: [] };
  if (terms && !terms.methods.length) check(false, "METHOD_NOT_ALLOWED");
  check(terms?.valid, "ACTIVE_AGREEMENT_REQUIRED");
  if (c) check(c.terms_id === terms.id, "AGREEMENT_CHANGED");
  check(
    kind === "COLLECT"
      ? terms.methods.some(
          (m: string) => m === "REMIT" || (m === "SETOFF" && !t.stock_from),
        )
      : terms.methods.includes(kind),
    "METHOD_NOT_ALLOWED",
  );
  if (kind !== "SETOFF") return { id: terms.id, parts: [] };
  check(
    !t.stock_from && input.agreement === terms.reference,
    "DIRECT_AGREEMENT_REQUIRED",
    422,
  );
  check(c || !(b.allocations && b.publisher), "CHECK_PUBLISHER", 422);
  const parts = c
    ? await all(
        'select publisher,amount::float8 "amountPaise" from publisher_offsets where collection=$1',
        c.id,
      )
    : (b.allocations ?? [{ publisher: b.publisher, amountPaise: amount }]);
  checkParts(parts, amount);
  const limits = await all(
    "select * from route_payables where trade_id=$1",
    t.id,
  );
  for (const part of parts) {
    const limit = limits.find((x) => x.publisher === part.publisher);
    check(
      limit && terms.publishers.includes(part.publisher),
      "CHECK_PUBLISHER",
    );
    check(!limit.needs_review, "REVIEW_PUBLISHER_FIRST");
    check(part.amountPaise <= Number(limit.remaining), "EXCEEDS_ROUTE_PAYABLE");
  }
  check(
    await one(
      "select from journal where source=$1 and loc=$2 and debit='COGS' and credit='Payable' and amount=$3",
      t.id,
      "trade/" + t.debtor,
      t.cost,
    ),
    "EXCEEDS_ROUTE_PAYABLE",
  );
  return { id: terms.id, parts };
}

export function checkParts(parts: any[], amount: number) {
  check(
    parts.length > 0 &&
      new Set(parts.map((x) => x.publisher)).size === parts.length &&
      parts.reduce((n, x) => n + x.amountPaise, 0) === amount,
    "CHECK_PUBLISHER_TOTAL",
    422,
  );
}

export async function offsetUndo(
  db: DB,
  c: any,
  req: any,
  b: any,
  amount: number,
) {
  if (c.kind !== "SETOFF") {
    check(!b.allocations, "UNEXPECTED_ALLOCATION", 422);
    return [];
  }
  const rows = await db.all(
    "select * from route_offsets where collection=$1",
    c.id,
  );
  const parts = req
    ? await db.all(
        'select publisher,amount::float8 "amountPaise" from publisher_undos where request=$1',
        req.id,
      )
    : (b.allocations ??
      (rows.length === 1
        ? [{ publisher: rows[0].publisher, amountPaise: amount }]
        : []));
  checkParts(parts, amount);
  for (const part of parts) {
    const row = rows.find((x) => x.publisher === part.publisher);
    check(
      row &&
        part.amountPaise <=
          (req
            ? Number(row.amount) - Number(row.reversed)
            : Number(row.available)),
      "OVER_PUBLISHER_REVERSAL",
    );
  }
  return parts;
}
