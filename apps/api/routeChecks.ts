import { check, uuid, type DB } from "./core.js";

// The full value is the evidence expected from the independent reviewer.
// A previously reviewed document can also support a later proposal.
export function reviewReference<T extends { state: string; fingerprint: string | null }>(row: T) {
  return {
    ...row,
    fingerprint: row.fingerprint === null ? null :
      row.state === "PENDING" ? "WITHHELD" : row.fingerprint.slice(0, 12),
  };
}

export async function checkRegister(db: DB) {
  const lines =
    await db.all(`select l.trade_id invoice,t.reference,t.debtor,l.sku,l.original,l.publisher,
 (l.quantity*l.cost_paise)::float8 cost,l.revision,l.needs_review from mapped_route_lines l join trade t on t.id=l.trade_id order by t.reference,l.sku`);
  const items =
    await db.all(`select c.*,c.issued::text issued,c.expires::text expires,t.reference invoice_ref,f.reviewer,f.decision,f.reviewed,
 case when f.proposal is null then 1 else 2 end version,
 case when f.proposal is null then 'PENDING' when not f.approved then 'DECLINED'
 when c.kind='MAPPING' then case when m.revision=c.revision then 'CURRENT' else 'SUPERSEDED' end
 when i.id is distinct from c.id then 'SUPERSEDED' when c.disabled then 'DISABLED' when not i.valid then 'EXPIRED' else 'VERIFIED' end state
 from route_checks c left join route_findings f on f.proposal=c.id left join trade t on t.id=c.invoice
 left join route_identities i on i.authority=c.authority and i.debtor=c.debtor
 left join mapped_route_lines m on m.trade_id=c.invoice and m.sku=c.sku order by c.created desc`);
  return { items: items.map(reviewReference), lines };
}

export async function validateEvidence(db: DB, p: any) {
  check(
    p.proof.toUpperCase() !== "NONE" && p.issued && !p.issued.startsWith("0000-") &&
      !p.expires?.startsWith("0000-") &&
      (await db.one(
        "select 1 where $1::date <= (now() at time zone 'Asia/Kolkata')::date",
        p.issued,
      )),
    "CHECK_DOCUMENT",
    422,
  );
  // Identity checks and agreements occupy separate tables. Serialize the
  // cross-table evidence check even for different debtor accounts.
  await db.one("select pg_advisory_xact_lock(hashtextextended($1,87061))", p.fingerprint);
}

export async function routeCheck(
  db: DB,
  op: string,
  uid: string,
  b: any,
  id: string,
  v: number,
) {
  if (op === "routeChecks") return checkRegister(db);
  const { one, all } = db;
  const review = op === "reviewRouteCheck";
  const p = review
    ? await one(
        "select *,issued::text issued,expires::text expires from route_checks where id=$1 for update",
        id,
      )
    : {
        ...b,
        kind: op === "checkRepresentative" ? "IDENTITY" : "MAPPING",
        display_name: b.displayName,
        revision: b.revision + 1,
      };
  if (review) {
    check(
      p &&
        v === 1 &&
        !(await one("select from route_findings where proposal=$1", id)),
      "STALE_VERSION",
      412,
    );
    check(p.maker !== uid, "INDEPENDENT_REVIEW", 403);
    if (b.approve)
      check(b.fingerprint === p.fingerprint, "DOCUMENT_MISMATCH", 422);
  }
  if (!review || b.approve) {
    await validateEvidence(db, p);
    if (p.kind === "IDENTITY") {
      check(
        p.authority.toUpperCase() !== "NONE" &&
          p.representative.toUpperCase() !== "NONE" &&
          (await one(
            "select from debtors where id=$1 and kind='SCHOOL' for update",
            p.debtor,
          )),
        "CHECK_SCHOOL_AUTHORITY",
      );
      const old = await one(
        "select * from route_identities where debtor=$1 and authority=$2",
        p.debtor,
        p.authority,
      );
      check(p.revision === (old?.revision ?? 0) + 1, "STALE_VERSION", 412);
      check(
        old
          ? old.representative === p.representative
          : !(await one(
              "select from current_route_terms where debtor=$1 and authority=$2 and representative<>$3",
              p.debtor,
              p.authority,
              p.representative,
            )),
        "NEW_AUTHORITY_REQUIRED",
      );
      check(!p.disabled || old, "UNKNOWN_REPRESENTATIVE");
      if (p.disabled)
        check(
          old.display_name === p.display_name,
          "CHECK_REPRESENTATIVE_NAME",
          422,
        );
      check(
        p.disabled ||
          (await one(
            "select 1 where $1::date >= (now() at time zone 'Asia/Kolkata')::date",
            p.expires,
          )),
        "IDENTITY_EXPIRED",
        422,
      );
      check(
        !(await one(
          "select from route_terms where fingerprint=$1",
          p.fingerprint,
        )),
        "DISTINCT_EVIDENCE_REQUIRED",
        422,
      );
    } else {
      const invoice = await one(
        "select * from trade where id=$1 for update",
        p.invoice,
      );
      const line = await one(
        "select * from mapped_route_lines where trade_id=$1 and sku=$2",
        p.invoice,
        p.sku,
      );
      check(
        invoice &&
          line &&
          (await one("select from publishers where id=$1", p.publisher)),
        "CHECK_DIRECT_LINE",
        422,
      );
      check(line.revision + 1 === p.revision, "STALE_VERSION", 412);
      check(
        line.needs_review || line.publisher !== p.publisher,
        "UNCHANGED_PUBLISHER",
        422,
      );
      if (line.publisher !== p.publisher) {
        check(
          !(await one(
            `select from route_offsets o join collections c on c.id=o.collection
 where o.trade_id=$1 and o.publisher=$2 and o.amount>o.reversed
 and not exists(select from collection_declines d where d.collection=c.id)`,
            p.invoice,
            line.publisher,
          )),
          "RESOLVE_OFFSETS_FIRST",
        );
      }
      p.debtor = invoice.debtor;
      p.prior = line.publisher;
      if (review)
        await all("update trade set version=version+1 where id=$1", invoice.id);
    }
  }
  if (review)
    return one(
      "insert into route_findings(proposal,reviewer,approved,decision) values($1,$2,$3,$4) returning proposal id,2 version",
      id,
      uid,
      b.approve,
      b.reason,
    );
  return one(
    `insert into route_checks(id,kind,reference,maker,reason,proof,issuer,issued,fingerprint,debtor,authority,representative,display_name,expires,disabled,invoice,sku,prior,publisher,revision)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) returning id,1 version`,
    uuid(),
    p.kind,
    p.reference,
    uid,
    p.reason,
    p.proof,
    p.issuer,
    p.issued,
    p.fingerprint,
    p.debtor,
    p.authority,
    p.representative,
    p.display_name,
    p.expires,
    p.disabled,
    p.invoice,
    p.sku,
    p.prior,
    p.publisher,
    p.revision,
  );
}
