import { z } from "zod";

export const registerQuery = z.strictObject({
  grade: z.string().trim().max(40).optional(),
  q: z.string().trim().max(100).optional(),
  scope: z.enum(["all", "open", "collected", "stopped"]).optional(),
  page: z
    .string()
    .regex(/^[1-9][0-9]{0,5}$/)
    .optional(),
});
export const reportQuery = z.strictObject({ order: z.uuid() });
const amount = z.int().nonnegative(),
  time = z.iso.datetime();
const summary = z.object({
  id: z.uuid(),
  created: time,
  state: z.string(),
  grade: z.string(),
  section: z.string().nullable(),
  year: z.string().nullable(),
  languages: z.string().array(),
  total: amount,
  packed: z.boolean(),
  cashDue: z.boolean(),
});
export const familyRegister = z.object({
  page: z.int().positive(),
  more: z.boolean(),
  rows: summary.array(),
});
const item = z.object({
  skuId: z.string(),
  title: z.string(),
  edition: z.string().nullish(),
  optional: z.boolean().optional(),
  quantity: z.int().positive(),
  pricePaise: amount,
});
const motion = z.object({ sku: z.string(), held: z.int(), units: z.int() });
export const familyEvent = z.object({
  op: z.string(),
  at: time,
  amount: amount.optional(),
  moves: motion.array().optional(),
});
export const familyReport = z.object({
  order: summary,
  school: z.string(),
  schoolId: z.string(),
  asOf: time,
  items: item
    .extend({ released: z.boolean(), held: z.int(), out: z.int() })
    .array(),
  history: familyEvent.array(),
  receipt: z
    .object({ id: z.uuid(), tender: amount, amount, change: z.int() })
    .nullable(),
  invoice: z.object({ number: z.string(), total: amount }).nullable(),
  drawer: z
    .object({
      id: z.uuid(),
      opening: amount,
      expected: z.int().nullable(),
      counted: amount.nullable(),
      status: z.string(),
      variance: z.int().nullable(),
    })
    .nullable(),
  ledger: z.object({
    cash: amount,
    sales: amount,
    advances: z.int(),
    cost: amount,
  }),
  checks: z
    .object({
      label: z.string(),
      status: z.enum(["Match", "Pending", "Review"]),
    })
    .array(),
  result: z.enum(["Reconciled", "Pending", "Review", "Cancelled", "Expired"]),
});
export type FamilyRegister = z.infer<typeof familyRegister>;
export type FamilyReport = z.infer<typeof familyReport>;
export type FamilyEvent = z.infer<typeof familyEvent>;
