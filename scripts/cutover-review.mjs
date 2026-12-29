import { readEvidence, reviewJson } from "./review-json.mjs";
import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { parse } from "csv-parse/sync";
import { calendarDate } from "../packages/contracts/calendar.ts";
import { z } from "zod";
import { dryRun } from "./history.mjs";
import { review } from "./opening-review.mjs";
const label = z.string().trim().min(1);
const config = z.strictObject({
  statement: z.unknown(),
  aliases: z.array(z.strictObject({ school: label, location: label })).min(1),
  controls: z
    .array(
      z.strictObject({
        location: label,
        date: calendarDate,
        cashPaise: z.int().nonnegative(),
        unverifiedUpiPaise: z.int().nonnegative(),
      }),
    )
    .min(1),
});
const hash = (s) => createHash("sha256").update(s).digest("hex");
export function cutover(manifest, legacy, files) {
  const { statement, aliases, controls } = config.parse(manifest);
  const opening = review(statement, files);
  const archive = dryRun(legacy);
  const locations = new Set(opening.results.map((x) => x.expected.location));
  const names = new Map();
  for (const a of aliases) {
    if (names.has(a.school) || !locations.has(a.location))
      throw Error("Duplicate or unknown school mapping");
    names.set(a.school, a.location);
  }
  const refs = new Set(
    files.flatMap((raw) =>
      parse(raw, {
        columns: true,
        bom: true,
        trim: true,
        skip_empty_lines: true,
      }).map((r) => r.reference.trim().toUpperCase()),
    ),
  );
  const exceptions = [...archive.issues];
  // Legacy dates are civil days in India. A day starting on or after
  // the opening instant cannot belong to the preceding archive.
  // Date.parse truncates fractions after milliseconds. Only a tie at
  // the start of a day needs the remaining precision to classify it.
  const cutoff = Date.parse(opening.cutoff);
  const submillisecond = /\.\d{3}\d*[1-9]\d*(?:Z|[+-])/.test(opening.cutoff);
  if (!Number.isFinite(cutoff)) throw Error("Invalid opening cutoff");
  for (const { id } of archive.accepted)
    if (refs.has(id.trim().toUpperCase()))
      exceptions.push({ id, reason: "OPENING_REFERENCE_OVERLAP" });
  const key = (location, date) => JSON.stringify([location, date]);
  const map = new Map();
  for (const row of controls) {
    const id = key(row.location, row.date);
    if (map.has(id) || !locations.has(row.location))
      throw Error("Duplicate or unknown daily control");
    map.set(id, {
      expected: row,
      cashPaise: 0,
      unverifiedUpiPaise: 0,
      groups: 0,
    });
  }
  for (const row of archive.totals) {
    const start = Date.parse(row.date + "T00:00:00+05:30");
    if (start > cutoff || (start === cutoff && !submillisecond))
      exceptions.push({school:row.school,date:row.date,reason:"OUTSIDE_ARCHIVE_PERIOD"});
    else if (start + 86_400_000 > cutoff)
      exceptions.push({school:row.school,date:row.date,reason:"PARTIAL_ARCHIVE_DAY"});
    const location = names.get(row.school);
    const group = map.get(key(location, row.date));
    if (!group) {
      exceptions.push({
        ...row,
        reason: location ? "MISSING_CONTROL" : "UNMAPPED",
      });
      continue;
    }
    group.groups++;
    for (const k of ["cashPaise", "unverifiedUpiPaise"]) {
      group[k] += row[k];
      if (!Number.isSafeInteger(group[k])) throw Error("Daily total overflow");
    }
  }
  const days = [...map.values()];
  for (const day of days)
    if (
      !day.groups ||
      day.cashPaise !== day.expected.cashPaise ||
      day.unverifiedUpiPaise !== day.expected.unverifiedUpiPaise
    )
      exceptions.push({
        location: day.expected.location,
        date: day.expected.date,
        reason: "DAILY_MISMATCH",
      });
  return {
    status: "REVIEW_ONLY",
    postingAllowed: false,
    manifestDigest: hash(JSON.stringify(manifest)),
    sourceDigest: archive.sourceDigest,
    opening,
    days,
    exceptions,
    balanced: opening.balanced && !exceptions.length,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [manifest, legacy, output, ...files] = process.argv.slice(2);
  const read = readEvidence;
  const report = cutover(
    reviewJson(read(manifest)),
    read(legacy),
    files.map(read),
  );
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  if (!report.balanced) process.exitCode = 1;
}
