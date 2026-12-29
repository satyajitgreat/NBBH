import { z } from "zod";

const money = z.int().min(0).max(1_000_000_000_000);
const rate = z.int().min(0).max(10000);
const sets = z.int().min(1).max(100000);
const key = z.string().min(1).max(200);
const manual = z.strictObject({
  kind: z.literal("manual"),
  sets,
  pricePaise: money.positive(),
  costPaise: money,
  booksPaise: money,
});
export const published = z.strictObject({
  kind: z.literal("lists"),
  school: key,
  lines: z
    .array(
      z.strictObject({ recipeId: key, sets, includeOptional: z.boolean() }),
    )
    .min(1)
    .max(100),
});
export const quotationInput = z.strictObject({
  source: z.discriminatedUnion("kind", [manual, published]),
  basis: z.enum(["books", "all"]),
  commissionBps: rate,
  compareBps: rate,
  discountBps: rate.max(9999),
  targetBps: rate,
  capPaise: money.nullable(),
  perSetPaise: money,
  fixedPaise: money,
});
export type QuotationInput = z.infer<typeof quotationInput>;

const scenario = z.strictObject({
  rateBps: rate,
  commissionPaise: z.int().nonnegative(),
  netPaise: z.int(),
  marginBps: z.int().nullable(),
  meetsTarget: z.boolean(),
});
export const quotationResult = z.strictObject({
  sets: z.int().positive(),
  listPaise: z.int().positive(),
  discountPaise: z.int().nonnegative(),
  salesPaise: z.int().positive(),
  eligiblePaise: z.int().nonnegative(),
  costPaise: z.int().nonnegative(),
  grossPaise: z.int(),
  grossMarginBps: z.int().nullable(),
  variablePaise: z.int().nonnegative(),
  fixedPaise: z.int().nonnegative(),
  breakEvenBps: rate.nullable(),
  targetLimitBps: rate.nullable(),
  proposed: scenario,
  comparison: scenario,
  scenarios: z.array(scenario),
  lines: z.array(
    z.strictObject({
      recipeId: key,
      sets,
      pricePaise: z.int().nonnegative(),
      costPaise: z.int().nonnegative(),
      booksPaise: z.int().nonnegative(),
    }),
  ),
});
export type QuotationResult = z.infer<typeof quotationResult>;
export const previewDigest = z.string().regex(/^[a-f0-9]{64}$/);
export const quotationPreview = quotationResult.extend({
  previewDigest,
  schoolName: z.string().min(1).nullable(),
});
export type QuotationPreview = z.infer<typeof quotationPreview>;
