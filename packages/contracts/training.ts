import { z } from "zod";
import { workflowResponse } from "./workflow.ts";

const count = z.int().nonnegative();
const iso = z.iso.datetime();
const text = z.string().min(1);
const paise = z.string().regex(/^-?\d+$/);

// Keep the original reconciliation checks (including those outside the
// delivery desk) in the downloadable report.
const controls = z.looseObject({
  inventory_ledger: paise,
  inventory_value: paise,
  purchase_payable: paise,
  supplier_bank_difference_paise: paise,
  physical: z.looseObject({
    attempts: count,
    rejections: count,
    inTransit: count,
    acknowledged: count,
    verified: count,
    quarantined: count,
    missing: count,
    cartons: count,
    consistentCounts: z.boolean(),
    handoverComplete: z.boolean(),
    returnsClear: z.boolean(),
    dockClear: z.boolean(),
  }),
  bank_reconciled: z.boolean(),
  ok: z.boolean(),
});
export const trainingResponse = z.object({
  workflow: workflowResponse,
  report: z.object({
    training: z.literal(true),
    release: text,
    localOnly: z.literal(true),
    carrier: z.literal("Eastern Carrier"),
    reference: text,
    invoice: text,
    verifiedOn: iso,
    totals: z.array(
      z.object({
        school: text,
        cls: text,
        lang: text,
        bin: text,
        books: z.array(text),
        target: count,
        sorted: count,
        packed: count,
        dispatched: count,
        received: count,
        matched: count,
        physicalBooks: count,
      }),
    ),
    units: z.array(z.object({ sku: text, units: count, held: count })),
    bank: z.looseObject({
      statement: text,
      reference: text,
      publisher: text,
      invoice: text,
      amountPaise: count,
      state: text,
      entryPaise: count,
      reviewed: iso,
    }),
    steps: z.array(
      z.object({
        tag: text,
        at: iso,
        count: z.int().positive(),
        cartons: count,
        books: count,
        placed: count,
        ready: count,
        packed: count,
        sent: count,
        ack: count,
        matched: count,
        open: count,
        exceptions: count,
      }),
    ),
    controls,
  }),
});
export type TrainingReplay = z.infer<typeof trainingResponse>;
export type TrainingReport = TrainingReplay["report"];
