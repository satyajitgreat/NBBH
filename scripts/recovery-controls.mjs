import { createHash } from "node:crypto";

// Fixed identifiers only. Send row hashes across the connection, never payment
// bodies or order secrets. Use the caller's consistent reconciliation snapshot.
const tables = {
  debtors: 'id collate "C"',
  publishers: 'id collate "C"',
  publisher_profiles: 'publisher collate "C"',
  service_gate: "singleton",
  service_gate_log: "revision",
  party_history: 'kind collate "C",code collate "C",revision',
  control_batches: "id",
  control_reviews: "batch",
  receipts: "id",
  receipt_tenders: "receipt,seq",
  payment_return_checks: "case_id",
  guest_refund_codes: "id",
  guest_disputes: "id",
  guest_resolutions: "dispute",
  counter_reviews: "request",
  counter_payment_proofs: "request",
  counter_intake: "request",
  counter_inspections: "inspection",
  counter_route_exceptions: "request",
  counter_terms: "request",
  counter_waivers: "request",
  counter_withdrawals: "request",
  counter_claims: "id",
  claim_findings: "id",
  claim_checks: "finding",
  offline_grants: "id",
  offline_sales: "grant_id,seq",
  invoices: "id",
  moves: "id",
  journal: "id",
  statement_snapshots: "id",
  school_quotation_copies: "id",
  statement_verifications: "id",
  offline_escalations: "conflict",
  offline_resolutions: "conflict",
  offline_conflicts: "id",
  edition_observations: "id",
  edition_decisions: "observation",
  orders: "id",
  payment_evidence: 'event_id collate "C"',
  payment_conflicts: 'event_id collate "C",body_hash collate "C"',
  payment_cases: "id",
  payment_decisions: "case_id",
  payment_batch_members: 'case_id,payment_id collate "C"',
  guest_cases: "id",
  guest_decisions: "case_id",
  guest_refunds: "case_id",
  refunds: "id",
  counter_exchanges: "request",
  counter_replacements: "request",
  exchange_tenders: "request",
  refund_results: "action_id",
  exchange_postings: "action_id",
};
export const recoveryTableCount = Object.keys(tables).length;
export async function recoveryDigest(client, controls) {
  const digest = createHash("sha256").update("nbbh-recovery-v2\n");
  const volatile = new Set([
    "overdue_bags",
    "overdue_transfers",
    "overdue_payment_holds",
  ]);
  for (const key of Object.keys(controls).sort()) {
    if (!volatile.has(key))
      digest.update(JSON.stringify([key, controls[key]]) + "\n");
  }
  await client.query(
    "set local time zone 'UTC'; set local datestyle='ISO, YMD'; set local bytea_output='hex'",
  );
  for (const [table, order] of Object.entries(tables)) {
    digest.update(table + "\n");
    await client.query(`declare recovery_rows no scroll cursor for
      select sha256(convert_to(to_jsonb(t)::text,'UTF8')) as fingerprint
      from public.${table} t order by ${order}`);
    for (;;) {
      const { rows } = await client.query(
        "fetch forward 1000 from recovery_rows",
      );
      for (const { fingerprint } of rows) digest.update(fingerprint);
      if (rows.length < 1000) break;
    }
    await client.query("close recovery_rows");
  }
  return digest.digest("hex");
}
