import { readEvidence, reviewJson } from "./review-json.mjs";
// Offline review only. Input files are complete isolated exports, never a live database.
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { z } from "zod";
import { dryRun } from "./history.mjs";
const name = z.string().trim().min(1).max(200);
const review = z.strictObject({
  source: name,
  fromWatermark: name,
  toWatermark: name,
  mappings: z.array(
    z.strictObject({
      alias: name,
      schoolId: name,
      proposedBy: name,
      reviewedBy: name,
      reference: name,
    }),
  ),
});
export function compareArchives(beforeRaw, afterRaw, reviewRaw) {
  const config = review.parse(reviewJson(reviewRaw));
  if (config.fromWatermark === config.toWatermark)
    throw Error("Supply distinct snapshot watermarks");
  const schools = new Map();
  for (const m of config.mappings) {
    if (m.proposedBy.toLowerCase() === m.reviewedBy.toLowerCase())
      throw Error("Separate school review required");
    if (schools.has(m.alias)) throw Error("Duplicate school mapping");
    schools.set(m.alias, m.schoolId);
  }
  function snapshot(raw, watermark) {
    const data = dryRun(raw);
    const issues = [...data.issues];
    const rows = new Map();
    for (const row of data.accepted) {
      const schoolId = schools.get(row.original.school.trim());
      if (!schoolId) issues.push({ id: row.id, reason: "UNMAPPED_SCHOOL" });
      rows.set(row.id, { checksum: row.checksum, schoolId });
    }
    return {
      rows,
      totals: data.totals,
      summary: {
        watermark,
        sourceDigest: data.sourceDigest,
        issues,
        accepted: rows.size,
      },
    };
  }
  const before = snapshot(beforeRaw, config.fromWatermark),
    after = snapshot(afterRaw, config.toWatermark);
  const clean = !before.summary.issues.length && !after.summary.issues.length;
  const changes = [],
    groups = new Map();
  if (clean) {
    for (const id of new Set([...before.rows.keys(), ...after.rows.keys()])) {
      const a = before.rows.get(id),
        b = after.rows.get(id);
      if (a?.checksum === b?.checksum) continue;
      changes.push({
        id,
        kind: !a ? "ADDED" : !b ? "REMOVED" : "CHANGED",
        before: a ?? null,
        after: b ?? null,
      });
    }
    for (const [side, snap] of [
      ["before", before],
      ["after", after],
    ]) {
      for (const t of snap.totals) {
        const schoolId = schools.get(t.school);
        for (const method of ["cashPaise", "unverifiedUpiPaise"]) {
          const key = JSON.stringify([schoolId, t.date, method]);
          const group = groups.get(key) ?? {
            schoolId,
            date: t.date,
            method,
            before: 0,
            after: 0,
          };
          group[side] += t[method];
          if (!Number.isSafeInteger(group[side]))
            throw Error("Review combined school totals");
          groups.set(key, group);
        }
      }
    }
  }
  return {
    mode: "ARCHIVE_COMPARISON",
    postingAllowed: false,
    source: config.source,
    mappingDigest: createHash("sha256").update(reviewRaw).digest("hex"),
    before: before.summary,
    after: after.summary,
    status: clean ? "REVIEW_ONLY" : "RESOLVE_EXCEPTIONS",
    changes: clean ? changes : null,
    controls: clean
      ? [...groups.values()].map((g) => ({ ...g, delta: g.after - g.before }))
      : null,
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const [before, after, mapping, output] = process.argv.slice(2);
  if (!output)
    throw Error("Expected baseline.json current.json review.json output.json");
  const report = compareArchives(
    ...[before, after, mapping].map(readEvidence),
  );
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  console.log(report.status);
  if (report.status === "RESOLVE_EXCEPTIONS") process.exitCode = 2;
}
