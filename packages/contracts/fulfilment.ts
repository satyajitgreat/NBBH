import { z } from "zod";

const text = z.string(),
  stamp = z.iso.datetime({ offset: true }),
  count = z.int().nonnegative();
const plan = z.object({
  id: text,
  schoolId: text,
  school: text,
  year: text,
  classLabel: text,
  section: text,
  languages: text,
  kind: text,
  version: z.int().positive(),
  station: z.boolean(),
  active: z.boolean(),
  bins: z.array(
    z.object({ site: text, label: text, target: count, due: text }),
  ),
  buildable: count,
  items: z.array(
    z.object({
      skuId: text,
      title: text,
      edition: text,
      quantity: z.int().positive(),
    }),
  ),
});
const waiting = z.object({
  replacementDestination: text.nullable().optional(),
  id: text,
  recipeId: text,
  site: text,
  packed: stamp.nullable(),
  reviewed: stamp.nullable(),
  reserved: z.boolean(),
  check: z.enum(["PENDING", "INVESTIGATE", "PASSED"]).nullable(),
  stage: z.enum(["PACK", "DISPATCH"]).nullable(),
  requester: text.nullable(),
  destination: text.nullable(),
  validUntil: stamp.nullable(),
});
const shipment = z.object({
  replacementFor: text.nullable().optional(),
  id: text,
  bagId: text,
  recipeId: text,
  origin: text,
  destination: text,
  reference: text,
  sender: text,
  packed: stamp.nullable(),
  reviewed: stamp.nullable(),
  sent: stamp,
  expectedAt: stamp,
  verified: z.boolean(),
  sealRequired: z.boolean(),
  received: stamp.nullable(),
  receipt: text.nullable(),
  receiver: text.nullable(),
  seal: text.nullable(),
});
export const fulfilmentResponse = z.object({
  openExceptions: count.optional(),
  asOf: stamp,
  plans: z.array(plan),
  waiting: z.array(waiting),
  shipments: z.array(shipment),
  destinations: z.array(text),
  routeState: text.optional(),
});
export type Fulfilment = z.infer<typeof fulfilmentResponse>;
export type Plan = z.infer<typeof plan>;
export type Waiting = z.infer<typeof waiting>;
export type Shipment = z.infer<typeof shipment>;
