import assert from "node:assert/strict";

// The legacy trials use rounded milliseconds. A p95 displayed exactly at
// the threshold may have rounded up from a passing measurement.
function checkTrial(run, rounds, baseline = false) {
  const { setup, resources, latency, completion, monitor } = run;
  const interval = rounds === 600 ? 12000 : 30000;
  assert.equal(setup.sessions, 25);
  assert.equal(setup.schools, 4);
  assert.equal(setup.rounds, rounds);
  assert.equal(run.roundsCompleted, rounds);
  assert.equal(resources.pending, 0);
  assert.equal(resources.cpuLimit, "200000 100000");
  assert.equal(resources.memoryLimit, "4294967296");
  assert.ok(Number.isSafeInteger(resources.samples) && resources.samples > 0);
  assert.ok(Number.isSafeInteger(resources.peakConnections));
  assert.ok(Number.isSafeInteger(resources.meanCpuPercentOneCore) &&
    resources.meanCpuPercentOneCore >= 0 && resources.meanCpuPercentOneCore <= 200);
  assert.ok(Number.isSafeInteger(resources.peakActive) && resources.peakActive > 0 &&
    resources.peakActive <= resources.peakConnections);
  assert.ok(Number.isSafeInteger(resources.peakMiB) && resources.peakMiB > 0 && resources.peakMiB <= 4096);
  assert.ok(Number.isSafeInteger(resources.jobs) && resources.jobs >= rounds * 17);
  assert.match(resources.max_lag_ms, /^(0|[1-9][0-9]*)$/);
  assert.deepEqual(monitor.signals, []);
  // Historical windows were captured after ten minutes at fixed cadence.
  // Include counter sales and school approvals, both counted by the monitor.
  assert.deepEqual(monitor.window.slice(0, 6), [
    "nbbh_completed_sales_10m " + (600000 / interval * 17),
    "nbbh_slow_sales_10m 0",
    "nbbh_alarm_server_errors 0",
    "nbbh_alarm_sale_p95 0",
    "nbbh_alarm_checkout_review 0",
    "nbbh_oldest_job_seconds 0",
  ]);
  assert.equal(monitor.window.length, 7);
  assert.match(monitor.window[6], /^nbbh_worker_age_seconds (?:[0-9]|[1-3][0-9]|4[0-5])$/);
  const targets = { checkout: 2000, approval: 2000, queue: 3000, guest: null };
  assert.deepEqual(latency.map(m => m.operation).sort(), Object.keys(targets).sort());
  const failed = [];
  for (const m of latency) {
    assert.equal(m.count, rounds * (m.operation === "checkout" ? 9 : 8));
    assert.ok([m.p50, m.p95, m.max].every(Number.isSafeInteger));
    assert.ok(0 <= m.p50 && m.p50 <= m.p95 && m.p95 <= m.max);
    assert.equal(m.targetMs, targets[m.operation]);
    if (m.targetMs === null) assert.equal(m.underTarget, null);
    else {
      assert.equal(typeof m.underTarget, "boolean");
      if (m.p95 !== m.targetMs) assert.equal(m.underTarget, m.p95 < m.targetMs);
      if (!m.underTarget) failed.push(m.operation);
    }
  }
  assert.deepEqual(failed, baseline ? ["queue"] : []);
  if (rounds === 30) {
    assert.equal(run.reviewIntervalMs, baseline ? 4000 : 2000);
    assert.deepEqual(run.missedTargets, failed);
    assert.equal(run.sales, rounds * 9);
    assert.equal(run.orders, rounds * 8);
  } else {
    assert.equal(setup.intervalMs, interval);
    assert.equal(run.checkpoints.length, 8);
    let previous = 0;
    for (const [i, point] of run.checkpoints.entries()) {
      assert.equal(point.round, (i + 1) * 75);
      assert.equal(point.orders, point.round * 8);
      assert.equal(point.sales, point.round * 9);
      assert.ok(Number.isSafeInteger(point.elapsedSeconds) && point.elapsedSeconds > previous);
      assert.ok(point.elapsedSeconds >= (point.round - 1) * interval / 1000);
      previous = point.elapsedSeconds;
    }
    assert.ok(previous <= Math.round(completion.elapsed / 1000));
  }
  if (baseline) {
    assert.equal(completion, null);
    assert.equal(run.reconciled, null);
  } else {
    assert.equal(run.reconciled, true);
    assert.equal(completion.failures, 0);
    assert.equal(completion.sales, rounds * 9);
    assert.equal(completion.orders, rounds * 8);
    assert.ok(Number.isSafeInteger(completion.elapsed));
    assert.ok(completion.elapsed >= rounds * interval - 2 && completion.elapsed <= rounds * interval * 1.01);
  }
}

