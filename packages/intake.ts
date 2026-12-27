import {catalogueSkuKey,catalogueText} from "./sku.ts";
import { parse } from "csv-parse/browser/esm/sync";
export const fields = ["skuId", "title", "pricePaise", "publisher"] as const;
export type Mapping = Record<(typeof fields)[number], number>;
export type Table = { header: string[]; rows: string[][]; delimiter: string };
export function decode(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > 4000000)
    throw Error("Choose a file of up to 4 MB");
  const encoding =
    bytes[0] === 255 && bytes[1] === 254
      ? "utf-16le"
      : bytes[0] === 254 && bytes[1] === 255
        ? "utf-16be"
        : "utf-8";
  const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  if (text.includes("\0"))
    throw Error("Use UTF-8 or a UTF-16 export with a byte order mark");
  return text;
}
const normalize = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[\s_.-]/g, "");
const aliases = {
  skuId: ["sku", "skuid", "itemcode", "bookcode", "productcode", "पुस्तक कोड", "वस्तु कोड", "বই কোড", "বইয়ের কোড", "পণ্য কোড"].map(normalize),
  title: ["title", "booktitle", "bookname", "name", "शीर्षक", "पुस्तक का नाम", "শিরোনাম", "বইয়ের নাম"].map(normalize),
  pricePaise: [
    "pricepaise",
    "mrppaise",
    "mrp",
    "price",
    "rate",
    "pricers",
    "priceinr", "मूल्य", "कीमत", "दर", "एमआरपी", "মূল্য", "দাম", "দর", "এমআরপি",
  ].map(normalize),
  publisher: ["publisher", "publisherid", "publishercode", "प्रकाशक", "प्रकाशक कोड", "প্রকাশক", "প্রকাশক কোড"].map(normalize),
};
export function suggest(header: string[]): Mapping {
  return Object.fromEntries(
    fields.map((k) => {
      const matches = header.flatMap((h, i) =>
        aliases[k].includes(normalize(h)) ? [i] : [],
      );
      return [k, matches.length === 1 ? matches[0] : -1];
    }),
  ) as Mapping;
}
export function table(text: string, selected = ""): Table {
  // Some spreadsheet exports declare the delimiter before their header row.
  const declared=/^\uFEFF?sep=([,;|\t])(?:\r\n|\n|\r)/i.exec(text);
  if(declared){
    if(selected && selected!==declared[1])throw Error("Delimiter conflicts with the file's sep declaration");
    selected=declared[1];
    text=text.slice(declared[0].length);
  }
  const matches: Table[] = [];
  for (const delimiter of selected ? [selected] : [",", "\t", ";", "|"]) {
    try {
      const data: string[][] = parse(text, {
        bom: true,
        skip_empty_lines: true,
        trim: true,
        delimiter,
        max_record_size: 4000,
        to: 5002,
      });
      if (
        data.length > 1 &&
        data.length <= 5001 &&
        data[0].length >= 4 &&
        data[0].length <= 100
      ) {
        const header = data.shift()!;
        if (
          header.every((h) => h.trim() && h.length <= 120) &&
          new Set(header.map(normalize)).size === header.length
        )
          matches.push({ header, rows: data, delimiter });
      }
    } catch {}
  }
  if (matches.length !== 1)
    throw Error(
      "Choose one delimiter. Check headings, row widths and the 5,000-row limit.",
    );
  return matches[0];
}
export function price(
  s: string,
  unit: "paise" | "rupees",
  maximum = 999999999,
) {
  if (unit === "paise")
    return /^[1-9]\d{0,12}$/.test(s) && Number(s) <= maximum ? s : "";
  const m =
    /^(?:₹\s*)?([0-9]+|[1-9][0-9]?(?:,[0-9]{2})*,[0-9]{3}|[1-9][0-9]{0,2}(?:,[0-9]{3})+)(?:\.([0-9]{1,2}))?$/.exec(
      s,
    );
  if (!m) return "";
  const n =
    Number(m[1].replaceAll(",", "")) * 100 +
    Number((m[2] ?? "").padEnd(2, "0"));
  return n > 0 && n <= maximum ? String(n) : "";
}
// Convert a single numeral system in the catalogue price column only.
// Never coerce product codes or alter the raw statement or opening-balance import.
function catalogueAmount(s:string){
  const zero=/[०-९]/u.test(s)?0x966:/[০-৯]/u.test(s)?0x9e6:0;
  if(!zero)return s;
  if(/[0-9]/.test(s)||(/[०-९]/u.test(s)&&/[০-৯]/u.test(s)))return "";
  return s.replace(/[०-९০-৯]/gu,d=>String(d.charCodeAt(0)-zero));
}
export function mapRows(data: Table, map: Mapping, unit: "paise" | "rupees") {
  const seen = new Map<string, number>(),
    errors: string[] = [],
    output = [fields.join(",")];
  if (
    fields.some((k) => !Number.isInteger(map[k]) || !data.header[map[k]]) ||
    new Set(fields.map((k) => map[k])).size !== 4
  )
    return { errors: ["Choose four distinct source columns"], csv: "" };
  data.rows.forEach((row, i) => {
    const [sku, title, amount, publisher] = fields.map((k) =>
      row[map[k]].trim(),
    );
    const value = price(catalogueAmount(amount), unit),
      issues: string[] = [];
    if (!/^[\w-]{1,60}$/.test(sku)) issues.push("SKU");
    if (!catalogueText(title,200))
      issues.push("title");
    if (!value) issues.push("price or currency unit");
    if (!/^[\w-]{1,100}$/.test(publisher)) issues.push("publisher code");
    const key = catalogueSkuKey(sku);
    if (seen.has(key))
      issues.push("duplicate SKU from record " + seen.get(key));
    else seen.set(key, i + 2);
    if (issues.length)
      errors.push("Record " + (i + 2) + " · " + issues.join(", "));
    output.push(
      [sku, '"' + title.replaceAll('"', '""') + '"', value, publisher].join(
        ",",
      ),
    );
  });
  const csv = output.join("\n");
  if (new TextEncoder().encode(JSON.stringify({ csv })).length > 1200000)
    errors.push("Split the mapped file into smaller batches");
  return { errors, csv: errors.length ? "" : csv };
}

export function mappingTemplate(
  data: Table,
  map: Mapping,
  unit: "rupees" | "paise",
) {
  const columns = fields.map((k) => data.header[map[k]]);
  if (columns.some((h) => !h) || new Set(columns).size !== fields.length)
    throw Error("Choose four distinct source columns");
  return JSON.stringify({ format: "NBBH.catalogue.1", unit, columns }, null, 2);
}
export function readMappingTemplate(text: string, data: Table) {
  const value = JSON.parse(text);
  if (
    !value ||
    value.format !== "NBBH.catalogue.1" ||
    Object.keys(value).length !== 3 ||
    !["rupees", "paise"].includes(value.unit) ||
    !Array.isArray(value.columns) ||
    value.columns.length !== fields.length ||
    !value.columns.every(
      (h: unknown) => typeof h === "string" && data.header.includes(h),
    ) ||
    new Set(value.columns).size !== fields.length
  )
    throw Error("Check template version, column names and price unit");
  const mapping = Object.fromEntries(
    fields.map((k, i) => [k, data.header.indexOf(value.columns[i])]),
  ) as Mapping;
  return { mapping, unit: value.unit as "rupees" | "paise" };
}
