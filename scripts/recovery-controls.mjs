import { createHash } from "node:crypto";

// Fixed identifiers only. Send row hashes across the connection, never payment
// bodies or order secrets. Use the caller's consistent reconciliation snapshot.
const tables = {
  // Include every public table available to the restricted report role.
  users: 'uid collate "C"',
  shifts: 'id',
  quotes: 'id',
  audit: 'id',
  commands: 'key collate "C"',
  events: 'id collate "C"',
  pickup_review_policy: 'singleton',
  auth_limits: 'bucket collate "C"',
  invitation_events: 'id',
  imports: 'id',
  import_revisions: 'batch,version',
  outbox: 'id',
  replay_events: '"position"',
  counter_drafts: 'intent collate "C"',
  catalogue_aliases: 'id',
  curriculum_drafts: 'id',
  curriculum_decisions: 'draft',
  recipe_replacements: 'previous collate "C"',
  counter_discounts: 'id',
  products: 'sku collate "C"',
  shortages: 'id',
  plan_changes: 'draft,version',
  shortage_history: 'draft,revision',
  requisitions: 'id',
  requisition_events: 'requisition,version',
  request_bags: 'bag collate "C"',
  publisher_term_reviews: 'term',
  allocation_reviews: 'request',
  cash_moves: 'id',
  cash_signatures: 'move_id',
  drawer_counts: 'shift,attempt',
  till_payouts: 'id',
  payout_reviews: 'payout',
  payout_results: 'payout',
  shift_reviews: 'shift,revision',
  cost_vouchers: 'id',
  voucher_reviews: 'voucher',
  cost_plans: 'id',
  cost_parts: 'plan,"position"',
  cost_reviews: 'plan',
  expense_proofs: 'proof collate "C"',
  school_links: 'id',
  school_link_reviews: 'request',
  trade_links: 'id',
  trade_link_reviews: 'request',
  allocation_requests: 'id',
  publisher_terms: 'id',
  security_reviews: 'event_id',
  audit_dispatch: 'event_id,channel collate "C"',
  audit_receipts: 'event_id,channel collate "C"',
  child_handovers: 'order_id,child_number',
  payee_proposals: 'id',
  payee_decisions: 'proposal',
  payee_checks: 'id',
  payee_investigations: 'incident',
  planning_worker: 'worker collate "C"',
  planning_failures: 'id',
  seasonal_rules: 'id',
  retired_rules: 'rule',
  policy: 'loc collate "C",sku collate "C"',
  counter_windows: 'reference collate "C"',
  school_proposals: 'id',
  school_decisions: 'request',
  catalogue_entries: 'sku collate "C"',
  recipes: 'id collate "C"',
  debtors: 'id collate "C"',
  publishers: 'id collate "C"',
  publisher_profiles: 'publisher collate "C"',
  service_gate: "singleton",
  service_gate_log: "revision",
  party_history: 'kind collate "C",code collate "C",revision',
  control_batches: "id",
  control_reviews: "batch",
  opening_items: 'reference collate "C"',
  opening_payments: 'reference collate "C"',
  opening_revisions: 'reference collate "C"',
  opening_payment_voids: 'reference collate "C"',
  treasury_openings: 'reference collate "C"',
  legacy_advances: 'reference collate "C"',
  advance_applications: 'reference collate "C"',
  advance_reversals: 'reference collate "C"',
  trade: "id",
  trade_lines: 'trade_id,sku collate "C"',
  collections: "id",
  collection_declines: "collection",
  collection_reversals: "id",
  collection_reviews: "request",
  publisher_offsets: 'collection,publisher collate "C"',
  publisher_undos: 'request,publisher collate "C"',
  route_terms: "id",
  route_decisions: "proposal",
  route_checks: "id",
  route_findings: "proposal",
  route_disputes: "id",
  route_resolutions: "dispute",
  cost_history: "id",
  sale_cost_requests: "id",
  sale_cost_reviews: "request",
  receipts: "id",
  receipt_tenders: "receipt,seq",
  payment_return_checks: "case_id",
  guest_refund_codes: "id",
  guest_disputes: "id",
  guest_resolutions: "dispute",
  counter_reviews: "request",
  counter_payment_proofs: "request",
  payout_attestations: "id",
  payout_decisions: "proposal",
  pos_pickups: "invoice",
  pos_reservations: "invoice,line_no",
  pos_allocations: "id",
  pos_releases: "invoice,version",
  pos_release_lines: "invoice,version,line_no",
  pos_issues: "invoice",
  pos_cancellations: "invoice",
  bank_batches: "id",
  bank_rows: "id",
  bank_reviews: "row_id",
  bank_claims: "journal_id,row_id",
  bank_maps: "id",
  bank_map_lines: "mapping,journal_id",
  bank_map_reviews: "mapping",
  bank_routes: "journal_id",
  bank_fees: "row_id",
  bank_changes: "id",
  bank_change_reviews: "request",
  bank_reversals: "row_id",
  safe_deposits: "id",
  deposit_members: "deposit,move_id",
  deposit_reviews: "deposit",
  deposit_corrections: "id",
  deposit_decisions: "request",
  accounting_requests: "id",
  accounting_reviews: "request_id",
  expense_corrections: "request_id",
  commission_activity: "seq",
  commission_payments: "id",
  commission_authorizations: "payment",
  commission_results: "payment",
  commission_changes: "id",
  commission_decisions: "request",
  commission_proofs: 'proof collate "C"',
  previous_pickup_cancellations: "invoice",
  pickup_invoice_basis: "invoice",
  pickup_deadlines: "invoice",
  pickup_reviews: "invoice,revision",
  pickup_refund_requests: "id",
  pickup_refund_decisions: "request",
  pickup_card_exceptions: "request",
  counter_intake: "request",
  counter_inspections: "inspection",
  stock: 'loc collate "C",sku collate "C"',
  migrations: 'name collate "C"',
  procurement: "id",
  purchase_costs: "purchase",
  purchase_draft_closures: "purchase_id",
  consignments: "id",
  physical_counts: "id",
  count_decisions: "count_id",
  set_prices: "id",
  receiving_notes: 'reference collate "C"',
  invoice_corrections: "id",
  invoice_reviews: "correction",
  split_matches: "invoice_id",
  supplier_invoice_numbers: 'publisher collate "C",fiscal_year,reference collate "C"',
  supplier_entries: "id",
  supplier_decisions: "entry",
  supplier_payment_documents: "entry_id",
  supplier_statements: "id",
  supplier_debits: "id",
  supplier_bank_reviews: "debit_id",
  purchase_amendments: "proposal",
  split_invoices: "id",
  dock_loads: "id",
  carrier_updates: "load_id,version",
  dock_cartons: "id",
  dock_checks: "carton",
  sort_bins: "id",
  sort_log: "id",
  dock_issue_proposals: "id",
  dock_issue_reviews: "proposal",
  inspection_cases: "id",
  inspection_decisions: "case_id",
  publisher_dispatches: "case_id",
  publisher_credits: "case_id,seq",
  publisher_replacements: "id",
  replacement_reviews: "receipt",
  replacement_resends: "receipt",
  claim_rejections: "case_id",
  rejection_receipts: "case_id,inspection",
  supplier_disposals: "proposal",
  supplier_changes: "id",
  supplier_change_reviews: "request_id",
  bags: 'id collate "C"',
  packing_history: 'bag collate "C",action collate "C"',
  sample_closures: "sample",
  transfer_seal_checks: 'shipment,stage collate "C"',
  bag_samples: "id",
  sample_members: 'sample,bag collate "C"',
  sample_checks: "sample,attempt",
  seal_counts: "id",
  seal_readings: "count_id,pass",
  school_route_requests: "id",
  school_route_decisions: "request",
  school_collection_notices: 'school collate "C",revision',
  offline_return_checks: 'grant_id,bag collate "C"',
  sealed_transfers: "id",
  sealed_receipts: "transfer_id",
  delivery_rejections: "transfer_id",
  delivery_returns: "transfer_id",
  delivery_replacements: "transfer_id",
  replacement_dispatches: "transfer_id",
  replacement_counts: "shipment",
  return_tasks: "id",
  return_searches: "id",
  return_inspections: "inspection",
  return_losses: "id",
  return_loss_reviews: "loss",
  counter_route_exceptions: "request",
  counter_terms: "request",
  counter_waivers: "request",
  counter_withdrawals: "request",
  counter_claims: "id",
  claim_findings: "id",
  claim_checks: "finding",
  recovery_requests: "id",
  recovery_decisions: "request",
  offline_costs: 'grant_id,sku collate "C"',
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
  quote_consents: "order_id,quote",
  guest_access_requests: "id",
  guest_access_decisions: "request",
  guest_access_redemptions: "request",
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
  customer_bank_refs: 'reference collate "C"',
  customer_documents: "id",
  customer_splits: "document_id,trade_id",
  customer_note_lines: 'document_id,sku collate "C"',
  customer_reviews: "document_id",
  customer_actions: "id",
  action_reviews: "action_id",
  reversal_splits: "action_id,trade_id",
  return_policies: "id",
  policy_reviews: "policy_id",
  return_terms: "action_id",
  supplier_adjustments: "id",
  supplier_carry: 'history,purchase collate "C"',
  work_requests: "id",
  work_decisions: "request_id,version",
  credit_holds: "request_id",
  credit_deliveries: "invoice_id",
  credit_exceptions: "request_id,version",
  credit_allocations: 'request_id,version,sku collate "C"',
  delivery_cartons: 'reference collate "C"',
  refund_results: "action_id",
  exchange_postings: "action_id",
};
// Expose an immutable view for the migration regression. The test checks the
// full table set and ordering keys against PostgreSQL, independently of counts.
export const recoveryOrdering = Object.freeze(tables);
export const recoveryTableCount = Object.keys(tables).length;
// Never substitute a digest from the restored copy for missing source evidence.
export function sourceRecoveryDigest(report) {
  if (
    report?.ok !== true ||
    report.pending !== "0" ||
    typeof report.controlDigest !== "string" ||
    !/^[a-f0-9]{64}$/.test(report.controlDigest)
  ) {
    throw Error("Missing or incomplete recovery evidence. Rerun ./ops verify --env test");
  }
  return report.controlDigest;
}

