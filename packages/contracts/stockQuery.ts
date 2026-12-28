import { z } from "zod";

const query = z.string().max(100).trim().default("");
const scope = z.enum(["open", "all"]).default("all");
const page = z
  .string()
  .regex(/^[1-9][0-9]{0,7}$/)
  .default("1");

export const stockQuery = z.strictObject({
  transferQuery: query,
  transferScope: scope,
  transferPage: page,
  purchaseQuery: query,
  purchaseScope: scope,
  purchasePage: page,
  countQuery: query,
  countScope: scope,
  countPage: page,
});

export const stockPageSize = 200;
export type StockList = "purchase" | "transfer" | "count";
export type StockFilter = {
  page: number;
  scope: "open" | "all";
  query: string;
};
export const stockPage = z.object({
  page: z.int().positive(),
  hasMore: z.boolean(),
});
