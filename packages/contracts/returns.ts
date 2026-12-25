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
  valuation: z.object({ inventory: number, ledger: number }).nullable(),
});
export const returnAction = z.object({ id: text, taskId: text });
export type ReturnTask = z.infer<typeof task>;
