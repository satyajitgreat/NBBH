import { type DB } from "./core.js";
import { reserveEvidence } from "./cashEvidence.js";

export function reserveCardReference(db: DB, reference: string, slip = false) {
  return reserveEvidence(db, [reference], slip ? "CARD_SLIP_USED" : "ORIGINAL_SLIP_REUSED");
}
