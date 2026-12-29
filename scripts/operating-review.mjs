// Restricted, read-only operator reports. No order release or journal writes.
import { z } from "zod";
import { calendarDate } from "../packages/contracts/calendar.ts";
import pg from "pg";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { reviewJson } from "./review-json.mjs";
import { target } from "../database/target.mjs";
const ref = z.string().regex(/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,99}$/);
const payments = z
  .array(
    z.strictObject({
      settlement: ref,
      bankReference: ref,
      feePaise: z.int().nonnegative(),
      netPaise: z.int().positive(),
      paymentIds: z.array(ref).min(1),
    }),
  )
  .min(1);
export function compare(raw, records) {
  const source = typeof raw === "string" ? raw : new TextDecoder("utf-8", { fatal: true }).decode(raw);
  const statements = payments.parse(reviewJson(source));
  const entries = new Map(records.map((x) => [x.payment_id, x]));
  if (entries.size !== records.length) throw Error("Duplicate evidence payment");
  const refs = new Set(),
    settlements = new Set(),
    ids = new Set(),
    issues = [];
  for (const row of statements) {
    if (refs.has(row.bankReference) || settlements.has(row.settlement))
      throw Error("Duplicate bank reference or settlement");
    refs.add(row.bankReference);
    settlements.add(row.settlement);
    let gross = 0n;
    for (const id of row.paymentIds) {
      if (ids.has(id)) throw Error("Repeated payment");
      ids.add(id);
      const x = entries.get(id);
      if (!x || x.settlement !== row.settlement || x.status !== "BANK_REVIEW") {
        issues.push({
          id,
          reason: !x
            ? "UNKNOWN"
            : x.settlement !== row.settlement
              ? "SETTLEMENT_MISMATCH"
              : x.status,
        });
        continue;
      }
      gross += BigInt(x.amount);
    }
    if (gross !== BigInt(row.netPaise) + BigInt(row.feePaise))
      issues.push({
        settlement: row.settlement,
        reason: "GROSS_NET_DIFFERENCE",
      });
  }
  for (const x of records)
    if (!ids.has(x.payment_id)) {
      if (x.settlement) issues.push({ id: x.payment_id, reason: "MISSING_BANK_ROW" });
      else if (x.status !== "FAILED") issues.push({ id: x.payment_id, reason: x.status });
    }
  return {
    status: "REVIEW_ONLY",
    postingAllowed: false,
    sourceDigest: createHash("sha256").update(raw).digest("hex"),
    issues,
    balanced: issues.length === 0,
  };
}
export async function weeks(client, cutoff, location) {
  calendarDate.parse(cutoff);
  ref.parse(location);
  const { rows } = await client.query(
    `with grouped as (
 select h.sku, (($1::date-1-(h.at at time zone 'Asia/Kolkata')::date)/7)::int w,sum(h.units) units
 from cost_history h join invoices i on i.id=h.invoice
 where i.loc=$2 and h.units>0 and h.at >= (($1::date-728)::timestamp at time zone 'Asia/Kolkata')
 and h.at < ($1::date::timestamp at time zone 'Asia/Kolkata')
 and $1::date <= (now() at time zone 'Asia/Kolkata')::date
 group by 1,2)
 select sku,jsonb_object_agg(w,units::text) values_by_week from grouped group by sku order by sku`,
    [cutoff, location],
  );
  if (!rows.length)
    throw Error("Check cutoff and location. No historical issues found");
  const numbers = Array.from({ length: 104 }, (_, i) => i);
  const lines = [["location", "sku", ...numbers.map((n) => "w" + (n + 1))]];
  for (const row of rows) {
    ref.parse(row.sku);
    const values = numbers.map((n) => row.values_by_week[103 - n] ?? "0");
    if (!values.every((v) => /^[0-9]{1,8}$/.test(v)))
      throw Error("Verify volume");
    lines.push([location, row.sku, ...values]);
  }
  return lines.map((x) => x.join(",")).join("\n") + "\n";
}
export async function bankReview(client, raw) {
  // Use the same conflict and deadline decisions as the staff payment desk.
  const { rows } = await client.query(
    "select payment_id,amount,settlement,status from payment_status order by payment_id",
  );
  return compare(raw, rows);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [mode, out, input, location] = process.argv.slice(2);
  if (
    !["weeks", "bank"].includes(mode) ||
    !["test", "local", "recovery"].includes(process.env.APP_ENV)
  )
    throw Error("Local review only");
  const client = new pg.Client(target().config);
  await client.connect();
  try {
    await client.query("begin isolation level repeatable read read only");
    let report;
    if (mode === "weeks") report = await weeks(client, input, location);
    else {
      const result = await bankReview(client, readFileSync(input));
      report = JSON.stringify(result, null, 2) + "\n";
      if (!result.balanced) process.exitCode = 1;
    }
    await client.query("commit");
    writeFileSync(out, report, { mode: 0o600, flag: "wx" });
  } finally {
    await client.end();
  }
}
