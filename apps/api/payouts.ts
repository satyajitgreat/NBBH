import { checkPayoutReference, reserveEvidence } from "./cashEvidence.js";
import { type DB, check } from "./core.js";
export async function payoutReview(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  const { one, all } = db;
  if (op === "lookupReturn" || op === "returnHistory") {
    const key = op === "lookupReturn" ? id : "";
    check(key.length <= 100, "INVALID_LOOKUP");
    const rows = await all(
      `with scoped as (
        select h.*,w.reason "withdrawalReason",w.withdrawn,
          (w.request is null and state in ('POSTED','AUTHORIZED','REVIEW')) active
        from payout_history h left join counter_withdrawals w on w.request=h.id
        where ($1='ADMIN' or (uid=$2 and loc=$3))
        and ($4='' or id::text=lower($4) or invoice::text=lower($4) or receipt::text=lower($4) or reference=upper($4))
      )
      select * from (
        select * from scoped where active
        union all
        (select * from scoped where not active order by expires desc,id limit 300)
      ) queue order by active desc,(state='POSTED') desc,expires desc,id`,
      a.role,
      a.uid,
      a.loc,
      key,
    );
    return {
      items: rows.map(({active,...r}: any) => {
        if (r.withdrawn) r.state = "WITHDRAWN";
        if (a.role === "ADMIN") return r;
        const {
          proposer,
          attestationReason,
          proposedProof,
          attestedBy,
          reviewReason,
          reviewEvidence,
          ...row
        } = r;
        return row;
      }),
    };
  }
  id = id.toLowerCase();
  const decide = op === "decidePayoutProof";
  const proposal = decide
    ? await one("select * from payout_attestations where id=$1", id)
    : null;
  if (decide) check(proposal && v === 1, "STALE_ATTESTATION", 412);
  const request = decide ? proposal.request : id;
  await one("select id from refunds where id=$1 for update", request);
  const row = await one("select * from payout_history where id=$1", request);
  check(row?.state === "POSTED" && row.posted, "CHECK_RETURN_PAYMENT");
  const pending = row.attestationId && row.attestationApproved === null;
  if (decide) {
    check(pending && row.attestationId === id, "STALE_ATTESTATION", 412);
    check(proposal.proposer !== a.uid, "SECOND_ADMIN_REQUIRED", 403);
    check(
      b.evidence.toUpperCase() !== proposal.reference,
      "SEPARATE_EVIDENCE_REQUIRED",
    );
    check(Number(proposal.amount) === row.refundPaise, "CHECK_RETURN_PAYMENT");
    if (b.approve) await reserveEvidence(db, [proposal.reference, b.evidence]);
    await all(
      "insert into payout_decisions(proposal,reviewer,approved,evidence,reason) values($1,$2,$3,$4,$5)",
      id,
      a.uid,
      b.approve,
      b.evidence.toUpperCase(),
      b.reason,
    );
    if (!b.approve) return { id, version: 2 };
  } else {
    check(!pending, "PAYMENT_UNDER_REVIEW");
    check(row.refundPaise === b.amountPaise, "CHECK_RETURN_PAYMENT");
    if (op === "proposePayoutProof") {
      await checkPayoutReference(db, b.reference);
      const p = await one(
        "insert into payout_attestations(request,reference,amount,proposer,reason) values($1,$2,$3,$4,$5) returning id",
        request,
        b.reference.toUpperCase(),
        b.amountPaise,
        a.uid,
        b.reason,
      );
      return { id: p.id, version: 1 };
    }
    check(
      op === "confirmReturnPayment" && row.uid === a.uid && row.loc === a.loc,
      "CHECK_RETURN_PAYMENT",
    );
  }
  if (!decide) await checkPayoutReference(db, b.reference);
  check(
    await one(
      "insert into counter_payment_proofs(request,reference,cashier,attestation) values($1,$2,$3,$4) on conflict do nothing returning request",
      request,
      decide ? proposal.reference : b.reference.toUpperCase(),
      row.uid,
      decide ? id : null,
    ),
    "PROOF_USED",
  );
  return { id, version: 2 };
}
