import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export function checkBankClearance(statements, journals) {
  assert.equal(process.env.APP_ENV, "test");
  assert.equal(process.env.NBBH_DRILL, "disposable");
  // The last API response can precede the committed outbox sweep.
  const wait = fileURLToPath(new URL("../scripts/wait-test-outbox.mjs", import.meta.url));
  const worker = spawnSync(process.execPath, [wait], { encoding: "utf8" });
  assert.equal(worker.status, 0, worker.stderr);
  const script = fileURLToPath(new URL("../scripts/reconcile.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [script, "--require-bank-match"], { encoding: "utf8" });
  assert.ok(result.stdout, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(Number(report.open_merchant_statements), statements);
  assert.equal(Number(report.unmatched_bank_entries), journals);
  const cleared = statements === 0 && journals === 0;
  assert.equal(report.bank_reconciled, cleared);
  assert.equal(report.ok, cleared);
  assert.equal(result.status, cleared ? 0 : 1);
}