export function checkPerformanceEvidence(paired, soak, report, contract) {
  assert.equal(paired.migration, 123);
  assert.equal(soak.migration, 123);
  assert.equal(soak.contract, contract);
  checkTrial(paired.baseline, 30, true);
  checkTrial(paired.revised, 30);
  checkTrial(soak, 600);
  const rows = heading => {
    const sections = report.split("## " + heading + " through migration 123\n");
    assert.equal(sections.length, 2, "Missing or repeated historical section");
    const section = sections[1].split("\n## ")[0];
    const body = section.split("\n").filter(line => line.trim().startsWith("|")).slice(2);
    assert.equal(body.length, 4, "Historical table row count mismatch");
    return { section, rows: body.map(line => line.trim().split("|").slice(1, -1).map(cell => cell.trim())) };
  };
  const {rows: soakRows, section: soakText} = rows("Two-hour local load test");
  const {rows: queueRows, section: queueText} = rows("Fifteen-minute reviewer queue trials");
  const a = soak.resources, b = paired.revised.resources;
  const number = value => value.toLocaleString("en-US");
  for (const field of [
    number(a.jobs) + " jobs", a.max_lag_ms + " ms maximum observed lag",
    number(a.peakMiB) + " MiB", "peak database connections " + a.peakConnections + " and",
    "average CPU " + a.meanCpuPercentOneCore + "%", "850 sales, zero slow sales",
  ]) assert.ok(soakText.includes(" " + field), "Historical soak resources mismatch");
  for (const field of [
    b.jobs + " processed jobs", b.max_lag_ms + " ms maximum recorded job lag",
    b.peakConnections + " peak connections", b.peakMiB + " MiB peak memory",
  ]) assert.ok(queueText.includes(" " + field), "Historical queue resources mismatch");
  checkSoakTable(soak, soakRows);
  for (const m of paired.revised.latency) {
    const before = paired.baseline.latency.find(x => x.operation === m.operation);
    assert.deepEqual(queueRows.find(row => row[0] === m.operation),
      [m.operation, m.count, before.p95, m.p95, m.targetMs ?? "Unspecified"].map(String),
      "Historical queue comparison mismatch");
  }
}

function checkSoakTable(soak, soakRows) {
  const labels = {checkout:"Counter checkout", approval:"Reviewer approval", queue:"Submission to visible queue row", guest:"Family submission"};
  for (const m of soak.latency) {
    const expected = [labels[m.operation], m.count, m.p50, m.p95, m.max, m.targetMs ?? "Unspecified"];
    assert.deepEqual(soakRows.find(row => row[0] === labels[m.operation]),
      expected.map(x => x.toLocaleString("en-US")), "Historical soak table mismatch");
  }
}

export function checkAuditSoak(run, report) {
  assert.equal(run.contract, "9.38.0");
  assert.equal(run.migration, 126);
  assert.equal(run.archiveSha256, "c1da776bf33efa3c5d6322a211a0b3cdb01e2725a5879f75847e11c96383119d");
  assert.equal(run.logSha256, "bff92bad9fbf7539469af259c98737e69ac3a7bb80c4969fb48d0bd792d8ddfa");
  checkTrial(run, 600);
  assert.equal(run.completion.elapsed, 7200000);
  const totals = run.controls;
  assert.equal(totals.invoices, String(run.completion.sales + run.completion.orders));
  assert.equal(totals.receipts, totals.invoices);
  for (const key of ["cash","journal_cash","billed"]) assert.equal(totals[key],"534000000");
  for (const key of ["pending","stock_drift","missing_journals","cash_differences","unsigned_shifts"])
    assert.equal(totals[key],"0");
  assert.equal(totals.bank_reconciled, true);
  assert.equal(totals.watermark, "34231");
  const sections = report.split("## Two-hour local load test through migration 126\n");
  assert.equal(sections.length, 2);
  const section = sections[1].split("\n#")[0];
  assert.ok(section.includes("](../evidence/v9-soak-126.json)"));
  const rows = section.split("\n").filter(line=>line.startsWith("|")).slice(2);
  assert.equal(rows.length,4);
  checkSoakTable(run,rows.map(line=>line.split("|").slice(1,-1).map(cell=>cell.trim())));
  const r = run.resources;
  for (const phrase of [
    "10,200 invoices and receipts", "534,000,000 paise",
    r.jobs.toLocaleString("en-US")+" jobs", "lag of "+r.max_lag_ms+" ms",
    r.peakMiB.toLocaleString("en-US")+" MiB", r.peakConnections+" peak database connections",
  ]) assert.ok(section.includes(" "+phrase), "Audit soak resources mismatch");
}
