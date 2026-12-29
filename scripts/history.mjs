import { readEvidence, reviewJson } from "./review-json.mjs";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { calendarDate } from "../packages/contracts/calendar.ts";
import { z } from "zod";
import { pathToFileURL } from "node:url";
const hash = (s) => createHash("sha256").update(s).digest("hex");
const rupees = z
  .union([z.string(), z.number()])
  .transform(String)
  .pipe(z.string().regex(/^\d{1,10}(\.\d{1,2})?$/))
  .transform((v) => {
    const [whole, fraction = ""] = v.split(".");
    return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  });
const schema = z.looseObject({
  id: z.union([z.string().trim().min(1), z.int()]).transform(String),
  date: calendarDate,
  school: z.string().trim().min(1),
  qty: z.array(z.int().nonnegative().nullable()).length(12),
  cash: rupees,
  upi: rupees,
});
export function dryRun(raw) {
  // Validate numeric tokens before a floating-point conversion can hide
  // extra decimal places. Preserve valid numeric fields in the source row.
  const records = reviewJson(raw, function (key, value, context) {
    if (typeof value !== "number") return value;
    const token = context.source;
    // Keep the original token for opaque legacy metadata. A raw JSON value
    // also fails the typed control fields rather than rounding into validity.
    if (Array.isArray(this) && !/^\d+(?:\.0+)?$/.test(token)) return JSON.rawJSON(token);
    if (key === "cash" || key === "upi") {
      if (!/^\d{1,10}(?:\.\d{1,2}0*)?$/.test(token)) return JSON.rawJSON(token);
      return value;
    }
    if (key === "id" && !/^-?\d+(?:\.0+)?$/.test(token)) return JSON.rawJSON(token);
    if (!/^-?\d+(?:\.0+)?$/.test(token) || !Number.isSafeInteger(value)) return JSON.rawJSON(token);
    return value;
  }),
    seen = new Map(),
    totals = new Map(),
    issues = [],
    accepted = [];
  if (!Array.isArray(records)) throw Error("Expected a JSON array");
  for (const [i, original] of records.entries()) {
    const result = schema.safeParse(original);
    if (!result.success) {
      issues.push({
        row: i + 1,
        reason: "REVIEW",
        fields: result.error.issues.map((x) => x.path.join(".")),
      });
      continue;
    }
    const x = result.data,
      checksum = hash(JSON.stringify(original));
    if (seen.has(x.id)) {
      issues.push({
        row: i + 1,
        reason: seen.get(x.id) === checksum ? "DUPLICATE" : "CONFLICT",
      });
      continue;
    }
    seen.set(x.id, checksum);
    accepted.push({ id: x.id, checksum, original });
    const key = JSON.stringify([x.school, x.date]),
      group = totals.get(key) ?? {
        school: x.school,
        date: x.date,
        cashPaise: 0,
        unverifiedUpiPaise: 0,
      };
    group.cashPaise += x.cash;
    group.unverifiedUpiPaise += x.upi;
    if (
      ![group.cashPaise, group.unverifiedUpiPaise].every(Number.isSafeInteger)
    )
      throw Error("Review totals outside safe range");
    totals.set(key, group);
  }
  return {
    mode: "ARCHIVE_PREVIEW",
    sourceDigest: hash(raw),
    accepted,
    issues,
    totals: [...totals.values()],
    postingAllowed: false,
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const [input, output] = process.argv.slice(2);
  const report = dryRun(readEvidence(input));
  fs.writeFileSync(output, JSON.stringify(report, null, 2), {
    mode: 0o600,
    flag: "wx",
  });
  console.log({
    accepted: report.accepted.length,
    review: report.issues.length,
    digest: report.sourceDigest,
  });
  if (report.issues.length) process.exitCode = 2;
}
