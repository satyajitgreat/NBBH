import { calendarDate } from "../../packages/contracts/calendar.js";
import Excel from "exceljs";
import { z } from "zod";
import { check } from "./core.js";
import {
  queues,
  bucket,
  lastEvidence,
  inRange,
} from "../../packages/payment-queue.js";
export function paymentScope(q: unknown) {
  const range = z
    .strictObject({
      queue: z.enum(queues).default("All"),
      start: calendarDate.optional(),
      end: calendarDate.optional(),
    })
    .parse(q);
  check(
    !range.start || !range.end || range.start <= range.end,
    "INVALID_DATE_RANGE",
    422,
  );
  return range;
}
export function paymentRegister({ items, range, stamp }: any) {
  const book = new Excel.Workbook();
  function tab(name: string, cols: string[]) {
    const s = book.addWorksheet(name);
    s.addRow(cols);
    s.views = [{ state: "frozen", xSplit: 1, ySplit: 1 }];
    s.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    s.getRow(1).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF075840" },
    };
    s.columns.forEach((c, i) => (c.width = i < 2 ? 38 : 23));
    return s;
  }
  const scope = tab("Scope", ["Selection", "Value"]);
  scope.addRows([
    ["Report UTC", stamp.toISOString()],
    ["Work queue", range.queue],
    ["Last event received from IST", range.start ?? "First event"],
    ["Through IST", range.end ?? "Latest event"],
    [
      "Coverage",
      "Simulation evidence only. These entries are not cash or journal postings.",
    ],
    [
      "Batch amounts",
      "Findings show one row per case for the whole batch. Membership shows the selected payments only.",
    ],
    [
      "Money",
      "Amounts are recorded as integer paise text to retain exact values.",
    ],
    [
      "Evidence",
      "New events can reopen prior decisions. Check the live desk before acting.",
    ],
  ]);
  const payments = tab("Payments", [
    "Payment",
    "Order",
    "Queue",
    "Last event IST",
    "Status",
    "Order state",
    "Paise",
    "Settlement",
    "Batch size",
    "Conflicts",
    "Current finding",
  ]);
  const events = tab("Events", [
    "Payment",
    "Event",
    "Order",
    "Type",
    "Paise",
    "Occurred UTC",
    "Received UTC",
  ]);
  const findings = tab("Findings", [
    "Case",
    "Evidence",
    "Action",
    "Status at review",
    "Gross paise",
    "Fee paise",
    "Net paise",
    "Maker",
    "Submitted UTC",
    "Reason",
    "Reviewer",
    "Decision",
    "Review reason",
    "Independent proof",
  ]);
  const members = tab("Membership", ["Payment", "Case", "Evidence version"]);
  const seen = new Set();
  for (const x of items) {
    const queue = bucket(x);
    if (
      (range.queue !== "All" && queue !== range.queue) ||
      !inRange(x, range.start, range.end)
    )
      continue;
    payments.addRow([
      x.payment_id,
      x.order_id,
      queue,
      lastEvidence(x),
      x.status,
      x.order_state,
      x.amount,
      x.settlement,
      x.batch_size,
      x.conflicts,
      x.id,
    ]);
    for (const t of x.timeline)
      events.addRow([
        x.payment_id,
        t.event,
        t.order,
        t.kind,
        t.amount,
        new Date(t.occurred * 1000).toISOString(),
        new Date(t.received * 1000).toISOString(),
      ]);
    for (const h of x.history) {
      members.addRow([
        x.payment_id,
        h.id,
        h.current ? "CURRENT" : "SUPERSEDED",
      ]);
      if (seen.has(h.id)) continue;
      seen.add(h.id);
      findings.addRow([
        h.id,
        h.reference,
        h.action,
        h.status,
        h.gross,
        h.fee,
        h.net,
        h.maker,
        new Date(h.created).toISOString(),
        h.reason,
        h.reviewer,
        h.approved === null ? "PENDING" : h.approved ? "APPROVED" : "DECLINED",
        h.decision,
        h.independentProof,
      ]);
    }
  }
  return book;
}
