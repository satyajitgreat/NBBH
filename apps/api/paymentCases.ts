import { check, uuid, type DB } from "./core.js";
export async function paymentCases(
  db: DB,
  op: string,
  uid: string,
  id: string,
  b: any,
) {
  const { one, all } = db;
  if (op === "paymentDesk") {
    const items =
      await all(`select s.payment_id,s.order_id,s.amount,s.settlement,s.order_state,s.status,s.timeline,s.conflicts,s.batch_size,s.fingerprint,
   case when s.conflicts>0 then (select extract(epoch from max(f.received))::float8
     from payment_conflicts f join payment_evidence e using(event_id)
     where f.payment_id=s.payment_id or e.payment_id=s.payment_id) end as "latestConflict",
   c.id,c.maker,c.action,c.reference,c.reason,c.net,c.fee,d.reviewer,d.approved,d.reason decision,
   (select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'maker',f.maker,'action',f.action,'reference',f.reference,
    'reason',f.reason,'reviewer',j.reviewer,'approved',j.approved,'decision',j.reason,'created',f.created,'independentProof',r.independent_proof,
    'current',f.member_version=s.fingerprint,'status',f.snapshot->>'status','gross',f.snapshot->>'amount','fee',f.fee::text,'net',f.net::text)
    order by f.created desc),'[]'::jsonb) from payment_findings f left join payment_decisions j on j.case_id=f.id left join payment_return_checks r on r.case_id=f.id where f.member=s.payment_id) history
   from payment_status s left join lateral (select * from payment_findings where member=s.payment_id and member_version=s.fingerprint order by created desc limit 1)c on true
   left join payment_decisions d on d.case_id=c.id
   order by (d.approved is true and c.action<>'ESCALATE'),s.payment_id`);
    return { items };
  }
  const prior =
    op === "decidePaymentCase"
      ? await one("select * from payment_cases where id=$1", id)
      : null;
  if (op === "decidePaymentCase") check(prior, "UNKNOWN_CASE", 404);
  const payment = prior?.payment_id ?? b.paymentId;
  const batch = prior?.snapshot.members ?? b.members;
  if (batch) {
    check(
      (prior?.action ?? b.action) === "BANK_MATCHED" &&
        new Set(batch.map((m: any) => m.paymentId)).size === batch.length &&
        // Persisted snapshots are sorted by payment ID. Their lead can be
        // anywhere, including in cases created before this check was fixed.
        (prior ? batch.some((m: any) => m.paymentId === payment) : batch[0].paymentId === payment),
      "INVALID_BATCH",
    );
    const payments = batch.map((m: any) => m.paymentId);
    await all(
      "select id from orders where id in(select order_id from payment_evidence where payment_id=any($1)) order by id for update",
      payments,
    );
    for (const item of [...payments].sort())
      await all(
        "select pg_advisory_xact_lock(hashtextextended($1,87070))",
        item,
      );
  }
  await all(
    "select id from orders where id in(select order_id from payment_evidence where payment_id=$1) order by id for update",
    payment,
  );
  await all(
    "select pg_advisory_xact_lock(hashtextextended($1,87070))",
    payment,
  );
  await all(
    "select pg_advisory_xact_lock(hashtextextended(settlement,87076)) from payment_evidence where payment_id=$1 and settlement is not null order by settlement",
    payment,
  );
  const s = await one(
    "select * from payment_status where payment_id=$1",
    payment,
  );
  check(
    s && s.fingerprint === (prior?.fingerprint ?? b.fingerprint),
    "PAYMENT_CHANGED",
    412,
  );
  if (batch) {
    const rows = await all(
      `select p.*,c.id existing,c.action,d.approved from payment_status p
    left join lateral(select * from payment_findings where member=p.payment_id and member_version=p.fingerprint order by created desc limit 1)c on true
    left join payment_decisions d on d.case_id=c.id where p.settlement=$1 order by p.payment_id`,
      s.settlement,
    );
    check(
      rows.length === batch.length &&
        rows.length === Number(s.batch_size) &&
        rows.every(
          (r: any) =>
            r.status === "BANK_REVIEW" &&
            batch.some(
              (m: any) =>
                m.paymentId === r.payment_id && m.fingerprint === r.fingerprint,
            ),
        ),
      "BATCH_CHANGED",
      412,
    );
    check(
      rows.every((r: any) =>
        prior
          ? r.existing === prior.id
          : !r.existing ||
            r.approved === false ||
            (r.approved === true && r.action === "ESCALATE"),
      ),
      "CASE_EXISTS",
    );
    s.members = rows.map((r: any) => ({
      paymentId: r.payment_id,
      fingerprint: r.fingerprint,
      amount: r.amount,
    }));
    s.amount = rows
      .reduce((n: bigint, r: any) => n + BigInt(r.amount), 0n)
      .toString();
  }
  const current = await one(
    `select c.id,c.action,d.approved from payment_findings c left join payment_decisions d on d.case_id=c.id
 where c.member=$1 and c.member_version=$2 order by c.created desc limit 1`,
    payment,
    s.fingerprint,
  );
  // Recheck old open cases too. A reviewer can still decline an invalid case.
  if ((!prior || b.approve) && (prior?.action ?? b.action) !== "ESCALATE") {
    const reference = (prior?.reference ?? b.reference).toUpperCase();
    check(
      !(batch ?? [{ paymentId: payment }]).some(
        (m: any) => m.paymentId.toUpperCase() === reference,
      ),
      "SEPARATE_EVIDENCE_REQUIRED",
    );
  }
  if (prior) {
    check(
      current?.id === prior.id && current.approved === null,
      "ALREADY_DECIDED",
    );
    check(prior.maker !== uid, "INDEPENDENT_REVIEW", 403);
    const returned = b.approve && prior.action === "EXTERNAL_RETURN";
    const independent = b.independentProof?.toUpperCase();
    if (returned)
      check(
        independent &&
          independent !== prior.reference.toUpperCase() &&
          independent !== payment.toUpperCase(),
        "SECOND_EVIDENCE_REQUIRED",
      );
    else check(!independent, "UNEXPECTED_EVIDENCE");
    const proof =
      b.approve && prior.action !== "ESCALATE" && !prior.snapshot.recheckOf
        ? prior.reference.toUpperCase()
        : null;
    if (proof || returned) {
      const refs = [proof, independent].filter(Boolean).sort();
      for (const ref of refs)
        await all(
          "select pg_advisory_xact_lock(hashtextextended($1,87091))",
          ref,
        );
      check(
        !(await one(
          "select from payment_return_checks where independent_proof=any($1) union all select from payment_decisions where bank_proof=any($1)",
          refs,
        )),
        "PROOF_USED",
      );
    }
    const result = await one(
      "insert into payment_decisions(case_id,reviewer,approved,reason,bank_proof) values($1,$2,$3,$4,$5) on conflict do nothing returning case_id id,2 version",
      id,
      uid,
      b.approve,
      b.reason,
      proof,
    );
    check(result, "PROOF_USED");
    if (returned)
      check(
        await one(
          "insert into payment_return_checks(case_id,independent_proof,amount) values($1,$2,$3) on conflict do nothing returning case_id",
          id,
          independent,
          s.amount,
        ),
        "PROOF_USED",
      );
    return result;
  }
  check(
    !current ||
      current.approved === false ||
      (current.approved === true &&
        current.action === "ESCALATE" &&
        b.action !== "ESCALATE"),
    "CASE_EXISTS",
  );
  if (b.action !== "EXTERNAL_RETURN")
    check(!b.returnedPaise, "UNEXPECTED_AMOUNT");
  if (b.action === "EXTERNAL_RETURN") {
    check(
      [
        "WRONG_AMOUNT",
        "MULTIPLE_PAYMENTS",
        "LATE_OR_CLOSED",
        "UNKNOWN_ORDER",
      ].includes(s.status) &&
        s.timeline.filter((t: any) => t.kind === "CAPTURED").length === 1,
      "CHECK_RETURN_SOURCE",
    );
    check(
      !b.netPaise && !b.feePaise && String(b.returnedPaise) === s.amount,
      "RETURN_TOTAL",
    );
    // A later callback invalidates the finding, not the original repayment.
    const original = await one(
      `select c.id,c.reference,c.snapshot from payment_cases c
       join payment_decisions d on d.case_id=c.id and d.approved
       join payment_return_checks r on r.case_id=c.id and r.amount=$2
       where c.payment_id=$1 and c.action='EXTERNAL_RETURN' and d.bank_proof is not null
       order by c.created,c.id limit 1`,
      payment,
      s.amount,
    );
    if (original) {
      const capture = s.timeline.find((e: any) => e.kind === "CAPTURED");
      check(
        original.reference.toUpperCase() === b.reference.toUpperCase() &&
          original.snapshot.order_id === s.order_id &&
          original.snapshot.timeline.some(
            (e: any) => e.kind === "CAPTURED" && e.event === capture.event,
          ),
        "RECHECK_ORIGINAL_RETURN",
      );
      s.recheckOf = original.id;
    }
    s.returnedPaise = b.returnedPaise;
  } else if (b.action === "BANK_MATCHED") {
    check(
      s.status === "BANK_REVIEW" && (batch || Number(s.batch_size) === 1),
      "BANK_REVIEW_REQUIRED",
    );
    check(
      b.netPaise > 0 &&
        BigInt(b.netPaise) + BigInt(b.feePaise) === BigInt(s.amount),
      "SETTLEMENT_TOTAL",
    );
  } else {
    check(!b.netPaise && !b.feePaise, "UNEXPECTED_AMOUNT");
    check(
      b.action === "ESCALATE" ||
        (b.action === "NO_DEBIT" && s.status === "FAILED") ||
        (b.action === "REVERSAL_VERIFIED" && s.status === "REVERSAL"),
      "INVALID_RESOLUTION",
    );
  }
  const result = await one(
    "insert into payment_cases(id,payment_id,fingerprint,maker,action,reference,reason,net,fee,snapshot) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id,1 version",
    uuid(),
    payment,
    s.fingerprint,
    uid,
    b.action,
    b.reference,
    b.reason,
    b.netPaise,
    b.feePaise,
    s,
  );
  if (batch)
    for (const m of s.members)
      if (m.paymentId !== payment)
        await all(
          "insert into payment_batch_members(case_id,payment_id,fingerprint,amount) values($1,$2,$3,$4)",
          result.id,
          m.paymentId,
          m.fingerprint,
          m.amount,
        );
  return result;
}
