import { z } from "zod";

const text = z.string(),
  number = z.int(),
  stamp = z.iso.datetime({ offset: true });
export const condition = z.enum(["GOOD", "DAMAGED"]);
const history = z.object({
  id: text,
  actor: text,
  reason: text,
  created: stamp,
});
const reviewed = history.extend({
  quantity: number,
  reviewer: text.nullable(),
  decision: text.nullable(),
  decided: stamp.nullable(),
  valuePaise: number.nullable(),
});
export const publisherClaim = z
  .object({
    publisher: text,
    order: text,
    dispatch: text.nullable(),
    replaced: number,
    checking: number,
    credited: number,
    transit: number,
    returned: number,
    disposed: number,
    replacements: z.array(
      z.object({
        id: text,
        reference: text,
        quantity: number,
        barcode: text,
        receiver: text,
        received: stamp,
        reason: text,
        reviewer: text.nullable(),
        approved: z.boolean().nullable(),
        decision: text.nullable(),
        reviewed: stamp.nullable(),
        redispatch: text.nullable(),
        sender: text.nullable(),
        sent: stamp.nullable(),
      }),
    ),
    accounts: z
      .object({
        invoice: text.nullable(),
        billedPaise: number,
        creditedPaise: number,
        paidPaise: number,
        balancePaise: number,
        notes: z.array(
          z.object({
            reference: text,
            units: number,
            amountPaise: number,
            verifiedBy: text,
            reason: text,
          }),
        ),
      })
      .nullable(),
  })
  .nullable();
export type PublisherClaim = z.infer<typeof publisherClaim>;
const task = z.object({
  id: text,
  transferId: text,
  dispatch: text,
  returnRef: text,
  origin: text,
  school: text,
  grade: text,
  returned: stamp,
  skuId: text,
  title: text,
  edition: text,
  hasBarcode: z.boolean(),
  pool: z.enum(["quarantine", "shortage"]),
  expected: number,
  observed: number.nullable(),
  counted: number,
  quantity: number,
  remaining: number,
  version: number,
  held: number,
  pending: number,
  restocked: number,
  damaged: number,
  lost: number,
  proposed: number,
  publisher: number,
  searches: z.array(history.extend({ place: text })),
  inspections: z.array(
    reviewed.extend({
      reference: text,
      condition,
      state: text,
      claim: publisherClaim,
      version: number,
      barcode: text,
      search: text.nullable(),
    }),
  ),
  losses: z.array(
    reviewed.extend({ approved: z.boolean().nullable(), search: text }),
  ),
});
export const returnInventory = z.object({
  items: z.array(task),
  valuation: z
    .object({
      inventory: number,
      ledger: number,
      payable: number,
      payableLedger: number,
    })
    .nullable(),
});
export const returnAction = z.object({ id: text, taskId: text });
export type ReturnTask = z.infer<typeof task>;
