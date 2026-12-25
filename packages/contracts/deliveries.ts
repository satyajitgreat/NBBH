import { z } from "zod";

const text = z.string(),
  stamp = z.iso.datetime({ offset: true });
const count = z.object({ skuId: text, quantity: z.int().nonnegative() });
export const issue = z.enum(["DAMAGED_SEAL", "MISSING_BOOKS", "WRONG_CLASS"]);
const booklist = z.object({
  id: text,
  schoolId: text,
  school: text,
  grade: text,
  description: text,
  year: text,
  kind: text,
  active: z.boolean(),
  items: z.array(count.extend({ title: text, edition: text })),
});
const entry = z.object({
  id: text,
  reference: text,
  bagId: text,
  recipeId: text,
  origin: text,
  destination: text,
  expected: text,
  kind: issue,
  reason: text,
  observed: z.array(count),
  reported: text,
  rejected: stamp,
  counted: z.array(count).nullable(),
  returned: stamp.nullable(),
  warehouse: text.nullable(),
  returnRef: text.nullable(),
  missingNow: z.int().nonnegative(),
  inventoryOpen: z.int().nonnegative(),
  newBag: text.nullable(),
  packed: stamp.nullable(),
  packer: text.nullable(),
  shipment: text.nullable(),
  dispatched: stamp.nullable(),
  sender: text.nullable(),
  dispatchRef: text.nullable(),
  received: stamp.nullable(),
  receiver: text.nullable(),
  receipt: text.nullable(),
  seal: text.nullable(),
  rejectedAgain: z.boolean(),
});
export const deliveryDeskResponse = z.object({
  cases: z.array(entry),
  lists: z.array(booklist),
});
export const deliveryResult = z.object({ id: text, bagId: text });
export type DeliveryDesk = z.infer<typeof deliveryDeskResponse>;
export type DeliveryCase = z.infer<typeof entry>;
export type DeliveryList = z.infer<typeof booklist>;
