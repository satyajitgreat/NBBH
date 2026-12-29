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
  const { controls, bank } = report;
  check(
    controls.ok &&
      controls.bank_reconciled &&
      controls.returned_before_receipt === String(total.handedBack) &&
      physical.originals === total.school.attempts &&
      [
        physical.replacementsReceived,
        physical.awaitingReturn,
        physical.awaitingReplacement,
        physical.inspecting,
        physical.publisherCases,
        physical.unchecked,
        physical.openCartons,
        physical.openCopies,
        physical.toPlace,
      ].every((n) => n === 0) &&
      typeof bank.reviewer === "string" &&
      !!bank.reviewer.trim() &&
      typeof bank.importer === "string" &&
      !!bank.importer.trim() &&
      bank.importer !== bank.reviewer &&
      typeof bank.proposer === "string" &&
      !!bank.proposer.trim() &&
      typeof bank.approver === "string" &&
      !!bank.approver.trim() &&
      bank.proposer !== bank.approver &&
      Date.parse(bank.reviewed) <= Date.parse(report.verifiedOn) &&
      physical.consistentCounts &&
      physical.handoverComplete &&
      physical.returnsClear &&
      physical.dockClear &&
      !physical.rejections &&
      !physical.inTransit &&
      !physical.quarantined &&
      !physical.missing &&
      controls.purchase_payable === "0" &&
      controls.supplier_bank_difference_paise === "0" &&
      controls.inventory_ledger === controls.inventory_value &&
      controls.supplier_statement_paise === controls.inventory_value &&
      controls.supplier_bank_paise === controls.inventory_value &&
      controls.bank_matches === 1 &&
      controls.unresolved_bank_debits === 0 &&
      controls.unreconciled_supplier_payments === 0 &&
      controls.purchase_ledger === "0" &&
      Object.entries(controls).every(
        ([name, value]) =>
          !name.endsWith("_drift") || value === "0" || value === 0,
      ) &&
      Date.parse(report.steps.at(-1)!.at) <= Date.parse(bank.reviewed) &&
      bank.state === "MATCHED" &&
      bank.invoice === report.invoice &&
      bank.entryInvoice === bank.invoice &&
      bank.entryPublisher === bank.publisher &&
      bank.amountPaise > 0 &&
      bank.amountPaise === bank.entryPaise &&
      String(bank.amountPaise) === controls.inventory_value &&
      new Set(events.map((e) => e.id)).size === events.length,
  );
  // Tie each placement to the exact waybill, carton, title and plan.
  // Matching final quantities alone can conceal a swapped source carton.
  const loads = new Map<string, number>();
  const cartons = new Map<string, Extract<WorkflowEvent, { kind: "CARTON" }>>();
  const remaining = new Map<string, Map<string, number>>();
  let handback: Extract<WorkflowEvent, { kind: "DOCK_CHECK" }> | undefined;
  const seen = new Set<string>();
  const transfers = new Map<string, string>();
  const bench = new Map<string, Map<string, number>>();
  const batches = new Set<string>();
  const staged = new Map<string, number>();
  for (const e of events) {
    if (e.kind === "PACK") {
      const plan = plans.find((p) => p.id === e.recipeId);
      const stock = bench.get(e.recipeId);
      check(
        plan && stock && plan.schoolId === e.site && e.id === "PACK/" + e.bagId,
      );
      for (const item of plan.items) {
        const onHand = stock.get(item.skuId) ?? 0;
        check(onHand >= item.quantity);
        stock.set(item.skuId, onHand - item.quantity);
      }
    }
    if (!("lr" in e)) continue;
    if (e.kind === "SEND" || e.kind === "ACK") {
      const bin = bins.find((b) => b.id === e.binId);
      const plan = plans.find((p) => p.id === e.recipeId);
      check(
        bin &&
          plan &&
          bin.recipeId === plan.id &&
          e.site === bin.site &&
          e.destination === plan.schoolId &&
          !e.lr &&
          !e.po &&
          !e.carrier &&
          !e.ordinal &&
          plan.items.some((item) => item.skuId === e.skuId) &&
          e.quantity === bin.target,
      );
      const ref = "EC27-" + bin.label + "-" + e.skuId;
      const source = JSON.stringify([e.binId, e.skuId]);
      if (e.kind === "SEND") {
        check(
          e.reference === ref &&
            !seen.has(ref) &&
            staged.get(source) === e.quantity,
        );
        staged.delete(source);
        seen.add(ref);
        transfers.set(ref, e.actor);
      } else {
        check(
          e.reference === "IN-" + ref &&
            transfers.has(ref) &&
            e.actor !== transfers.get(ref),
        );
        transfers.delete(ref);
        const stock = bench.get(plan.id) ?? new Map<string, number>();
        check(!stock.has(e.skuId));
        stock.set(e.skuId, e.quantity);
        bench.set(plan.id, stock);
      }
      continue;
    }
    check(
      e.po === report.reference &&
        e.carrier === report.carrier &&
        e.lr &&
        e.site === "warehouse",
    );
    if (e.kind === "LOAD") {
      check(!loads.has(e.lr));
      loads.set(e.lr, e.cartons);
      continue;
    }
    check("ordinal" in e && e.ordinal && e.ordinal <= (loads.get(e.lr) ?? 0));
    const key = JSON.stringify([e.lr, e.ordinal]);
    if (e.kind === "CARTON") {
      check(!cartons.has(key) && e.reference && !seen.has(e.reference));
      seen.add(e.reference);
      cartons.set(key, e);
      const items = new Map<string, number>();
      for (const line of e.lines) {
        check(!items.has(line.skuId) && line.quantity === line.staged);
        items.set(line.skuId, line.quantity);
      }
      remaining.set(key, items);
      continue;
    }
    const carton = cartons.get(key);
    check(carton);
    if (e.kind === "PLACE") {
      const items = remaining.get(key)!;
      const balance = items.get(e.skuId) ?? 0;
      check(
        e.reference === carton.reference &&
          balance >= e.quantity &&
          bins.some(
            (bin) =>
              bin.id === e.binId &&
              bin.recipeId === e.recipeId &&
              bin.site === e.site,
          ),
      );
      items.set(e.skuId, balance - e.quantity);
      const source = JSON.stringify([e.binId, e.skuId]);
      staged.set(source, (staged.get(source) ?? 0) + e.quantity);
    } else if (e.kind === "DOCK_CHECK") {
      check(
        !handback &&
          e.action === "CARRIER_RETURN" &&
          e.reference &&
          carton.exceptions[e.lineNo - 1]?.quantity === e.quantity,
      );
      handback = e;
    } else if (e.kind === "DOCK_REVIEW") {
      check(
        handback &&
          e.approved &&
          e.action === handback.action &&
          e.actor !== handback.actor &&
          e.lineNo === handback.lineNo &&
          e.lr === handback.lr &&
          e.ordinal === handback.ordinal &&
          e.quantity === handback.quantity &&
          e.reference === handback.reference,
      );
      handback = undefined;
    } else check(false);
  }
  check(
    !handback &&
      !staged.size &&
      !transfers.size &&
      [...loads.values()].reduce((a, b) => a + b, 0) === cartons.size &&
      [...remaining.values()].every((items) =>
        [...items.values()].every((n) => n === 0),
      ),
  );
  let previous = 0;
  for (const s of report.steps) {
    const cutoff = Date.parse(s.at);
    check(
      s.count > previous &&
        s.count <= events.length &&
        Date.parse(events[s.count - 1].at) <= cutoff &&
        (s.count === events.length || Date.parse(events[s.count].at) > cutoff),
    );
    previous = s.count;
    const { total: t, open } = project(plans, bins, events.slice(0, s.count));
    check(
      t.cartons === s.cartons &&
        t.books === s.books &&
        t.assigned === s.placed &&
        t.sorted === s.ready &&
        t.packed === s.packed &&
        t.sent === s.sent &&
        t.received === s.ack &&
        t.matched === s.matched &&
        open.size === s.open &&
        t.review === s.exceptions,
    );
  }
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

  const packed = new Map<
    string,
    { recipeId: string; site: string; packer: string; inspected: boolean }
  >();
  const sent = new Map<string, Dispatch>();
  const serials = new Map<string, number>();
  const receipts: TrainingReceipt[] = [];
  for (const [index, e] of events.entries()) {
    if (e.kind === "PACK") {
      check(!packed.has(e.bagId));
      packed.set(e.bagId, {
        recipeId: e.recipeId,
        site: e.site,
        packer: e.actor,
        inspected: false,
      });
    }
    if (e.kind === "BATCH") {
      const group = groups.get(e.recipeId);
      const bags = [...packed.values()].filter(
        (b) => b.recipeId === e.recipeId,
      );
      check(
        group &&
          !batches.has(e.recipeId) &&
          packed.get(e.bagId)?.recipeId === e.recipeId &&
          e.passed &&
          e.quantity === group.target &&
          bags.length === e.quantity &&
          bags.every((b) => b.site === e.site && b.packer !== e.actor),
      );
      batches.add(e.recipeId);
    }
    if (e.kind === "INSPECT" || e.kind === "DISPATCH") {
      const bag = packed.get(e.bagId);
      check(
        batches.has(e.recipeId) &&
          bag &&
          bag.recipeId === e.recipeId &&
          bag.site === e.site,
      );
      if (e.kind === "INSPECT") {
        check(
          e.actor !== bag.packer &&
            e.passed &&
            e.quantity === 1 &&
            !bag.inspected,
        );
        bag.inspected = true;
      } else if (e.kind === "DISPATCH") {
        const serial = (serials.get(e.recipeId) ?? 0) + 1;
        check(
          bag.inspected &&
            !sent.has(e.transfer) &&
            e.id === "dispatch/" + e.transfer &&
            Date.parse(e.expectedAt) > Date.parse(e.at) &&
            e.reference ===
              "EC27-" +
                groups.get(e.recipeId)?.bin +
                "-" +
                String(serial).padStart(3, "0"),
        );
        serials.set(e.recipeId, serial);
        packed.delete(e.bagId);
        sent.set(e.transfer, e);
      }
    }
    if (e.kind !== "RECEIVE") continue;
    const dispatch = sent.get(e.transfer);
    const group = groups.get(e.recipeId);
    check(
      dispatch?.verified &&
        e.actor !== dispatch.actor &&
        group &&
        e.id === "receive/" + e.transfer &&
        e.seal === "NB27-" + e.reference.slice(5) &&
        e.receipt === "ACK-" + e.reference.slice(5) &&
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
  check(
    !packed.size &&
      !sent.size &&
      receipts.length === total.target &&
      batches.size === groups.size &&
      bench.size === groups.size &&
      [...bench.values()].every((stock) =>
        [...stock.values()].every((n) => n === 0),
      ),
  );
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
