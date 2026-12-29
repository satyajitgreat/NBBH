import React, { useState, useRef } from "react";
import { z } from "zod";
const value = z.int().min(0).max(99999999).nullable();
const total = z.object({ quantity: value, amountRupees: value });
const line = total.extend({
  serial: value,
  rateRupees: value,
  discountPercent: value,
  primary: value.optional(),
  secondary: value.optional(),
});
const source = z.object({
  sha256: z.string().regex(/^[0-9a-f]{64}$/i),
  sourceDigest: z
    .string()
    .regex(/^[0-9a-f]{64}$/i)
    .optional(),
  page: z.int().positive().optional(),
  method: z.enum(["PDF_TEXT", "WINDOWS_OCR"]).optional(),
  postingAllowed: z.literal(false),
  status: z.literal("REVIEW"),
  rows: z.array(line).length(8),
  total,
  issues: z.array(z.string().max(100)).max(100),
  lines: z.array(z.string().max(2000)).max(300),
  rawLines: z.array(z.string().max(2000)).max(300).optional(),
});
type Source = z.infer<typeof source>;
// Inspect keys and numeric tokens before trusting the parsed review fields.
// Browser JSON.parse can silently replace a repeated key or round a fraction.
function parseScan(bytes: ArrayBuffer): Source {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const parsed = JSON.parse(text);
  const objects: Set<string>[] = [];
  const integers = new Set(["page", "quantity", "serial", "rateRupees",
    "discountPercent", "amountRupees", "primary", "secondary"]);
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    const [token, member] = match;
    if (token === "{") objects.push(new Set());
    else if (token === "}") objects.pop();
    else if (member) {
      const key: string = JSON.parse(token.slice(0, -member.length));
      const fields = objects[objects.length - 1];
      if (fields.has(key)) throw Error("Duplicate field");
      fields.add(key);
      if (integers.has(key)) {
        const start = match.index! + token.length;
        const literal = /\s*(?:null|[0-9]{1,8})\s*[,}]/y;
        literal.lastIndex = start;
        if (!literal.test(text)) throw Error("Expected a whole number");
      }
    }
  }
  return source.parse(parsed);
}
const labels = {
  quantity: "Quantity",
  rateRupees: "Rate ₹",
  discountPercent: "Discount %",
  amountRupees: "Amount ₹",
};
function difference(row: Source["rows"][number]) {
  const {quantity, rateRupees, discountPercent, amountRupees} = row;
  if (!quantity || !rateRupees || discountPercent === null || discountPercent > 100 || amountRupees === null)
    return null;
  return BigInt(quantity) * BigInt(rateRupees) * BigInt(100 - discountPercent)
    - BigInt(amountRupees) * BigInt(100);
}
const keys = Object.keys(labels) as (keyof typeof labels)[];
export function InvoiceReview() {
  const [file, setFile] = useState<Source>(),
    [draft, setDraft] = useState<Source>(),
    [reason, setReason] = useState(""),
    [error, setError] = useState("");
  const sequence = useRef(0);
  function reset() {
    sequence.current++;
    setFile(undefined);
    setDraft(undefined);
    setReason("");
    setError("");
  }
  async function open(input: HTMLInputElement) {
    const selected = input.files?.[0];
    input.value = "";
    reset();
    if (!selected) return;
    const current = sequence.current;
    try {
      if (selected.size > 1500000) throw Error();
      const data = parseScan(await selected.arrayBuffer());
      if (current === sequence.current) {
        setFile(data);
        setDraft(structuredClone(data));
      }
    } catch {
      if (current === sequence.current)
        setError(
          "Choose a supported eight-line invoice review JSON under 1.5 MB. Check the layout and scan quality.",
        );
    }
  }
  function edit(i: number, key: keyof typeof labels, v: string) {
    if (!draft) return;
    const copy = structuredClone(draft);
    copy.rows[i][key] = /^\d{1,8}$/.test(v) ? Number(v) : null;
    setDraft(copy);
  }
  const rows = draft?.rows ?? [];
  const sums = rows.reduce(
    (s, r) => ({
      quantity: s.quantity + (r.quantity ?? 0),
      amount: s.amount + (r.amountRupees ?? 0),
    }),
    { quantity: 0, amount: 0 },
  );
  // The supported scanner layout truncates a fractional rupee on each line.
  const discrepancies = rows.map(difference);
  const valid =
    rows.length === 8 &&
    rows.every(
      (r, i) =>
        r.serial === i + 1 &&
        discrepancies[i] !== null &&
        discrepancies[i]! >= BigInt(0) &&
        discrepancies[i]! < BigInt(100),
    ) &&
    sums.quantity === file?.total.quantity &&
    sums.amount === file.total.amountRupees;
  function download() {
    if (!valid || !file || !draft || reason.trim().length < 8) return;
    const edits = rows.flatMap((r, i) =>
      keys
        .filter((k) => r[k] !== file.rows[i][k])
        .map((k) => ({
          line: i + 1,
          field: k,
          before: file.rows[i][k],
          after: r[k],
        })),
    );
    const result = {
      status: "REVIEW_NOTES",
      postingAllowed: false,
      source: file,
      edits,
      reason: reason.trim(),
      notedAt: new Date().toISOString(),
    };
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(result, null, 2)], { type: "application/json" }),
    );
    link.download = "invoice-review-" + file.sha256.slice(0, 12) + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <details className="box">
      <summary>Review invoice OCR</summary>
      <p>
        Open a local review JSON from the invoice scanner. Compare the original
        page, identifier and rounding. Changes stay in this tab and never post
        to the ledger.
      </p>
      <label>
        Invoice review JSON
        <input
          type="file"
          accept=".json"
          onChange={(e) => void open(e.currentTarget)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {file && draft && (
        <>
          <p>
            {file.method === "PDF_TEXT" ? "PDF text" : "OCR"} · Page{" "}
            {file.page ?? 1} · Fingerprint {file.sha256.slice(0, 16)}
          </p>
          <details>
            <summary>Read original transcript</summary>
            <pre style={{ whiteSpace: "pre-wrap" }}>
              {(file.rawLines ?? file.lines).join("\n")}
            </pre>
          </details>
          <details>
            <summary>Read proposed transcript</summary>
            <pre style={{ whiteSpace: "pre-wrap" }}>
              {file.lines.join("\n")}
            </pre>
          </details>
          <p>{file.issues.join(" · ")}</p>
          {rows.map((r, i) => (
            <fieldset key={i}>
              <legend>Line {i + 1}</legend>
              <div className="row">
                {keys.map((k) => (
                  <label key={k}>
                    {labels[k]}
                    <input
                      aria-label={labels[k] + " line " + (i + 1)}
                      inputMode="numeric"
                      maxLength={8}
                      value={r[k] ?? ""}
                      onChange={(e) => edit(i, k, e.target.value)}
                    />
                  </label>
                ))}
              </div>
              {r.primary !== r.secondary && (
                <p>
                  Amount readings · {r.primary ?? "Missing"} and{" "}
                  {r.secondary ?? "Missing"}
                </p>
              )}
              {discrepancies[i] !== null ? (
                <p>
                  Calculated minus entered · {String(discrepancies[i])} paise
                  {(discrepancies[i]! < BigInt(0) || discrepancies[i]! >= BigInt(100)) &&
                    " · Check quantity, rate, discount and amount"}
                </p>
              ) : null}
            </fieldset>
          ))}
          <p>
            Quantity {sums.quantity} / {file.total.quantity ?? "missing"} ·
            Rupees {sums.amount} / {file.total.amountRupees ?? "missing"}
          </p>
          <p role="status">
            {valid
              ? "Line sums match printed totals"
              : "Check serials, fields and printed totals before export"}
          </p>
          <label>
            Invoice verification notes
            <textarea
              value={reason}
              maxLength={1000}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <button
            disabled={!valid || reason.trim().length < 8}
            onClick={download}
          >
            Download review notes
          </button>
          <button onClick={reset}>Clear invoice review</button>
        </>
      )}
    </details>
  );
}
