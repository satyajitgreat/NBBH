import { z } from "zod";

const name = z.string().min(1);
const amount = z.int().nonnegative();
const list = z.object({
  recipeId: name,
  recipeVersion: z.int().positive().optional(),
  academicYear: name.optional(),
  section: name.nullish(),
  classLabel: name,
  language2: name.nullish(),
  language3: name.nullish(),
  kind: name.optional(),
});

// Public responses use a field allowlist independent of staff catalogue data.
export const publicCatalogue = z.object({
  items: z.array(
    list.extend({
      items: z.array(
        z.object({
          skuId: name,
          title: name,
          quantity: z.int().positive(),
          pricePaise: amount,
          category: name.nullish(),
          edition: z.string().nullish(),
          optional: z.boolean().optional(),
          recipeVersion: z.int().positive().optional(),
        }),
      ),
    }),
  ),
});
const instructions = z.strictObject({
  desk: z.string().trim().min(2).max(140),
  hours: z.string().trim().min(2).max(100),
  phone: z
    .string()
    .trim()
    .regex(/^(?:\+91[ -]?)?[0-9]{10}$/),
});
export const publishNotice = z.strictObject({
  collection: instructions.nullable(),
});
export const publicSchool = z.object({
  id: name,
  name,
  collection: instructions.nullish(),
});
export type PublicSchool = z.infer<typeof publicSchool>;
export const schoolDirectory = z.object({
  items: z.array(publicSchool),
  nextCursor: z.null(),
});
export const shopDesk = z.object({
  schools: z.array(
    publicSchool.extend({
      active: z.boolean(),
      version: z.int().positive(),
      changed: z.iso.datetime().nullable(),
      lists: amount,
      review: amount,
      awaitingPayment: amount,
      packing: amount,
      collectionReady: amount,
    }),
  ),
});
export type ShopSchool = z.infer<typeof shopDesk>["schools"][number];
export const findListsQuery = z.strictObject({
  q: z.string().trim().max(80).optional(),
  school: z.string().max(100).optional(),
  grade: z.string().max(40).optional(),
  page: z
    .string()
    .regex(/^[1-9][0-9]{0,5}$/)
    .optional(),
});
export const bookshopResults = z.object({
  page: z.int().positive(),
  total: amount,
  hasMore: z.boolean(),
  grades: z.array(name),
  items: z.array(
    list.extend({
      school: name,
      eventId: name,
      copies: amount,
      optionalCopies: amount,
      requiredPaise: amount,
      optionalPaise: amount,
      titles: z.array(name),
    }),
  ),
});
export type BookshopResults = z.infer<typeof bookshopResults>;
