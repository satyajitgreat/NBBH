import { controlRow } from "./contracts/control.ts";
import { price, type Table } from "./intake.ts";
export const layouts = {
  CUSTOMER: ["code", "label", "contact", "segment", "limitPaise", "revision"],
  SUPPLIER: ["code", "label", "contact", "revision"],
  STOCK: ["code", "location", "reference", "quantity", "amountPaise"],
  CUSTOMER_ADVANCE: ["code", "location", "reference", "amountPaise"],
  SUPPLIER_ADVANCE: ["code", "location", "reference", "amountPaise"],
  APPLY_INVOICE: ["reference", "advance", "item", "amountPaise"],
  APPLY_ADVANCE: ["reference", "advance", "item", "amountPaise"],
  VOID_ADVANCE: ["reference", "item", "amountPaise"],
  AR: ["code", "location", "reference", "amountPaise"],
  AP: ["code", "location", "reference", "amountPaise"],
  BANK: ["code", "location", "reference", "amountPaise", "revision"],
  CASH: ["code", "location", "reference", "amountPaise", "revision"],
  REVISE_DUE: ["reference", "item", "revision", "amountPaise"],
  VOID_PAYMENT: ["reference", "item", "amountPaise"],
  PAYMENT: ["reference", "item", "amountPaise"],
};
export type Kind = keyof typeof layouts;
export type Columns = Record<string, number>;
const aliases: Record<string, string[]> = {
  code: [
    "customerid",
    "suppliercode",
    "sku",
    "partycode",
    "accountalias",
    "skuId",
    "customercode",
  ],
  label: ["suppliername", "customername", "partyname", "name"],
  contact: ["contactname", "telephone", "phone"],
  segment: ["accounttype", "customertype"],
  limitPaise: ["creditlimit", "creditlimitpaise"],
  amountPaise: [
    "openingamount",
    "balance",
    "amount",
    "openingbalance",
    "value",
    "costpaise",
  ],
  quantity: ["qty", "units"],
  location: ["loc", "site", "locationid"],
  reference: ["ref", "documentno", "voucherid"],
  item: ["openingreference"],
  advance: ["advancereference", "depositreference"],
};
export function proposeColumns(kind: Kind, header: string[]) {
  const normalize = (key: string) => key.toLowerCase().replace(/[\s._-]+/g, "");
  return Object.fromEntries(
    layouts[kind].map((key) => {
      const names =
        kind === "APPLY_INVOICE" && key === "item"
          ? [
              "tradeReference",
              "purchaseReference",
              "purchaseOrder",
              "invoiceReference",
            ]
          : (aliases[key] ?? []);
      const candidates = [key, ...names].map(normalize);
      const found = header.flatMap((h, i) =>
        candidates.includes(normalize(h)) ? [i] : [],
      );
      return [key, found.length === 1 ? found[0] : -1];
    }),
  );
}
export function mapControl(
  data: Table,
  kind: Kind,
  columns: Columns,
  unit: "" | "rupees" | "paise",
) {
  const errors: string[] = [],
    header = layouts[kind];
  const invalid = (msg: string) => ({
    errors: [msg],
    csv: "",
    sample: [] as string[],
  });
  if (!data.rows.length || data.rows.length > 500)
    return invalid("Select 1 to 500 records for independent review");
  if (header.some((key) => /Paise$/.test(key)) && !unit)
    return invalid("Choose rupees or paise explicitly");
  const selected = header.map((h) => columns[h]);
  if (
    selected.some((i) => !Number.isInteger(i) || !data.header[i]) ||
    new Set(selected).size !== selected.length
  )
    return invalid("Select a distinct source field for every column");
  const rows = [["kind", ...header].join(",")],
    seen = new Set<string>();
  const kindColumn = data.header.findIndex((x) => x.trim().toLowerCase() === "kind");
  data.rows.forEach((row, i) => {
    const prefix = "Record " + (i + 1) + " · ";
    if (kindColumn >= 0 && row[kindColumn]?.trim().toUpperCase() !== kind) {
      errors.push(prefix + "Business record type does not match");
      return;
    }
    const values: Record<string, string | number> = { kind };
    for (const key of header) {
      const v = row[columns[key]]?.trim() ?? "";
      if (/^[=+@-]|[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(v.normalize("NFKC"))) {
        errors.push(prefix + "Review " + key);
        return;
      }
      if (key.endsWith("Paise")) {
        const normalized = /^0(?:\.0{1,2})?$/.test(v)
          ? "0"
          : price(v, unit || "paise", 1e12);
        if (!normalized) {
          errors.push(prefix + "Check money in " + key);
          return;
        }
        values[key] = Number(normalized);
      } else if (key === "revision" || key === "quantity")
        values[key] = /^\d+$/.test(v) ? Number(v) : v;
      else values[key] = v;
    }
    const result = controlRow.safeParse(values);
    if (!result.success) {
      errors.push(
        prefix +
          "Check " +
          result.error.issues.map((x) => x.path.join(".")).join(", "),
      );
      return;
    }
    const id = String(values.reference ?? values.code).toUpperCase();
    if (seen.has(id)) errors.push(prefix + "Repeated reference or party code");
    seen.add(id);
    rows.push(
      [
        kind,
        ...header.map(
          (k) => '"' + String(values[k]).replaceAll('"', '""') + '"',
        ),
      ].join(","),
    );
  });
  const csv = rows.join("\n");
  if (csv.length > 900000)
    return invalid("Split this batch into smaller files");
  return { errors, csv: errors.length ? "" : csv, sample: rows.slice(0, 4) };
}
