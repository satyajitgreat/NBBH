import { check, type DB } from "./core.js";

// A payout slip represents only one handover across guest refunds, retail
// refunds and cheaper replacements. Concurrent writers recheck after locking.
export async function checkPayoutReference(db: DB, reference: string) {
  const ref = reference.toUpperCase();
  await db.all("select pg_advisory_xact_lock(hashtextextended($1,87104))", ref);
  check(
    !(await db.one(
      // The reviewer records a decision and the proof in the same transaction.
      // Until that decision, no other handover can use the signed slip.
      `select from guest_refunds where upper(proof)=$1
       union all select from counter_payment_proofs where reference=$1
       union all select from payout_attestations p where p.reference=$1
         and not exists(select from payout_decisions d where d.proposal=p.id)`,
      ref,
    )),
    "PROOF_USED",
  );
  return ref;
}
