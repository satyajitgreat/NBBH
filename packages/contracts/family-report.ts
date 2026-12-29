import { z } from "zod";

export const queueFilters = z.strictObject({
  scope: z.enum(["all", "ready"]).default("all"),
  q: z.string().trim().max(100).default(""),
  grade: z.string().trim().max(40).default(""),
  page: z.string().regex(/^[1-9][0-9]{0,5}$/).default("1").transform(Number),
});

export const registerQuery = z.strictObject({
  grade: z.string().trim().max(40).optional(),
  q: z.string().trim().max(100).optional(),
  scope: z.enum(["all", "open", "collected", "refunded", "stopped"]).optional(),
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
  hasRefund: z.boolean().optional(),
  paused: z.boolean().optional(),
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
    .extend({ released: z.boolean(), held: z.int(), out: z.int(), refunded: amount.optional() })
    .array(),
  history: familyEvent.array(),
  adjusted: z.object({merchandiseCredits:amount,replacementSales:amount,netSales:z.int(),netCash:z.int()}).optional(),
  returns: z.array(z.object({
    id:z.uuid(), sku:z.string(), quantity:z.int().positive(), returnPaise:amount,
    state:z.enum(["REVIEW","AUTHORIZED","DECLINED","EXPIRED","WITHDRAWN","POSTED","CONFIRMED","EXCHANGED"]),
    originalNumber:z.string(), posted:z.boolean(), cashPaise:z.int(), replacementPaise:amount.nullable(),
    reconciliation:z.enum(["Inactive","Pending","Review","Match"]),
    replacement:z.string().nullable(), replacementNumber:z.string().nullable(),
    differencePaise:z.int().nullable(), pendingInspection:amount.nullable()
  })).optional(),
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
    refunded: amount.optional(),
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
