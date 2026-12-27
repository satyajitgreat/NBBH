import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { parse } from "csv-parse/sync";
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
        date: z.iso.date(),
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
  const read = (f) => readFileSync(f, "utf8");
  const report = cutover(
    JSON.parse(read(manifest)),
    read(legacy),
    files.map(read),
  );
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  if (!report.balanced) process.exitCode = 1;
}
