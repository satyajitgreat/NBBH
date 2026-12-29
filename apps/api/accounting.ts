import { commissionRecords } from "./commissionControl.js";
import { type DB, check, uuid } from "./core.js";
export const accountingOps = new Set([
  "requestCommissionPayment",
  "reviewCommissionPayment",
  "finishCommissionPayment",
  "accountingDesk",
  "correctExpense",
  "requestPeriodClose",
  "proposeCommission",
  "reviewAccounting",
]);
export async function accounting(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  const { one, all } = db;
  id = id.toLowerCase();
  if (op === "accountingDesk")
    return {
      ...(await commissionRecords(db)),
      items: await all(
        "select * from accounting_register order by ends desc,reference",
      ),
      expenses:
        await all(`select j.id::text id,j.source,j.loc,j.amount::float8 "amountPaise",(j.at at time zone 'Asia/Kolkata')::date::text date
from journal j where debit='Expense' and credit='Accrued' and source not like 'CORRECT:%'
and exists(select from closed_periods where ends>=(j.at at time zone 'Asia/Kolkata')::date)
and not exists(select from expense_corrections c join accounting_reviews r using(request_id) where r.approved and c.original=j.id) order by j.id desc`),
      schools: await all("select id,name from events order by name"),
    };
  if (op.endsWith("CommissionPayment"))
    return payCommission(db, op, a.uid, b, id, v);
  if (op === "correctExpense") {
    const original = await one(
      `select j.id,(j.at at time zone 'Asia/Kolkata')::date::text as expense_date from journal j
where j.id::text=$1 and debit='Expense' and credit='Accrued' and source not like 'CORRECT:%' and amount<>$2
and exists(select from closed_periods where ends>=(j.at at time zone 'Asia/Kolkata')::date)`,
      b.journalId,
      b.replacementPaise,
    );
    check(original, "INVALID_CLOSED_EXPENSE");
    const request = await one(
      "insert into accounting_requests(id,reference,maker,reason,ends,entries,total,watermark) values($1,$2,$3,$4,$5,0,0,0) returning id,1 version",
      uuid(),
      b.reference.toUpperCase(),
      a.uid,
      b.reason,
      original.expense_date,
    );
    await all(
      "insert into expense_corrections values($1,$2,$3)",
      request.id,
      original.id,
      b.replacementPaise,
    );
    return request;
  }
  if (op === "requestPeriodClose") {
    check(
      (
        await one(
          "select $1::date < (now() at time zone 'Asia/Kolkata')::date ok",
          b.ends,
        )
      ).ok,
      "PERIOD_IN_PROGRESS",
    );
    return one(
      `insert into accounting_requests(id,reference,maker,reason,ends,entries,total,watermark)
 select $1,$2,$3,$4,$5,t.* from close_totals($5) t returning id,1 version`,
      uuid(),
      b.reference.toUpperCase(),
      a.uid,
      b.reason,
      b.ends,
    );
  }
  if (op === "proposeCommission") {
    check(
      b.starts <= b.ends && !!b.bps !== !!b.fixedPaise,
      "INVALID_AGREEMENT",
      422,
    );
    const sites = [b.school, ...(b.additional ?? [])];
    check(
      (await all("select id from events where id=any($1)", sites)).length ===
        sites.length,
      "UNKNOWN_SCHOOL",
      422,
    );
    check(
      (
        await one(
          "select count(*)::int n from products where sku=any($1)",
          b.excluded,
        )
      ).n === b.excluded.length,
      "INVALID_EXCLUSIONS",
      422,
    );
    const school = await one("select name from events where id=$1", b.school);
    const payee = b.payee ?? school.name?.trim();
    // School names may span 140 characters. Never truncate a beneficiary.
    check(payee && [...payee].length >= 2 && [...payee].length <= 100,
      "NAMED_PAYEE_REQUIRED", 422);
    if (b.predecessor)
      check(
        await one(
          "select from fee_versions where id=$1 and successor is null and school=$2 and starts<=$3 and ends=$4 and additional @> $5::text[] and additional <@ $5::text[]",
          b.predecessor,
          b.school,
          b.starts,
          b.ends,
          b.additional ?? [],
        ),
        "INVALID_PREDECESSOR",
        422,
      );
    return one(
      `insert into accounting_requests(id,reference,maker,reason,ends,school,starts,bps,fixed,cap,excluded,additional,predecessor,payee)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id,1 version`,
      uuid(),
      b.reference.toUpperCase(),
      a.uid,
      b.reason,
      b.ends,
      b.school,
      b.starts,
      b.bps,
      b.fixedPaise,
      b.capPaise,
      b.excluded,
      b.additional ?? [],
      b.predecessor,
      payee,
    );
  }
  const q = await one(
    "select *,ends::text cutoff,starts::text first_day from accounting_requests where id::text=$1 for update",
    id,
  );
  check(
    q &&
      v === 1 &&
      !(await one("select 1 from accounting_reviews where request_id=$1", id)),
    "STALE_VERSION",
    412,
  );
  check(q.maker !== a.uid, "INDEPENDENT_REVIEW", 403);
  if (b.approve) {
    const correction = await one(
      "select * from expense_corrections where request_id=$1",
      id,
    );
    if (correction) {
      // Serialize estimate and source corrections with cost plan approval.
      await one("select pg_advisory_xact_lock(53001,1)");
      await one(
        "select pg_advisory_xact_lock(hashtext($1))",
        "correction:" + correction.original,
      );
      check(
        !(await one(
          "select from expense_corrections c join accounting_reviews r using(request_id) where original=$1 and approved",
          correction.original,
        )),
        "ALREADY_CORRECTED",
      );
      const j = await one(
        "select * from journal where id=$1",
        correction.original,
      );
      check(
        !(await one("select from current_parts where journal_id=$1 or estimate=$1", j.id)),
        "RELEASE_COST_PLAN_FIRST",
      );
      const diff = Number(correction.replacement) - Number(j.amount);
      await db.post(
        j.loc,
        "CORRECT:" + id,
        diff > 0 ? "Expense" : "Accrued",
        diff > 0 ? "Accrued" : "Expense",
        Math.abs(diff),
      );
    } else if (!q.school) {
      // Serialize the snapshot comparison with every journal writer, including direct SQL.
      await all("lock table journal in share row exclusive mode");
      check(
        !(await one("select 1 from closed_periods where ends >= $1", q.cutoff)),
        "PERIOD_CLOSED",
      );
      check(
        await one(
          "select 1 from close_totals($1) where entries=$2 and total=$3 and watermark=$4",
          q.cutoff,
          q.entries,
          q.total,
          q.watermark,
        ),
        "PERIOD_CHANGED",
      );
    } else {
      // A concurrent close must finish before the period check or wait for this
      // approval. Ordinary journal writers can still run concurrently.
      await all("lock table journal in row exclusive mode");
      const sites = [q.school, ...q.additional];
      await all(
        "select id from events where id=any($1) order by id for update",
        sites,
      );
      check(
        !(await one(
          "select 1 from closed_periods where ends >= $1",
          q.first_day,
        )),
        "PERIOD_CLOSED",
      );
      if (q.predecessor) {
        const prior = await one(
          "select * from fee_versions where id=$1 and successor is null",
          q.predecessor,
        );
        check(prior, "STALE_AGREEMENT", 412);
        check(
          !(
            q.fixed &&
            (await one(
              "select from commission_activity a join fee_versions f on a.agreement=f.id where f.school=$1 and f.ends=$2 and f.fixed is not null",
              q.school,
              q.cutoff,
            ))
          ),
          "FIXED_FEE_ALREADY_ACCRUED",
        );
      }
      check(
        !(await one(
          "select 1 from fee_versions where id is distinct from $4 and array_prepend(school,additional) && $1 and effective_end >= $2 and starts <= $3 and starts<=effective_end",
          sites,
          q.first_day,
          q.cutoff,
          q.predecessor,
        )),
        "AGREEMENT_OVERLAP",
      );
      check(
        !(await one(
          "select 1 from journal where loc=any($1) and credit='Sales' and (at at time zone 'Asia/Kolkata')::date between $2 and $3",
          sites,
          q.first_day,
          q.cutoff,
        )),
        "SALES_ALREADY_POSTED",
      );
    }
  }
  await all(
    "insert into accounting_reviews(request_id,reviewer,approved,reason) values($1,$2,$3,$4)",
    id,
    a.uid,
    b.approve,
    b.reason,
  );
  return { id, version: 2 };
}

