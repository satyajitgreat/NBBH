import assert from "node:assert/strict";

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
  "open_guest_disputes",
  "open_guest_refunds",
  "open_guest_access_reviews",
  "unassigned_sibling_issues",
  "open_counter_returns",
  "open_payment_reviews",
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
export function blockers(report) {
  const result = [];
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
export function closeRecord(report, cutoff, env) {
  const blocked = blockers(report);
  return {
    format: "nbbh-close-v1",
    environment: env.APP_ENV,
    releaseId: env.NBBH_RELEASE_ID,
    revision: env.NBBH_RELEASE,
    host: env.DB_HOST,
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
    Number.isFinite(at) && at <= now && now - at < 3600000,
    "Stale cutover snapshot",
  );
  assert(
    record.cleared === true &&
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
