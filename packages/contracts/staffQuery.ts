import { z } from "zod";

export const staffPageSize = 200;
export const staffQuery = z.strictObject({
  q: z.string().max(100).trim().default(""),
  scope: z.enum(["all", "active", "pending", "closed"]).default("all"),
  page: z
    .string()
    .regex(/^[1-9][0-9]{0,7}$/)
    .default("1"),
});