// Serialize cumulative rounding, caps and the single fixed fee across counters.
async function accrue(
  db: DB,
  q: any,
  invoice: string,
  source: string,
  sku: string,
  value: number,
) {
  const { delta } = await db.one(
    `with prev as (select coalesce(sum(eligible),0) net,coalesce(sum(delta),0) due from commission_activity where agreement=$1)
insert into commission_activity(agreement,invoice,source,sku,eligible,delta)
select q.id,$2,$3,$4,$5::bigint,commission_due(net+$5::bigint,bps,fixed,cap)-due
from accounting_requests q,prev where q.id=$1 returning delta`,
    q.id,
    invoice,
    source,
    sku,
    value,
  );
  return Number(delta);
}
async function postFee(db: DB, q: any, source: string, n: number) {
  await db.post(
    q.school,
    "FEE:" + q.id + ":" + source,
    n < 0 ? "Accrued" : "Commission",
    n < 0 ? "Commission" : "Accrued",
    Math.abs(n),
  );
}
export async function commission(
  db: DB,
  school: string,
  invoice: string,
  source: string,
  groups: any[],
) {
  // Agreement replacement takes the exclusive event lock. Sales can share
  // the event lock while the selected agreement still serializes capped accruals.
  if (!(await db.one("select id from events where id=$1 for share", school)))
    return false;
  const q = await db.one(
    `select q.*,exists(select from school_proposals p where p.id=q.id) books_only from accounting_requests q join fee_versions f on f.id=q.id
where (q.school=$1 or $1=any(q.additional)) and (now() at time zone 'Asia/Kolkata')::date between q.starts and f.effective_end for update of q`,
    school,
  );
  if (!q) return false;
  const values = new Map<string, number>();
  for (const i of groups.flatMap((g) => g.items ?? [g])) {
    if (i.disposition === "EXCLUDE" || q.excluded.includes(i.skuId)) continue;
    values.set(
      i.skuId,
      (values.get(i.skuId) ?? 0) + (i.netPaise ?? i.pricePaise * i.quantity),
    );
  }
  if(q.books_only && values.size){
    const books=await db.all("select sku from products where sku=any($1) and category='books'",[...values.keys()]);
    const eligible=new Set(books.map(p=>p.sku));
    for(const sku of values.keys()) if(!eligible.has(sku)) values.delete(sku);
  }
  let fee = 0;
  for (const [sku, value] of values)
    if (value) fee += await accrue(db, q, invoice, source, sku, value);
  await postFee(db, { ...q, school }, source, fee);
  return true;
}
export async function reverseCommission(db: DB, school: string, f: any) {
  if (!(await db.one("select id from events where id=$1 for update", school)))
    return;
  await db.all(
    "select id from accounting_requests where id in(select agreement from commission_activity where invoice=$1) order by id for update",
    f.invoice,
  );
  let remaining = Number(f.amount);
  for (const q of await db.all(
    `select agreement id,$3::text school,sum(eligible) available from commission_activity
 where invoice=$1 and sku=$2 group by agreement having sum(eligible)>0 order by min(seq)`,
    f.invoice,
    f.sku,
    school,
  )) {
    const value = Math.min(remaining, Number(q.available));
    await postFee(
      db,
      q,
      f.id,
      await accrue(db, q, f.invoice, f.id, f.sku, -value),
    );
    remaining -= value;
    if (!remaining) break;
  }
}
async function payCommission(
  db: DB,
  op: string,
  uid: string,
  b: any,
  id: string,
  v: number,
) {
  const { one, all } = db;
  const request = op === "requestCommissionPayment",
    review = op === "reviewCommissionPayment";
  const agreement = request
    ? b.agreement
    : (
        await one(
          "select agreement from commission_payments where id::text=$1",
          id,
        )
      )?.agreement;
  check(
    agreement &&
      (await one(
        "select id from accounting_requests where id=$1 for update",
        agreement,
      )),
    "UNKNOWN_AGREEMENT",
    422,
  );
  const q = await one(
    "select * from accounting_register where id=$1 and state='APPROVED' and school is not null",
    agreement,
  );
  check(q, "APPROVED_AGREEMENT_REQUIRED");
  if (request) {
    if (q.payee) check(!b.legacyPayee, "PAYEE_ALREADY_SET", 422);
    else
      check(
        b.legacyPayee && q.reservedPaise === 0,
        "LEGACY_PAYEE_REVIEW_REQUIRED",
      );
    check(
      b.amountPaise <= q.balancePaise - q.reservedPaise,
      "INSUFFICIENT_COMMISSION",
    );
    return one(
      "insert into commission_payments(id,agreement,reference,maker,amount,reason,payee) values($1,$2,$3,$4,$5,$6,$7) returning id,1 version",
      uuid(),
      agreement,
      b.reference.toUpperCase(),
      uid,
      b.amountPaise,
      b.reason,
      q.payee ?? b.legacyPayee,
    );
  }
  const p = await one("select * from commission_transfers where id=$1", id);
  check(
    p.version === v && p.state === (review ? "PENDING" : "AUTHORIZED"),
    "STALE_VERSION",
    412,
  );
  if (b.approve || b.paid)
    check(p.payee === q.payee || (review && !q.payee), "PAYEE_MISMATCH");
  if (review) {
    check(p.maker !== uid, "INDEPENDENT_REVIEW", 403);
    if (b.approve)
      check(Number(p.amount) <= q.balancePaise, "INSUFFICIENT_COMMISSION");
    await all(
      "insert into commission_authorizations(payment,reviewer,approved,reason) values($1,$2,$3,$4)",
      id,
      uid,
      b.approve,
      b.reason,
    );
  } else {
    check(uid === p.maker, "ONLY_REQUESTER", 403);
    check(b.paid === !!b.proof, "CHECK_TRANSFER_PROOF", 422);
    if (b.paid)
      check(Number(p.amount) <= q.balancePaise, "INSUFFICIENT_COMMISSION");
    const j = b.paid
      ? await one(
          "insert into journal(loc,source,debit,credit,amount) values($1,$2,'Accrued','Bank',$3) returning id",
          p.school,
          "COMMISSION:" + id,
          p.amount,
        )
      : null;
    await all(
      "insert into commission_results(payment,actor,paid,proof,journal_id,reason) values($1,$2,$3,$4,$5,$6)",
      id,
      uid,
      b.paid,
      b.proof?.toUpperCase(),
      j?.id,
      b.reason,
    );
  }
  return { id, version: v + 1 };
}
