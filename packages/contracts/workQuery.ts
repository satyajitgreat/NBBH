import { z } from "zod";

export const workPageSize = 30;

// Work request numbers are PostgreSQL int8. Do not round a cursor through Number.
export const workCursor = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => value.length < 19 || value <= "9223372036854775807");

export const workQuery = z.strictObject({
  q: z
    .string()
    .max(100)
    .trim()
    .refine((value) => !value.includes("\0"))
    .default(""),
  scope: z.enum(["all", "open"]).default("all"),
  before: workCursor.optional(),
});
