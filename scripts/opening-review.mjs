import { readEvidence, reviewJson } from "./review-json.mjs";
// Read-only tie-out against independently supplied stock and trial balance totals.
import { parse } from "csv-parse/sync";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { instant } from "../packages/contracts/calendar.ts";
import { z } from "zod";
import { controlRow } from "../packages/contracts/control.ts";
const units = z.int().nonnegative();
const statement = z.strictObject({
  source: z.string().trim().min(1),
  cutoff: instant,
  locations: z
    .array(
      z.strictObject({
        location: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/),
        stockUnits: units,
        stockPaise: units,
        customerAdvancePaise: units.default(0),
        supplierAdvancePaise: units.default(0),
        arPaise: units,
        apPaise: units,
        cashPaise: units.default(0),
        bankPaise: units.default(0),
      }),
    )
    .min(1),
});
const hash = (raw) => createHash("sha256").update(raw).digest("hex");
export function review(manifest, files) {
  const { locations, cutoff, source } = statement.parse(manifest);
  const sites = new Map(
    locations.map((x) => [
      x.location,
      {
        location: x.location,
        stockUnits: 0,
        stockPaise: 0,
        customerAdvancePaise: 0,
        supplierAdvancePaise: 0,
        arPaise: 0,
        apPaise: 0,
        cashPaise: 0,
        bankPaise: 0,
      },
    ]),
  );
  if (!files.length || sites.size !== locations.length)
    throw Error("Missing files or duplicate location");
  const refs = new Set(),
    accounts = new Set(),
    stock = new Set(),
    inputs = [];
  for (const raw of files) {
    if (Buffer.byteLength(raw) > 900000) throw Error("Split oversized file");
    const rows = parse(raw, {
      bom: true,
      columns: (headers) => {
        if (new Set(headers).size !== headers.length)
          throw Error("Duplicate headings");
        return headers;
      },
      trim: true,
      skip_empty_lines: true,
      max_record_size: 2500,
    });
    if (!rows.length || rows.length > 500)
      throw Error("Expected 1 to 500 rows");
    inputs.push({ sha256: hash(raw), count: rows.length });
    rows.forEach((row, i) => {
      for (const key of ["quantity", "amountPaise", "revision"])
        if (/^\d+$/.test(row[key])) row[key] = Number(row[key]);
      const r = controlRow.parse(row);
      const site = sites.get(r.location);
      if (
        !site ||
        ![
          "STOCK",
          "AR",
          "AP",
          "CASH",
          "BANK",
          "CUSTOMER_ADVANCE",
          "SUPPLIER_ADVANCE",
        ].includes(r.kind) ||
        refs.has(r.reference.toUpperCase())
      )
        throw Error(
          "Unknown location, invalid kind or repeated source at file " +
            inputs.length +
            " row " +
            (i + 2),
        );
      refs.add(r.reference.toUpperCase());
      if (["CASH", "BANK"].includes(r.kind)) {
        const key = r.kind + ":" + r.code.toUpperCase();
        if (r.revision !== 0 || !r.amountPaise || accounts.has(key))
          throw Error("Expected unique initial cash or bank opening");
        accounts.add(key);
        site[r.kind === "BANK" ? "bankPaise" : "cashPaise"] += r.amountPaise;
      } else if (r.kind === "STOCK") {
        const id = JSON.stringify([r.location, r.code]);
        if (stock.has(id)) throw Error("Duplicate stock opening");
        // The posting path values stock at an integral unit cost in paise.
        if (r.amountPaise % r.quantity !== 0)
          throw Error("Opening stock has a fractional unit cost in paise");
        stock.add(id);
        site.stockUnits += r.quantity;
        site.stockPaise += r.amountPaise;
      } else if (r.kind === "CUSTOMER_ADVANCE")
        site.customerAdvancePaise += r.amountPaise;
      else if (r.kind === "SUPPLIER_ADVANCE")
        site.supplierAdvancePaise += r.amountPaise;
      else site[r.kind === "AR" ? "arPaise" : "apPaise"] += r.amountPaise;
    });
  }
  const results = locations.map((expected) => {
    const actual = sites.get(expected.location);
    if (
      Object.entries(actual).some(
        ([k, v]) => k !== "location" && !Number.isSafeInteger(v),
      )
    )
      throw Error("Opening total outside safe integer range");
    return {
      expected,
      actual,
      matches: Object.keys(expected).every((k) => actual[k] === expected[k]),
    };
  });
  return {
    source,
    cutoff,
    inputs,
    results,
    balanced: results.every((x) => x.matches),
    status: "REVIEW_ONLY",
    postingAllowed: false,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [statementFile, output, ...inputs] = process.argv.slice(2);
  const report = review(
    reviewJson(readEvidence(statementFile)),
    inputs.map(readEvidence),
  );
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  if (!report.balanced) process.exitCode = 1;
}
