import { parse } from "csv-parse/browser/esm/sync";
import { z } from "zod";

function check(ok: unknown, code: string, status: number) {
  if (!ok) throw Object.assign(Error(code), { code, status });
}

export const supplierHeader =
  "date_ist,reference,counterparty,direction,amount_paise,currency,invoice";
const code = z.string().regex(/^[\w.-]{1,100}$/);
const row = z.tuple([
  z.iso.date().refine((date) => !date.startsWith("0000-")),
  code,
  code,
  z.literal("DEBIT"),
  z.string().regex(/^(?:[1-9]\d{0,11}|1000000000000)$/),
  z.literal("INR"),
  z
    .string()
    .max(500)
    .regex(/^(?:[\w.-]+(?:, [\w.-]+)*)?$/),
]);

export function readStatement(csv: string) {
  let parsed: string[][] = [];
  try {
    parsed = parse(csv, {
      bom: true,
      trim: true,
      skip_empty_lines: true,
      max_record_size: 1200,
    });
  } catch {
    check(false, "INVALID_STATEMENT_CSV", 422);
  }
  check(
    parsed.length >= 2 &&
      parsed.length <= 201 &&
      parsed[0].length === 7 &&
      parsed[0].join(",") === supplierHeader,
    "STATEMENT_TEMPLATE_REQUIRED",
    422,
  );
  const seen = new Set<string>();
  return parsed.slice(1).map((r, i) => {
    const result = row.safeParse(r);
    check(result.success, "INVALID_DEBIT_ROW_" + (i + 2), 422);
    const [date, raw, publisher, , amount, , invoice] = r;
    const reference = raw.toUpperCase();
    check(!seen.has(reference), "DUPLICATE_BANK_REFERENCE", 409);
    seen.add(reference);
    return {
      date,
      reference,
      publisher,
      amount: Number(amount),
      invoice: invoice || null,
    };
  });
}

export function previewSupplierDebits(csv: string, now = new Date()) {
  try {
    const lines = readStatement(csv);
    const dates = lines.map((line) => line.date).sort();
    const parts = new Intl.DateTimeFormat("en-IN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "Asia/Kolkata",
    }).formatToParts(now);
    const part = (type: string) => parts.find((p) => p.type === type)!.value;
    const today = [part("year"), part("month"), part("day")].join("-");
    const start = dates[0],
      end = dates[dates.length - 1];
    if (end > today)
      return { error: "Future debit date. Check the booking date in India." };
    return {
      count: lines.length,
      total: lines.reduce((sum, line) => sum + line.amount, 0),
      period: start === end ? start : start + " to " + end,
    };
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === "STATEMENT_TEMPLATE_REQUIRED")
      return { error: "Use the seven-column template with 1 to 200 debits." };
    if (code === "DUPLICATE_BANK_REFERENCE")
      return {
        error: "Duplicate transaction reference. Check repeated debits.",
      };
    if (code?.startsWith("INVALID_DEBIT_ROW_"))
      return {
        error:
          "Check debit row " +
          code.slice("INVALID_DEBIT_ROW_".length) +
          ". Use a valid date, DEBIT, whole positive paise and INR.",
      };
    return {
      error: "Check the CSV format, quotation marks and number of columns.",
    };
  }
}
