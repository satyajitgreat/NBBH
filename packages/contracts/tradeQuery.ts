import { z } from "zod";

const text = z
  .string()
  .max(100)
  .refine((value) => !value.includes("\0"));
const page = z
  .string()
  .regex(/^[1-9][0-9]{0,7}$/)
  .default("1");
export const tradePageSize = 30;
export const tradeQuery = z.strictObject({
  account: text.default(""),
  q: z
    .string()
    .max(100)
    .trim()
    .refine((value) => !value.includes("\0"))
    .default(""),
  scope: z.enum(["all", "review", "outstanding", "overdue"]).default("all"),
  page,
  pendingPage: page,
});
// Unfiltered legacy clients omit party. The portal sends "" for review only.
export const customerActionQuery = z.strictObject({
  party: text.optional(),
});
export const settlementQuery = z.strictObject({
  party: text.default(""),
});
