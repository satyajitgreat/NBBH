import { z } from "zod";
import { fulfilmentResponse } from "./fulfilment.ts";

const text = z.string(),
  stamp = z.iso.datetime({ offset: true }),
  quantity = z.int().positive();
const plan = fulfilmentResponse.shape.plans.element.pick({
  id: true,
  schoolId: true,
  school: true,
  year: true,
  classLabel: true,
  section: true,
  languages: true,
  kind: true,
  version: true,
  items: true,
});
const base = z.object({ id: text, at: stamp, actor: text, site: text });
const waybill = z.object({ po: text, carrier: text, lr: text });
const check = base.extend({
  ...waybill.shape,
  ordinal: quantity,
  lineNo: quantity,
  quantity,
  reference: text,
  action: z.enum(["RECOUNT", "CARRIER_RETURN", "PUBLISHER_RETURN"]),
  edition: text.nullable(),
});
const leg = base.extend({
  recipeId: text,
  bagId: text,
  transfer: text,
  destination: text,
  reference: text,
});
const step = z.discriminatedUnion("kind", [
  base.extend({ kind: z.literal("LOAD"), ...waybill.shape, cartons: quantity }),
  base.extend({
    kind: z.literal("ETA"),
    ...waybill.shape,
    eta: stamp,
    version: quantity,
  }),
  check.extend({ kind: z.literal("DOCK_CHECK") }),
  check.extend({
    kind: z.literal("DOCK_REVIEW"),
    approved: z.boolean(),
    receipt: text.nullable(),
  }),
  base.extend({
    kind: z.literal("CARTON"),
    ...waybill.shape,
    ordinal: quantity,
    reference: text,
    lines: z.array(
      z.object({ skuId: text, quantity, staged: z.int().nonnegative() }),
    ),
    exceptions: z.array(z.object({ description: text, quantity })),
  }),
  base.extend({
    kind: z.enum(["PLACE", "PICK", "RELEASE", "SHELF", "SEND", "ACK"]),
    binId: text.nullable(),
    recipeId: text.nullable(),
    skuId: text,
    quantity,
    destination: text.nullable(),
    reference: text.nullable(),
    lr: text.nullable(),
    carrier: text.nullable(),
    po: text.nullable(),
    ordinal: quantity.nullable(),
  }),
  base.extend({
    kind: z.enum(["PACK", "UNPACK", "REPACK"]),
    recipeId: text,
    bagId: text,
  }),
  base.extend({
    kind: z.enum(["BATCH", "INSPECT"]),
    recipeId: text,
    bagId: text,
    passed: z.boolean(),
    quantity,
  }),
  leg.extend({
    kind: z.literal("DISPATCH"),
    replacement: z.boolean(),
    expectedAt: stamp,
    verified: z.boolean(),
  }),
  leg.extend({
    kind: z.enum(["REJECT", "RETURN"]),
    issue: z.enum(["DAMAGED_SEAL", "MISSING_BOOKS", "WRONG_CLASS"]),
  }),
  leg.extend({
    kind: z.literal("DENIED"),
    cause: z.enum(["BAG", "SEAL", "DUPLICATE", "UNKNOWN"]),
  }),
  leg.extend({
    kind: z.literal("RECEIVE"),
    replacement: z.boolean(),
    receipt: text,
    seal: text.nullable(),
  }),
]);
export const workflowResponse = z.object({
  asOf: stamp,
  plans: z.array(plan),
  bins: z.array(
    z.object({
      id: text,
      label: text,
      site: text,
      recipeId: text,
      target: quantity,
    }),
  ),
  events: z.array(step),
});
export type Workflow = z.infer<typeof workflowResponse>;
export type WorkflowPlan = z.infer<typeof plan>;
export type WorkflowEvent = z.infer<typeof step>;
