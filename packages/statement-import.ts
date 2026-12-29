import { calendarDate } from "./contracts/calendar.ts";
import { price, table, type Table } from "./intake.ts";
export const statementHeader =
  "date,rail,direction,reference,amountINR,reversalOf";
const aliases = {
  date: ["date", "transactiondate", "valuedate", "booked", "txndate"],
  rail: ["rail", "mode", "channel"],
  reference: ["reference", "utr", "rrn", "transactionid", "txnref"],
  direction: ["direction", "type", "drcr"],
  amount: ["amount", "amountinr", "amountpaise"],
  debit: ["debit", "withdrawal", "debitamount", "debitinr"],
  credit: ["credit", "deposit", "creditamount", "creditinr"],
  reversalOf: ["reversalof", "originalreference"],
};
export type Column = keyof typeof aliases;
export type BankOptions = {
  columns: Record<Column, number>;
  split: boolean;
  rail: "BANK" | "UPI" | "column";
  date: "ISO" | "DMY";
  unit: "rupees" | "paise" | "";
};
export function bankColumns(header: string[]): BankOptions {
  const columns = Object.fromEntries(
    Object.entries(aliases).map(([key, labels]) => {
      const matches = header.flatMap((h, i) =>
        labels.includes(h.toLowerCase().replace(/[ ._-]/g, "")) ? [i] : [],
      );
      return [key, matches.length === 1 ? matches[0] : key === "reversalOf" && matches.length ? -2 : -1];
    }),
  ) as BankOptions["columns"];
  return {
    columns,
    split: columns.debit >= 0 && columns.credit >= 0,
    rail: "column",
    date: "ISO",
    unit: "",
  };
}
export function bankFields(opts: BankOptions): Column[] {
  const fields: Column[] = ["date", "reference"];
  if (opts.rail === "column") fields.push("rail");
  if (opts.split) fields.push("debit", "credit");
  else fields.push("direction", "amount");
  fields.push("reversalOf");
  return fields;
}
const valid = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/;
export function readStatement(data: Table, opts: BankOptions, now = new Date()) {
  const calendar = new Intl.DateTimeFormat("en-IN", {
    year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Kolkata",
  });
  const parts = Object.fromEntries(calendar.formatToParts(now).map((p) => [p.type, p.value]));
  const today = [parts.year, parts.month, parts.day].join("-");
  const { columns, unit } = opts;
  if (data.rows.length < 1 || data.rows.length > 500)
    throw Error("Use 1 to 500 statement rows");
  if (!unit) throw Error("Choose a statement currency unit");
  const ids = bankFields(opts)
    .filter((k) => k !== "reversalOf" || columns[k] !== -1)
    .map((k) => columns[k]);
  if (
    ids.some((i) => !Number.isInteger(i) || !data.header[i]) ||
    new Set(ids).size !== ids.length
  )
    throw Error("Map each required statement field to a distinct column");
  const refs = new Set<string>();
  return data.rows.map((r, i) => {
    const get = (key: Column) => (r[columns[key]] ?? "").trim();
    const bad = (field: string): never => {
      throw Error("Statement record " + (i + 1) + " · Check " + field);
    };
    const raw = get("date"),
      dmy = /^(\d\d)([/-])(\d\d)\2(\d{4})$/.exec(raw);
    const date =
      opts.date === "ISO"
        ? raw
        : dmy
          ? dmy[4] + "-" + dmy[3] + "-" + dmy[1]
          : "";
    if (!calendarDate.safeParse(date).success) bad("date");
    if (date > today) bad("booking date. Future dates are not accepted (IST).");
    const rail = opts.rail === "column" ? get("rail").toUpperCase() : opts.rail;
    if (!["BANK", "UPI"].includes(rail)) bad("rail");
    // Validate before case folding so a non-ASCII identifier cannot become a different valid reference.
    const original = get("reference"), reversal = get("reversalOf");
    if (!valid.test(original) || (reversal && !valid.test(reversal))) bad("transaction reference");
    const reference = original.toUpperCase(),
      reversalOf = reversal.toUpperCase();
    if (refs.has(reference))
      bad("duplicate or invalid transaction reference");
    refs.add(reference);
    const value = (k: Column) => {
      const s = get(k);
      if (!s || /^0(?:\.0{1,2})?$/.test(s)) return 0;
      const p = price(s, unit, 1e12);
      if (!p) bad(k);
      return Number(p);
    };
    let amountPaise, direction;
    if (opts.split) {
      const debit = value("debit"),
        credit = value("credit");
      if (!!debit === !!credit) bad("exactly one positive debit or credit");
      amountPaise = debit || credit;
      direction = debit ? "OUT" : "IN";
    } else {
      amountPaise = value("amount");
      direction = get("direction").toUpperCase();
      if (["CR", "CREDIT"].includes(direction)) direction = "IN";
      if (["DR", "DEBIT"].includes(direction)) direction = "OUT";
      if (!amountPaise || !["IN", "OUT"].includes(direction))
        bad("direction and amount");
    }
    if (
      reversalOf &&
      (direction !== "OUT" ||
        reversalOf === reference)
    )
      bad("original reference");
    return {
      date,
      rail,
      direction,
      reference,
      amountPaise,
      ...(reversalOf ? { reversalOf } : {}),
    };
  });
}
export function statementText(rows: ReturnType<typeof readStatement>) {
  return [
    statementHeader,
    ...rows.map((x) =>
      [
        x.date,
        x.rail,
        x.direction,
        x.reference,
        (x.amountPaise / 100).toFixed(2),
        x.reversalOf ?? "",
      ].join(","),
    ),
  ].join("\n");
}
export function standardStatement(text: string) {
  const data = table(text, ",");
  if (data.header.length !== 6 || data.header.join(",") !== statementHeader)
    throw Error("Use the displayed statement header or map a source file");
  return readStatement(data, { ...bankColumns(data.header), unit: "rupees" });
}
