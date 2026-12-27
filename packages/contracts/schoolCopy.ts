import { z } from "zod";
import { quotationInput, published } from "./quotation.ts";
const paise = z.int().nonnegative();
const bps = z.int().min(0).max(10000);
export const saveSchoolOffer = z.strictObject({
  terms: quotationInput.extend({ source: published }),
  expected: z.strictObject({
    salesPaise: paise,
    eligiblePaise: paise,
    commissionPaise: paise,
    grossPaise: z.int(),
    netPaise: z.int(),
    prices: z.array(paise).min(1).max(100),
  }),
});
export const offer = z.strictObject({
  school: z.string().min(1),
  year: z.string().nullable(),
  lines: z
    .array(
      z.strictObject({
        label: z.string().min(1),
        sets: z.int().positive(),
        pricePaise: paise,
      }),
    )
    .min(1)
    .max(100),
  sets: z.int().positive(),
  listPaise: paise,
  discountPaise: paise,
  salesPaise: paise,
  eligiblePaise: paise,
  commissionBps: bps,
  commissionPaise: paise,
  capPaise: paise.nullable(),
  basis: z.enum(["books", "all"]),
});
export const offerQuery = z.strictObject({ before: z.uuid().optional() });
export const savedOffer = z.strictObject({
  id: z.uuid(),
  reference: z.string().regex(/^NBBH-Q-[0-9]{4}-[0-9]{4,}$/),
  issued: z.iso.datetime(),
  offer,
});
export type SavedOffer = z.infer<typeof savedOffer>;
export type SaveSchoolOffer = z.infer<typeof saveSchoolOffer>;
