import { check, type DB } from "./core.js";

// One reference cannot identify both a terminal event and a cash handover.
// Acquire locks in the same order when checking a pair of independent proofs.
export async function reserveEvidence(
  db: DB,
  references: string[],
  slipError = "PROOF_USED",
  proposalId: string | null = null,
) {
  const refs = references.map((value) => value.toUpperCase());
  check(new Set(refs).size === refs.length, "SEPARATE_EVIDENCE_REQUIRED");
  for (const ref of [...refs].sort()) {
    await db.all("select pg_advisory_xact_lock(hashtextextended($1,87102))", ref);
  }
  check(
    !(await db.one("select from receipt_tenders where upper(reference)=any($1)", refs)),
    slipError,
  );
  check(
    !(await db.one(
      `select from guest_refunds where upper(proof)=any($1)
       union all select from counter_payment_proofs where reference=any($1)
       union all select from counter_route_exceptions where proof=any($1)
       union all select from pickup_card_exceptions where proof=any($1)
       union all select from payout_attestations p where upper(p.reference)=any($1) and p.id is distinct from $2::uuid and not exists(select from payout_decisions d where d.proposal=p.id)
       union all select from payout_decisions where approved and evidence=any($1)`,
      refs, proposalId,
    )),
    "PROOF_USED",
  );
  return refs[0];
}

export async function checkPayoutReference(db: DB, reference: string) {
  return reserveEvidence(db, [reference]);
}
