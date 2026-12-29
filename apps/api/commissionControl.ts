import { type DB, check, uuid } from "./core.js";

export async function directory(db: DB) {
  return {
    events: await db.all(
      "select event id,label,code,name,academic_year as year,reference,version from school_directory order by event",
    ),
    links:
      await db.all(`select s.*,s.academic_year as year,r.reviewer,r.reason decision,r.reviewed,
 1+(r.request is not null)::int version,case when r.request is null then 'PENDING' when not r.approved then 'DECLINED'
 when d.reference=s.reference then 'ACTIVE' else 'SUPERSEDED' end state
 from school_links s left join school_link_reviews r on s.id=r.request join school_directory d on s.event=d.event order by s.created desc`),
  };
}
export async function commissionRecords(db: DB) {
  return {
    recoveries: await db.all(
      'select *,amount::float8 "amountPaise",journal_id::text "journalId" from commission_receipts order by reference',
    ),
    payments:
      await db.all(`select *,amount::float8 "amountPaise",journal_id::text "journalId",gross::float8 "grossPaise",
 recovered::float8 "recoveredPaise",net::float8 "netPaise",active_entry::text "activeEntry",active_proof "activeProof" from commission_positions order by created desc`),
    changes:
      await db.all(`select *,previous::float8 "previousPaise",amount::float8 "amountPaise",original::text,entry::text,replacement::text,
 1+(approved is not null)::int version,case when approved then 'APPROVED' when not approved then 'DECLINED' else 'PENDING' end state
 from commission_amendments join (select id,recovery from commission_changes) t using(id) order by created desc`),
  };
}
export async function commissionControl(
  db: DB,
  op: string,
  uid: string,
  b: any,
  id: string,
  v: number,
) {
  const { one, all } = db;
  if (op !== "linkSchool") id = id.toLowerCase();
  if (op === "schoolDirectory") return directory(db);
  if (op === "linkSchool" || op === "decideSchoolLink") {
    await one("select pg_advisory_xact_lock(55001,1)");
    const propose = op === "linkSchool";
    const prior = propose
      ? null
      : await one(
          "select * from school_links where id::text=$1 and not exists(select from school_link_reviews where request=school_links.id)",
          id,
        );
    if (!propose) {
      check(prior && v === 1, "STALE_VERSION", 412);
      check(prior.maker !== uid, "INDEPENDENT_REVIEW", 403);
    }
    const event = propose ? id : prior.event;
    const current = await one(
      "select * from school_directory where event=$1",
      event,
    );
    const code = propose ? b.schoolCode?.toUpperCase() : prior.code,
      name = propose ? b.name : prior.name,
      year = propose ? b.year : prior.academic_year;
    if (propose || b.approve) {
      check(
        current && current.version === (propose ? v : prior.revision),
        "STALE_VERSION",
        412,
      );
      check(
        !(await one("select from school_invoices where event=$1", event)),
        "UNLINK_INVOICES_FIRST",
      );
      if (current.code && current.code !== code)
        check(
          !(await one(
            "select from school_accounts where code=$1 and not exists(select from school_directory where code=$1 and event<>$2)",
            current.code,
            event,
          )),
          "UNLINK_ACCOUNTS_FIRST",
        );
      const unlink = propose ? b.unlink : !code;
      check(
        unlink ? current.code && !code && !name && !year : code && name && year,
        "INVALID_SCHOOL_LINK",
        422,
      );
      check(
        current.code !== code || current.academic_year !== year,
        "UNCHANGED_LINK",
        422,
      );
      if (code)
        check(
          !(await one(
            "select from school_links l join school_link_reviews r on l.id=r.request where approved and code=$1 and name<>$2",
            code,
            name,
          )),
          "SCHOOL_NAME_CONFLICT",
        );
    }
    if (propose)
      return one(
        "insert into school_links(id,reference,event,revision,code,name,academic_year,reason,maker) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id,1 version",
        uuid(),
        b.reference.toUpperCase(),
        event,
        v,
        code,
        name,
        year,
        b.reason,
        uid,
      );
    await all(
      "insert into school_link_reviews(request,reviewer,approved,reason) values($1,$2,$3,$4)",
      id,
      uid,
      b.approve,
      b.reason,
    );
    return { id, version: 2 };
  }
  // Serialize statement claims first, then commission accrual and payout changes.
  await one("select pg_advisory_xact_lock(50050,1)");
  const propose = op === "changeCommission";
  const c = propose
    ? null
    : await one(
        "select * from commission_amendments join (select id,recovery from commission_changes) t using(id) where id::text=$1 and approved is null",
        id,
      );
  if (!propose) {
    check(c && v === 1, "STALE_VERSION", 412);
    check(c.maker !== uid, "INDEPENDENT_REVIEW", 403);
  }
  const payment = propose ? id : c.payment;
  check(
    await one(
      "select id from accounting_requests where id=(select agreement from commission_payments where id::text=$1) for update",
      payment,
    ),
    "UNKNOWN_PAYMENT",
    422,
  );
  const p = await one(
    "select * from commission_positions where id=$1",
    payment,
  );
  const kind = propose ? b.kind : c.kind,
    amount = propose ? b.amountPaise : Number(c.amount),
    proof = propose ? b.proof?.toUpperCase() : c.proof;
  const recovery = propose ? b.recovery : c.recovery;
  const receipt = kind === "RECEIPT";
  const original = receipt
    ? await one(
        "select * from commission_receipts where id=$1 and payment=$2",
        recovery,
        payment,
      )
    : null;
  const active = receipt ? original?.journal_id : p.active_entry;
  const priorProof = receipt ? original?.proof : p.active_proof;
  if (propose || b.approve) {
    check(receipt === !!recovery && active, "INVALID_RECOVERY", 422);
    check(
      p.state === "PAID" &&
        p.active_entry &&
        (propose || active === c.original) &&
        p.revision === (propose ? v : c.revision) &&
        (!propose || !p.pending),
      "STALE_VERSION",
      412,
    );
    check(amount > 0 === !!proof, "CHECK_TRANSFER_PROOF", 422);
    const q = await one(
      'select "balancePaise" balance,"reservedPaise" held from accounting_register where id=$1',
      p.agreement,
    );
    if (kind === "RECOVERY") {
      check(
        amount > 0 && amount <= -q.balance && amount <= Number(p.net),
        "EXCESS_RECOVERY",
      );
    } else {
      if (!receipt)
        check(amount >= Number(p.recovered), "BELOW_RECOVERED_AMOUNT");
      check(
        !(await one(
          "select from live_bank_claims where journal_id=$1",
          active,
        )),
        "UNDO_BANK_MATCH_FIRST",
      );
      check(
        amount !== Number(receipt ? original.amount : p.gross) ||
          proof !== priorProof,
        "UNCHANGED_PAYMENT",
        422,
      );
      check(
        receipt
          ? amount <=
              Number(original.amount) +
                Math.min(Number(p.net), Math.max(0, -q.balance))
          : amount <= Number(p.gross) + Math.max(0, q.balance - q.held),
        "INSUFFICIENT_COMMISSION",
      );
    }
    if (proof && !(kind !== "RECOVERY" && proof === priorProof))
      check(
        !(await one("select from commission_proofs where proof=$1", proof)),
        "DUPLICATE_PROOF",
      );
  }
  if (propose)
    return one(
      "insert into commission_changes(id,reference,payment,revision,original,kind,amount,proof,reason,maker,recovery) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id,1 version",
      uuid(),
      b.reference.toUpperCase(),
      payment,
      v,
      active,
      kind,
      amount,
      proof,
      b.reason,
      uid,
      recovery,
    );
  let entry = null,
    replacement = null;
  if (b.approve) {
    if (proof && proof !== priorProof)
      await all("insert into commission_proofs values($1,$2)", proof, payment);
    const post = async (
      source: string,
      incoming: boolean,
      value: number | string,
    ) =>
      (
        await one(
          "insert into journal(loc,source,debit,credit,amount) values($1,$2,$3,$4,$5) returning id",
          p.school,
          source + id,
          incoming ? "Bank" : "Accrued",
          incoming ? "Accrued" : "Bank",
          value,
        )
      ).id;
    entry = await post(
      "FEECHANGE:",
      !receipt,
      receipt ? original.amount : kind === "RECOVERY" ? amount : p.gross,
    );
    if (kind !== "RECOVERY" && amount)
      replacement = await post("FEEREPOST:", receipt, amount);
  }
  await all(
    "insert into commission_decisions(request,reviewer,approved,reason,entry,replacement) values($1,$2,$3,$4,$5,$6)",
    id,
    uid,
    b.approve,
    b.reason,
    entry,
    replacement,
  );
  return { id, version: 2 };
}
