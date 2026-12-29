import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { reviewJson } from "./review-json.mjs";

// Cutover is stricter than recurring reconciliation. Ordinary work in progress
// must remain visible without making a running service unhealthy.
export const counts = [
  "open_grants",
  "quarantined_grants",
  "open_offline_conflicts",
  "open_shifts",
  "unsigned_shifts",
  "open_investigations",
  "overdue_payment_holds",
  "open_guest_access",
  "open_guest_disputes",
  "open_guest_refunds",
  "open_guest_access_reviews",
  "unassigned_sibling_issues",
  "open_counter_returns",
  "open_payment_reviews",
  "open_supplier_entries",
  "open_balance_batches",
  "open_customer_documents",
  "open_customer_actions",
  "open_collections",
  "open_collection_reversals",
  "open_route_disputes",
  "open_rejected_claims",
  "open_bank_rows",
  "open_bank_journals",
  "open_deposit_reviews",
  "open_deposit_changes",
  "open_commission_payments",
  "open_bank_maps",
  "open_bank_changes",
  "open_accounting_requests",
  "open_commission_changes",
  "legacy_cancellations",
  "open_supplier_changes",
  "open_invoice_corrections",
  "protected_payment_holds",
  "refunds_in_review",
  "unverified_claims",
  "open_merchant_statements",
  "unmatched_bank_entries",
  "unresolved_bank_debits",
  "unreconciled_supplier_payments",
];
export function noShipments(p) {
  return (
    p?.handoverComplete === false &&
    [
      "attempts",
      "originals",
      "rejections",
      "inTransit",
      "acknowledged",
      "verified",
      "replacementsReceived",
      "awaitingReturn",
      "awaitingReplacement",
    ].every((k) => p[k] === 0)
  );
}
// Check the underlying counts as well as the flags in physical_control.
function physicalEvidence(p) {
  if (!p || !["attempts", "originals", "rejections", "inTransit", "acknowledged",
    "verified", "replacementsReceived", "awaitingReturn", "awaitingReplacement",
    "quarantined", "missing", "inspecting", "publisherCases", "cartons", "unchecked",
    "openCartons", "openCopies", "toPlace"].every(k => Number.isSafeInteger(p[k]) && p[k] >= 0))
    return false;
  if (p.verified > p.acknowledged || p.replacementsReceived > Math.min(p.rejections,p.acknowledged) ||
      p.unchecked + p.openCartons > p.cartons || p.openCopies < p.openCartons) return false;
  if (p.consistentCounts && (p.attempts !== p.acknowledged + p.inTransit + p.rejections ||
      p.originals !== p.acknowledged + p.inTransit + p.awaitingReturn + p.awaitingReplacement))
    return false;
  if (p.handoverComplete && (!p.originals || p.originals !== p.acknowledged || p.verified !== p.acknowledged))
    return false;
  // Several rejections may belong to a single replacement chain. Once
  // handover is complete, at least one replacement must have arrived.
  if (p.handoverComplete && p.rejections > 0 && !p.replacementsReceived) return false;
  if (p.dockClear && (p.unchecked || p.openCartons || p.openCopies || p.toPlace)) return false;
  if (p.returnsClear && (p.quarantined || p.missing || p.inspecting || p.publisherCases)) return false;
  return true;
}
export function blockers(report) {
  const result = [];
  if (!physicalEvidence(report.physical)) result.push("physicalEvidence");
  if (report.ok !== true) result.push("consistency");
  if (report.bank_reconciled !== true) result.push("bank");
  for (const key of [
    "consistentCounts",
    "dockClear",
    "handoverComplete",
    "returnsClear",
  ])
    if (
      report.physical?.[key] !== true &&
      !(key === "handoverComplete" && noShipments(report.physical))
    )
      result.push(key);
  for (const key of counts)
    if (report[key] !== "0" && report[key] !== 0) result.push(key);
  return result;
}
// The socket pilot has no DNS database endpoint. Tie its close to the actual
// PostgreSQL cluster and to the same image revision as the local approval.
function gceHost(env) {
  assert.match(env.NBBH_GCE_CLUSTER, /^[1-9][0-9]{0,19}$/);
  return "gce-socket:" + env.NBBH_GCE_CLUSTER + "/nbbh_production";
}