export async function recoveryDigest(client, controls, {cutover=false}={}) {
  const digest = createHash("sha256").update("nbbh-recovery-v3\n");
  const volatile = new Set([
    "overdue_cartons",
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
    // Restore must reproduce the exact migration ledger. Deployment compares
    // business evidence before and after applying the verified SQL bundle.
    if (cutover && table === "migrations") continue;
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

// A logical dump may reproduce every row yet restore a stale invoice counter.
// Use only fixed identifiers in an isolated owner session. Never advance a
// counter, compare live sequence values to a snapshot, or grant report access.
const generatedKeys = [
  "audit.id", "bank_changes.seq", "cash_moves.number", "commission_activity.seq",
  "cost_history.id", "customer_documents.number", "edition_observations.seq",
  "invitation_events.id", "invoices.number", "journal.id", "moves.id", "outbox.id",
  "planning_failures.id", "pos_allocations.id", "replay_events.position",
  "requisitions.number", "school_quotation_copies.serial", "seasonal_rules.id",
  "shortages.id", "supplier_adjustments.id", "work_requests.number",
];

export async function verifyRecoverySequences(client) {
  const checks = generatedKeys.map(key => {
    const [table, column] = key.split(".");
    const sequence = `public.${table}_${column}_seq`;
    return `select '${key}' as key, (
      pg_get_serial_sequence('public.${table}', '${column}')::regclass = s.seqrelid
      and not s.seqcycle and s.seqincrement = 1 and s.seqcache = 1
      and n.next_id between s.seqstart and s.seqmax
      and n.next_id > coalesce((select max("${column}") from public.${table}), 0)
      and exists (select from pg_attribute a
        where a.attrelid='public.${table}'::regclass and a.attname='${column}'
          and a.atttypid=s.seqtypid
          and (a.attidentity='a' or exists (
            select from pg_attrdef d join pg_depend dep on dep.objid=d.oid
            where d.adrelid=a.attrelid and d.adnum=a.attnum
              and dep.classid='pg_attrdef'::regclass and dep.refclassid='pg_class'::regclass
              and dep.refobjid=s.seqrelid
              and pg_get_expr(d.adbin,d.adrelid)=format('nextval(%L::regclass)',s.seqrelid::regclass::text))))
    ) as valid from pg_sequence s
    cross join (select last_value::numeric + is_called::int as next_id from ${sequence}) n
    where s.seqrelid='${sequence}'::regclass`;
  });
  const { rows } = await client.query(checks.join("\nunion all\n"));
  const valid = new Set(rows.filter(row => row.valid === true).map(row => row.key));
  for (const key of generatedKeys) {
    if (!valid.has(key)) throw Error("Unsafe recovery sequence for " + key);
  }
  return valid;
}
