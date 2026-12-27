// Accept only the fixed, integer gauges used by the protected host monitor.
export function healthSignals(text) {
  const checks = {
    probe_available: (n) => n !== 1,
    service_restricted: (n) => n !== 0,
    pool_waiting: (n) => n !== 0,
    oldest_job_seconds: (n) => n < 0 || n > 30,
    worker_age_seconds: (n) => n < 0 || n > 45,
    alarm_server_errors: (n) => n !== 0,
    alarm_sale_p95: (n) => n !== 0,
    alarm_checkout_review: (n) => n !== 0,
  };
  const values = new Map();
  for (const line of text.split("\n")) {
    const m = /^nbbh_([a-z0-9_]+) (-?\d+)$/.exec(line);
    if (!m || !Object.hasOwn(checks, m[1])) continue;
    if (values.has(m[1])) return ["metrics_invalid"];
    values.set(m[1], Number(m[2]));
  }
  if (!values.has("probe_available")) return ["metrics_invalid"];
  if (values.get("probe_available") !== 1) return ["probe_unavailable"];
  const signals = [];
  for (const [name, check] of Object.entries(checks)) {
    if (!Number.isSafeInteger(values.get(name))) return ["metrics_invalid"];
    if (check(values.get(name))) signals.push(name);
  }
  return signals;
}