export function compareGceClose(bytes, live, env, now = Date.now()) {
  assert.equal(env.DB_PROVIDER, "gce-socket");
  assert.equal(env.APP_ENV, "production");
  assert.match(env.NBBH_RELEASE, /^[0-9a-f]{40}$/);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), env.APPROVED_CLOSE_SHA256,
    "Wrong approved close file");
  const saved = reviewJson(new TextDecoder("utf-8", {fatal:true}).decode(bytes));
  const manifest = {environment:"production", revision:env.NBBH_RELEASE, releaseId:env.NBBH_RELEASE};
  const target = {environment:"production", dbHost:gceHost(env)};
  assert.equal(checkClose(live,manifest,target,now),checkClose(saved,manifest,target,now),
    "Cutover snapshot changed");
  assert.deepEqual(live.physical, saved.physical, "Physical controls changed");
  assert.ok(live.cutoff >= saved.cutoff, "Close predates the approved snapshot");
}

export function closeRecord(report, cutoff, env) {
  const blocked = blockers(report);
  return {
    format: "nbbh-close-v1",
    environment: env.APP_ENV,
    releaseId: env.DB_PROVIDER === "gce-socket" ? env.NBBH_RELEASE : env.NBBH_RELEASE_ID,
    revision: env.NBBH_RELEASE,
    host: env.DB_PROVIDER === "gce-socket" ? gceHost(env) : env.DB_HOST,
    cutoff,
    controlDigest: report.controlDigest,
    ok: report.ok,
    bank_reconciled: report.bank_reconciled,
    physical: report.physical,
    noShipments: noShipments(report.physical),
    ...Object.fromEntries(counts.map((k) => [k, report[k]])),
    blocked,
    cleared: blocked.length === 0,
  };
}
export function checkClose(record, manifest, target, now = Date.now()) {
  assert(
    record.format === "nbbh-close-v1" &&
      record.environment === "production" &&
      manifest.environment === record.environment &&
      target.environment === record.environment &&
      record.host &&
      record.host === target.dbHost &&
      record.releaseId === manifest.releaseId &&
      record.revision === manifest.revision,
    "Cutover target mismatch",
  );
  assert.match(record.controlDigest, /^[a-f0-9]{64}$/);
  const at = Date.parse(record.cutoff);
  assert(
    Number.isFinite(at) && new Date(at).toISOString() === record.cutoff && at <= now && now - at < 3600000,
    "Stale cutover snapshot",
  );
  assert(
    record.cleared === true &&
      record.noShipments === noShipments(record.physical) &&
      Array.isArray(record.blocked) &&
      record.blocked.length === 0 &&
      blockers(record).length === 0,
    "Cutover blocked",
  );
  return record.controlDigest;
}

// Called only after manifest and image verification. Keep application startup
// behind the second comparison if a migration changed any business balances.
export async function frozenActivation({acquire,release,stop,running,close,activate}) {
  acquire();
  try {
    stop();
    assert.equal(running(),"","Writers still running");
    close();
    assert.equal(running(),"","Writers restarted during cutover");
    await activate();
  } catch (error) {
    // Leave the lock in place for explicit operator recovery even if stop fails.
    stop();
    throw error;
  }
  release();
}

export function applyClose({
  manifest,
  target,
  signed,
  report,
  migrate,
  revalidate,
}) {
  function compare() {
    const live = report();
    assert.equal(
      checkClose(live, manifest, target),
      checkClose(signed, manifest, target),
      "Cutover snapshot changed",
    );
    assert.ok(live.cutoff >= signed.cutoff, "Close predates the approved snapshot");
    assert.deepEqual(
      live.physical,
      signed.physical,
      "Physical controls changed",
    );
    revalidate();
  }
  assert(["deploy", "rollback"].includes(manifest.purpose));
  compare();
  if (manifest.purpose === "deploy") {
    migrate();
    compare();
  }
}
