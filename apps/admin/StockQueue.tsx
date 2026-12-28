import React, { useState } from "react";
import type {
  StockFilter,
  StockList,
} from "../../packages/contracts/stockQuery";

export type StockView = Partial<Record<StockList, StockFilter>>;

export function stockParams(view: StockView) {
  const query: Record<string, string> = {};
  for (const [list, filter] of Object.entries(view)) {
    if (!filter) continue;
    if (filter.page > 1) query[list + "Page"] = String(filter.page);
    if (filter.scope === "open") query[list + "Scope"] = filter.scope;
    if (filter.query) query[list + "Query"] = filter.query;
  }
  return query;
}

const fields = {
  transfer: "Reference, SKU or location",
  purchase: "Reference, publisher, SKU or destination",
  count: "SKU, location or counter",
};
const initial: StockFilter = { page: 1, query: "", scope: "all" };

export function StockQueue({
  list,
  applied = initial,
  page,
  hasMore,
  shown,
  change,
}: {
  list: StockList;
  applied?: StockFilter;
  page: number;
  hasMore: boolean;
  shown: number;
  change: (filter: StockFilter) => void;
}) {
  const [query, setQuery] = useState(applied.query);
  const [open, setOpen] = useState(applied.scope === "open");
  const dirty =
    query.trim() !== applied.query || open !== (applied.scope === "open");
  const label =
    list === "purchase"
      ? "purchase orders"
      : list === "count"
        ? "physical counts"
        : "transfers";
  const multiple = page > 1 || hasMore;
  return (
    <form
      role="search"
      aria-label={"Filter " + label}
      className="stack box"
      onSubmit={(event) => {
        event.preventDefault();
        change({ page: 1, query: query.trim(), scope: open ? "open" : "all" });
      }}
    >
      <label>
        Search {label}
        <input
          type="search"
          maxLength={100}
          placeholder={fields[list]}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className="row">
        <label>
          <input
            type="checkbox"
            checked={open}
            onChange={(event) => setOpen(event.target.checked)}
          />{" "}
          Open {label} only
        </label>
        <button>Find {label}</button>
        <button
          type="button"
          className="light"
          disabled={
            !dirty && !applied.query && applied.scope === "all" && page === 1
          }
          onClick={() => {
            setQuery("");
            setOpen(false);
            change(initial);
          }}
        >
          Clear {label}
        </button>
      </div>
      <div className="row">
        <small role="status">
          {shown} shown · Page {page}
          {applied.scope === "open" ? " · Open only" : ""}
          {applied.query ? " · Matching “" + applied.query + "”" : ""}
        </small>
        {multiple && (
          <>
            <button
              className="light"
              type="button"
              disabled={dirty || page === 1}
              onClick={() => change({ ...applied, page: page - 1 })}
            >
              Previous {label}
            </button>
            <button
              className="light"
              type="button"
              disabled={dirty || !hasMore}
              onClick={() => change({ ...applied, page: page + 1 })}
            >
              Next {label}
            </button>
          </>
        )}
      </div>
      {dirty && <small>Apply the new search to update these results.</small>}
    </form>
  );
}
