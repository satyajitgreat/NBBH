import PDFDocument from "pdfkit";
import { buffer } from "node:stream/consumers";
import type { Response } from "express";
import { savedOffer } from "../../packages/contracts/schoolCopy.js";

const ink = "#173B36",
  dark = "#103D35",
  teal = "#086751",
  gold = "#E7B860",
  muted = "#536B64",
  white = "#FFFFFF";
const cash = (paise: number) =>
  "₹" +
  Math.floor(paise / 100).toLocaleString("en-IN") +
  (paise % 100 ? "." + String(paise % 100).padStart(2, "0") : "");
const percent = (bps: number) =>
  (bps / 100).toFixed(2).replace(/\.?0+$/, "") + "%";
const clean = (s: string) =>
  s
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ")
    .trim();
const brand = "Navin Bharati Book House";

// The strict public snapshot is the sole input. Do not pass a simulation, staff
// details, request data or the HTML of the staff screen into the document.
export async function renderSchoolCopy(value: unknown) {
  const { reference, issued, offer: a } = savedOffer.parse(value);
  const stamp = new Date(issued);
  const date = stamp.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
  const doc = new PDFDocument({
    size: "A4",
    margin: 0,
    bufferPages: true,
    info: {
      Title: "School quotation | " + reference,
      Author: brand,
      Creator: brand,
      CreationDate: stamp,
    },
  });
  const output = buffer(doc);
  const right = doc.page.width - 42;
  const rule = (y: number) => doc.rect(42, y, right - 42, 0.7).fill("#D5E2DD");
  doc.registerFont("bn", "packages/print/fonts/NotoSansBengali-Regular.ttf");
  doc.registerFont("hi", "packages/print/fonts/NotoSansDevanagari-Regular.ttf");
  function runs(s: string, face: string) {
    return (
      s.match(
        /[\u0980-\u09ff\u200c\u200d]+|[\u0900-\u097f\u200c\u200d₹]+|[^\u0900-\u09ff\u200c\u200d₹]+/gu,
      ) ?? []
    ).map((t) => ({
      t,
      font: /[\u0980-\u09ff]/.test(t)
        ? "bn"
        : /[\u0900-\u097f₹]/.test(t)
          ? "hi"
          : face,
    }));
  }
  function width(s: string, size: number, face: string) {
    return runs(s, face).reduce(
      (n, r) => n + doc.font(r.font).fontSize(size).widthOfString(r.t),
      0,
    );
  }
  const bold = "Helvetica-Bold",
    plain = "Helvetica";
  function text(
    x: number,
    y: number,
    s: string,
    size = 10,
    face = plain,
    color = ink,
    end = false,
    limit = Infinity,
  ) {
    const len = width(s, size, face);
    if (len > limit) size *= limit / len;
    if (end) x -= Math.min(limit, len);
    doc.fillColor(color).fontSize(size);
    const shaped = /[\u0900-\u09ff]/.test(s);
    if (shaped) doc.markContent("Span", { actual: s });
    for (const { t, font } of runs(s, face)) {
      doc
        .font(font)
        .text(t, x, y, { lineBreak: false, baseline: "alphabetic" });
      x += doc.widthOfString(t);
    }
    if (shaped) doc.endMarkedContent();
  }
  function wrap(s: string, limit: number, size: number, face: string) {
    const lines: string[] = [];
    let line = "";
    const segments = new Intl.Segmenter("en", { granularity: "grapheme" });
    for (const word of clean(s).split(/\s+/)) {
      if (line && width(line + " " + word, size, face) > limit) {
        lines.push(line);
        line = "";
      }
      if (width(word, size, face) > limit) {
        for (const { segment } of segments.segment(word)) {
          if (line && width(line + segment, size, face) > limit) {
            lines.push(line);
            line = "";
          }
          line += segment;
        }
      } else line += (line ? " " : "") + word;
    }
    if (line) lines.push(line);
    return lines;
  }
  function header(summary = false) {
    doc.rect(0, 0, doc.page.width, 6).fill(dark).rect(42, 0, 58, 6).fill(gold);
    for (const k of [-1, 1]) {
      doc
        .moveTo(64, 62)
        .bezierCurveTo(64 + 4 * k, 58, 64 + 10 * k, 57, 64 + 17 * k, 57)
        .lineTo(64 + 17 * k, 38)
        .bezierCurveTo(64 + 11 * k, 38, 64 + 6 * k, 39, 64, 43)
        .closePath()
        .fill(k < 0 ? teal : dark);
      doc
        .moveTo(64, 66)
        .bezierCurveTo(64 + 7 * k, 61, 64 + 13 * k, 61, 64 + 21 * k, 61)
        .lineWidth(1.35)
        .stroke("#BE832A");
    }
    doc.moveTo(64, 43).lineTo(64, 62).lineWidth(1).stroke(white);
    doc
      .moveTo(71, 36)
      .lineTo(75, 36)
      .lineTo(75, 48)
      .lineTo(73, 46)
      .lineTo(71, 48)
      .closePath()
      .fill(gold);
    text(98, 51, brand, 17, "Times-Bold", dark);
    text(98, 67, "S C H O O L   S U P P L I E S", 7.6, bold, teal);
    text(right, 48, reference, 10.5, bold, dark, true);
    text(right, 65, date, 10, plain, muted, true);
    rule(89);
    text(42, 132, "School quotation", 31, "Times-Roman", dark);
    text(42, 163, "PREPARED FOR", 8.5, bold, teal);
    const names = wrap(a.school, 345, 14, bold);
    names.forEach((name, i) => text(42, 185 + i * 18, name, 14, bold));
    text(
      right,
      163,
      a.year ? "ACADEMIC YEAR" : "TOTAL QUANTITY",
      8.5,
      bold,
      teal,
      true,
    );
    text(
      right,
      185,
      a.year ? clean(a.year) : a.sets + " sets",
      13,
      bold,
      ink,
      true,
      140,
    );
    const y = 212 + Math.max(0, names.length - 1) * 18;
    if (summary) return y;
    doc.rect(42, y, right - 42, 31).fill(dark);
    text(55, y + 20, "Class and booklist", 9.5, bold, white);
    text(318, y + 20, "Sets", 9.5, bold, white, true);
    text(421, y + 20, "Price per set", 9.5, bold, white, true);
    text(right - 13, y + 20, "Line total", 9.5, bold, white, true);
    return y + 31;
  }
  let y = header();
  for (const [i, item] of a.lines.entries()) {
    const lines = wrap(item.label, 202, 10.4, bold);
    const height = Math.max(42, lines.length * 14 + 19);
    if (y + height > 738) {
      doc.addPage();
      y = header();
    }
    if (i % 2) doc.rect(42, y, right - 42, height).fill("#F5F8F6");
    lines.forEach((l, n) => text(55, y + 25 + n * 14, l, 10.4, bold));
    text(318, y + 25, String(item.sets), 10.6, plain, ink, true);
    text(421, y + 25, cash(item.pricePaise), 10.6, plain, ink, true, 94);
    text(
      right - 13,
      y + 25,
      cash(item.pricePaise * item.sets),
      10.6,
      bold,
      ink,
      true,
      111,
    );
    y += height;
    rule(y);
  }
  // Reserve space above the footer for a discount row and a wrapped commission cap.
  if (y > 385 - (a.discountPaise ? 29 : 0)) {
    doc.addPage();
    y = header(true);
  }
  if (a.discountPaise) {
    text(55, y + 21, "Selling discount");
    text(
      right - 13,
      y + 21,
      "- " + cash(a.discountPaise),
      10,
      plain,
      ink,
      true,
    );
    y += 29;
  }
  doc
    .rect(42, y, right - 42, 47)
    .fill("#EFF6F1")
    .rect(42, y, 3, 47)
    .fill(teal);
  text(55, y + 29, "Total quoted value", 11.5, bold, dark);
  text(318, y + 29, String(a.sets), 11.5, bold, dark, true);
  text(right - 13, y + 30, cash(a.salesPaise), 15, bold, dark, true, 183);
  y += 81;
  text(42, y, "Proposed school commission", 18, "Times-Roman", dark);
  y += 17;
  doc
    .rect(42, y, right - 42, 85)
    .fill(dark)
    .rect(42, y, 3, 85)
    .fill(gold);
  const term = (
    x: number,
    label: string,
    val: string,
    col: string,
    max: number,
  ) => {
    text(x, y + 27, label, 9.8, plain, "#DAEDE5");
    text(x, y + 58, val, 19, bold, col, false, max);
  };
  term(
    59,
    a.basis === "books" ? "Eligible book sales" : "Eligible sales",
    cash(a.eligiblePaise),
    white,
    157,
  );
  term(253, "Rate", percent(a.commissionBps), white, 82);
  term(365, "School commission", cash(a.commissionPaise), "#F5D38A", 165);
  for (const x of [230, 344]) doc.rect(x, y + 18, 0.6, 48).fill("#477268");
  y += 108;
  const note = (s: string) => {
    for (const l of wrap(s, 505, 10.2, plain)) {
      text(42, y, l, 10.2, plain, muted);
      y += 15;
    }
  };
  note(
    (a.basis === "books"
      ? "Commission applies to book sales only. Notebooks and other supplies are excluded."
      : "Commission applies to all items in the quoted sets.") +
      (a.capPaise === null ? "" : " The maximum is " + cash(a.capPaise) + "."),
  );
  y += 3;
  note(
    "The commission is shown separately and does not reduce the quoted price of the sets.",
  );
  y += 20;
  rule(y);
  text(42, y + 28, "For school review", 13, bold);
  y += 49;
  note(
    "Please confirm the class quantities and booklists with Navin Bharati Book House. Final quantities and the supply schedule are subject to mutual confirmation.",
  );
  text(
    42,
    Math.max(y + 12, 740),
    "Quotation for discussion only. No payment is due.",
    9.3,
    plain,
    muted,
  );
  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    rule(783);
    text(42, 806, brand, 9, bold, dark);
    text(
      right,
      806,
      reference + "    /    " + (i + 1) + " of " + count,
      9,
      plain,
      muted,
      true,
    );
  }
  doc.end();
  return output;
}

export async function sendSchoolCopy(
  value: unknown,
  res: Response,
  download: boolean,
) {
  const copy = savedOffer.parse(value);
  const bytes = await renderSchoolCopy(copy);
  res
    .set(
      "Content-Disposition",
      (download ? "attachment" : "inline") +
        '; filename="' +
        copy.reference +
        '.pdf"',
    )
    .set("Cache-Control", "private, no-store")
    .type("application/pdf")
    .send(bytes);
}
