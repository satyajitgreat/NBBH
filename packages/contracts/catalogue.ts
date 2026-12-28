import { z } from "zod";

export const importSummaryQuery = z.strictObject({
  view: z.literal("summary"),
  after: z.uuid().optional(),
});
export const batchPageSize = 25;
export const importSummary = z.strictObject({
  id: z.uuid(),
  uid: z.string(),
  version: z.int().positive(),
  titleCount: z.int().nonnegative(),
});
export type ImportSummary = z.infer<typeof importSummary>;
