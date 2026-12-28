import { z } from "zod";

const page = z.string().regex(/^[1-9]\d{0,7}$/).default("1").transform(Number);

export const supplierQuery = z.strictObject({
  page,
  scope: z.enum(["open", "all"]).default("all"),
  q: z.string().trim().max(100).default(""),
});

export const supplierBankQuery = supplierQuery.extend({ paymentsPage: page });
