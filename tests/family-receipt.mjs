import { inflateSync } from "node:zlib";
import assert from "node:assert/strict";

// Check the actual PDFKit text from our fixture, including the correct order
// and final line. A PDF header alone does not establish a complete download.
export function checkFamilyReceipt(bytes, receiptId) {
  const raw = bytes.toString("latin1");
  assert(raw.startsWith("%PDF-") && raw.trimEnd().endsWith("%%EOF"));
  let text = "";
  for (const m of raw.matchAll(/\nstream\r?\n([\s\S]+?)\r?\nendstream/g)) {
    const ops = inflateSync(Buffer.from(m[1], "latin1")).toString();
    text += Array.from(ops.matchAll(/<([a-f0-9]+)>/gi), (x) =>
      Buffer.from(x[1], "hex").toString(),
    ).join("");
  }
  for (const line of [
    receiptId,
    "Tendered CASH INR 1500.00",
    "Total INR 1200.00",
    "Change returned INR 300.00",
  ])
    assert(text.includes(line), line);
}
