import { z } from "zod";
export const guestAccessPageSize = 30;
export const guestAccessQuery = z.strictObject({
  q: z.string().max(100).trim().default(""),
  scope: z.enum(["all", "open", "ready"]).default("all"),
  page: z
    .string()
    .regex(/^[1-9][0-9]{0,7}$/)
    .default("1"),
});
