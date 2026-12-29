import {
  stockQuery,
  stockPageSize,
  type StockList,
} from "../../packages/contracts/stockQuery.js";

// All three lists bind these parameters after role and location. Read one
// extra header for continuation, even if the order has many child lines.
export function stockFilters(input: unknown) {
  const values = stockQuery.parse(input);
  return (list: StockList) => {
    const page = Number(values[`${list}Page`]);
    const args = [
      values[`${list}Scope`] === "all",
      values[`${list}Query`],
      stockPageSize + 1,
      (page - 1) * stockPageSize,
    ] as const;
    return {
      args,
      select<T>(records: T[]) {
        return {
          items: records.slice(0, stockPageSize),
          meta: { page, hasMore: records.length > stockPageSize },
        };
      },
    };
  };
}
export type StockWindow = ReturnType<ReturnType<typeof stockFilters>>;
