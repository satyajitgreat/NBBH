import { check, type DB } from "./core.js";

// Serialize even when two locations concurrently present a slip and an
// exception. References must identify one terminal transaction or decision.
export async function reserveCardReference(
  db: DB,
  reference: string,
  slip = false,
) {
  const proof = reference.toUpperCase();
  await db.all(
    "select pg_advisory_xact_lock(hashtextextended($1,87102))",
    proof,
  );
  check(
    !(await db.one(
      "select from receipt_tenders where upper(reference)=$1",
      proof,
    )),
    slip ? "CARD_SLIP_USED" : "ORIGINAL_SLIP_REUSED",
  );
  check(
    !(await db.one(
      "select from counter_route_exceptions where proof=$1 union all select from pickup_card_exceptions where proof=$1",
      proof,
    )),
    "PROOF_USED",
  );
  return proof;
}
