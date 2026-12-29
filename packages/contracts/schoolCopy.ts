import { z } from "zod";
import { quotationInput, published, previewDigest } from "./quotation.ts";
const paise = z.int().nonnegative();
const bps = z.int().min(0).max(10000);
export const saveSchoolOffer = z.strictObject({
  terms: quotationInput.extend({ source: published }),
  expected: z.strictObject({
    previewDigest,
    salesPaise: paise,
    eligiblePaise: paise,
    commissionPaise: paise,
    grossPaise: z.int(),
    netPaise: z.int(),
    prices: z.array(paise).min(1).max(100),
  }),
});
export const offer = z
  .strictObject({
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
  })
  .refine((a) => {
    // Check the immutable public amounts only. Historical offers must remain
    // printable independently of current list prices and private cost inputs.
    if (
      !a.school.trim() ||
      a.lines.some((l) => !l.label.trim() || l.sets > 100000)
    )
      return false;
    const sets = a.lines.reduce((sum, l) => sum + l.sets, 0);
    const list = a.lines.reduce(
      (sum, l) => sum + BigInt(l.pricePaise) * BigInt(l.sets),
      0n,
    );
    const uncapped =
      (BigInt(a.eligiblePaise) * BigInt(a.commissionBps) + 5000n) / 10000n;
    return (
      sets === a.sets &&
      list === BigInt(a.listPaise) &&
      list <= 100000000000000n &&
      a.salesPaise > 0 &&
      a.listPaise - a.discountPaise === a.salesPaise &&
      a.eligiblePaise <= a.salesPaise &&
      (a.basis !== "all" || a.eligiblePaise === a.salesPaise) &&
      Math.min(a.capPaise ?? Infinity, Number(uncapped)) === a.commissionPaise
    );
  }, "School quotation totals do not reconcile");
export const offerQuery = z.strictObject({ before: z.uuid().optional() });
export const savedOffer = z.strictObject({
  id: z.uuid(),
  reference: z.string().regex(/^NBBH-Q-[0-9]{4}-[0-9]{4,}$/),
  issued: z.iso.datetime(),
  offer,
});
export type SavedOffer = z.infer<typeof savedOffer>;
export type SaveSchoolOffer = z.infer<typeof saveSchoolOffer>;
