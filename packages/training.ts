import type { TrainingReplay } from "./contracts/training.ts";
import type { WorkflowEvent } from "./contracts/workflow.ts";
import { project, timeline } from "./workflow.ts";

type Receipt = Extract<WorkflowEvent, { kind: "RECEIVE" }>;
type Dispatch = Extract<WorkflowEvent, { kind: "DISPATCH" }>;
export type TrainingReceipt = {
  index: number;
  receipt: Receipt;
  dispatch: Dispatch;
  group: TrainingReplay["report"]["totals"][number];
};

function check(condition: unknown): asserts condition {
  if (!condition)
    throw Error(
      "The training records do not agree with the saved reconciliation.",
    );
}

// This single training run has one bin per plan and no replacement or onward
// legs. Do not use these assumptions for the operational workflow.
export function prepareReplay({ workflow, report }: TrainingReplay) {
  const { plans, bins } = workflow;
  const events = timeline(workflow);
  const { total, lanes, open } = project(plans, bins, events);
  const { physical } = report.controls;
  check(
    report.training &&
      report.localOnly &&
      events.length === 497 &&
      report.steps.length === 17 &&
      report.steps.at(-1)?.count === events.length &&
      total.target === 115 &&
      total.books === 230 &&
      total.assigned === total.books &&
      total.handedBack === 2 &&
      !total.review &&
      !total.atDock &&
      physical.cartons === total.cartons &&
      physical.attempts === total.school.attempts &&
      physical.acknowledged === total.school.received &&
      physical.verified === total.school.matched &&
      !open.size &&
      !total.school.rejections &&
      !total.school.inTransit,
  );
  const groups = new Map<string, TrainingReceipt["group"]>();
  const units = new Map<string, number>();
  for (const lane of lanes) {
    const p = lane.plan;
    const g = report.totals.find((t) => t.bin === lane.bins[0]?.label);
    check(
      g &&
        lane.bins.length === 1 &&
        g.school === p.school &&
        g.cls === p.classLabel &&
        g.lang === p.languages &&
        g.target === lane.target &&
        g.sorted === lane.sorted &&
        g.packed === lane.packed &&
        g.dispatched === lane.school.attempts &&
        g.received === lane.school.received &&
        g.matched === lane.school.matched &&
        [g.sorted, g.packed, g.dispatched, g.received, g.matched].every(
          (n) => n === g.target,
        ) &&
        g.books.length === 2 &&
        p.items.length === 2 &&
        g.physicalBooks === g.received * 2,
    );
    p.items.forEach((item, i) => {
      check(item.quantity === 1 && item.title === g.books[i]);
      units.set(item.skuId, (units.get(item.skuId) ?? 0) + g.received);
    });
    groups.set(p.id, g);
  }
  check(
    groups.size === report.totals.length && units.size === report.units.length,
  );
  for (const item of report.units) {
    check(units.get(item.sku) === item.units && item.held === 0);
    units.delete(item.sku);
  }

  const sent = new Map<string, Dispatch>();
  const receipts: TrainingReceipt[] = [];
  for (const [index, e] of events.entries()) {
    if (e.kind === "DISPATCH") sent.set(e.transfer, e);
    if (e.kind !== "RECEIVE") continue;
    const dispatch = sent.get(e.transfer);
    const group = groups.get(e.recipeId);
    check(
      dispatch?.verified &&
        group &&
        e.seal &&
        !e.replacement &&
        !dispatch.replacement &&
        e.recipeId === dispatch.recipeId &&
        e.reference === dispatch.reference &&
        e.bagId === dispatch.bagId &&
        e.site === dispatch.site &&
        e.destination === dispatch.destination &&
        e.destination === e.site + "-CAMPUS",
    );
    sent.delete(e.transfer);
    receipts.push({ index, dispatch, receipt: e, group });
  }
  check(!sent.size && receipts.length === total.target);
  for (const key of [
    "transfer",
    "bagId",
    "receipt",
    "reference",
    "seal",
  ] as const)
    check(
      new Set(receipts.map((r) => r.receipt[key])).size === receipts.length,
    );
  return { workflow, report, receipts };
}
export type Recording = ReturnType<typeof prepareReplay>;

const time = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour12: false,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export function receiptCells({
  receipt: e,
  dispatch,
  group: g,
}: TrainingReceipt) {
  return [
    g.school,
    g.cls,
    g.lang,
    g.bin,
    ...g.books,
    e.bagId,
    e.reference,
    time.format(new Date(dispatch.at)),
    e.destination,
    e.receipt,
    time.format(new Date(e.at)),
    e.actor,
    e.seal,
    "Yes",
  ];
}
export const receiptColumns = [
  "School",
  "Class",
  "Language",
  "Bin",
  "Book 1",
  "Book 2",
  "Bag ID",
  "Dispatch",
  "Sent IST",
  "Destination",
  "School receipt",
  "Received IST",
  "Received by",
  "Matched seal",
  "Booklist verified",
];
