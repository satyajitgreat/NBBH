import React, { useState } from "react";
import { call } from "../../packages/api-client/browser";
import { money, stamp, useTask } from "../../packages/ui/shared";

type Supplier = {
  id: string;
  name: string | null;
  titles: number;
  incomplete: number;
  batch: string | null;
  reviewer: string | null;
  created: string | null;
};
export type Check = {
  version: number;
  extended: boolean;
  additions: number;
  completions: number;
  issueCount: number;
  reviewKey: string;
  publishers: {
    code: string;
    name: string;
    action: "CREATE" | "NAME" | "EXISTING";
  }[];
  issues: { skuId: string; reason: string }[];
  rows: {
    skuId: string;
    title: string;
    pricePaise: string;
    publisher: string;
    costPaise?: string;
    category?: string;
    barcode?: string;
  }[];
};
export const basic = "skuId,title,pricePaise,publisher";
export const full = basic + ",publisherName,category,costPaise,barcode";
export const advice: Record<string, string> = {
  DUPLICATE_IMPORT:
    "This catalogue has already been staged. Refresh batches and review the existing revision before editing.",
  CHECK_ROWS:
    "Check the header, titles, unique SKUs, positive whole paise and publisher codes. Use up to 5,000 rows.",
  CSV_INVALID:
    "Use an unmodified template header and the same number of columns on every row. Quote titles containing commas.",
  CHECK_UNIT_COST:
    "Enter the purchase cost in whole paise greater than zero for every line.",
  CHECK_CATEGORY: "Use books, notebooks or stationery for each category.",
  CHECK_BARCODE:
    "Enter the printed scan code as text, including any leading zeroes.",
  INVALID_ISBN: "Check the printed ISBN and its final check digit.",
  CHECK_PUBLISHER_NAME: "Use the full publisher name for every line.",
  KEEP_IMPORT_FORMAT:
    "A revision needs the same columns as the original. Start a new import to add purchase costs.",
  ADMIN_COSTS_ONLY:
    "Only administrators can import purchase costs. Use the four-column template for a title list.",
  CATALOGUE_CONFLICT:
    "The catalogue has changed or a scan code is in use. Refresh the checks and review the flagged lines.",
  RECHECK_IMPORT:
    "The publisher or catalogue changed since review. Refresh and confirm the updated checks.",
};

export function PublisherDirectory({
  open,
}: {
  open: (batch: string) => void;
}) {
  const { busy, alert, run } = useTask();
  const [rows, set] = useState<Supplier[]>(),
    [query, search] = useState("");
  const reload = async () => set((await call("publisherDirectory")).items);
  const matches =
    rows?.filter((p) =>
      (p.id + " " + (p.name ?? ""))
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
    ) ?? [];
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open && !rows) void run(reload);
      }}
    >
      <summary>Publisher directory</summary>
      <fieldset className="stack" disabled={busy}>
        <label>
          Find a publisher
          <input
            type="search"
            placeholder="Publisher code or name"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <button className="light" onClick={() => run(reload)}>
          Refresh directory
        </button>
        {alert}
        {rows && (
          <p>
            {matches.length} {matches.length === 1 ? "publisher" : "publishers"} found
            {matches.length > 25
              ? " · First 25 shown. Narrow the search for more."
              : ""}
          </p>
        )}
        {matches.slice(0, 25).map((p) => (
          <div key={p.id} className="line">
            <b>
              {p.id} · {p.name ?? "Name pending"}
            </b>
            <p>
              {p.titles} titles · {p.incomplete} missing cost or barcode
            </p>
            {p.batch && (
              <div className="row">
                <small>
                  Registered by {p.reviewer} · {stamp(p.created!)}
                </small>
                <button className="light" onClick={() => open(p.batch!)}>
                  View registration source
                </button>
              </div>
            )}
          </div>
        ))}
      </fieldset>
    </details>
  );
}

export function CatalogueCheck({ plan }: { plan: Check }) {
  const [query, search] = useState(""),
    [page, turn] = useState(0);
  const matches = plan.rows.filter((r) =>
    [r.skuId, r.title, r.publisher, r.barcode]
      .join(" ")
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );
  const register = plan.publishers.filter((p) => p.action !== "EXISTING");
  const above = plan.rows.filter(
    (r) => Number(r.costPaise) > Number(r.pricePaise),
  ).length;
  return (
    <section className="stack">
      <h3>Check revision {plan.version}</h3>
      <div className="tiles">
        <div>
          <b>{plan.additions}</b>
          <p>New titles proposed</p>
        </div>
        <div>
          <b>{plan.completions}</b>
          <p>Missing costs to fill</p>
        </div>
        <div>
          <b>{register.length}</b>
          <p>Publisher changes</p>
        </div>
      </div>
      {!plan.extended && (
        <p className="note">
          Title list only. Complete the purchase cost and barcode in a separate
          administrator import before ordering stock.
        </p>
      )}
      {above > 0 && (
        <p className="note">
          {above} lines cost more than the listed selling price. Verify terms
          before publishing.
        </p>
      )}
      {plan.issueCount > 0 ? (
        <div className="error" role="alert">
          <b>
            {plan.issueCount} issues to resolve
            {plan.issueCount > 50 ? " · First 50 shown" : ""}
          </b>
          {plan.issues.map((x, i) => (
            <p key={i}>
              {x.skuId} · {x.reason}
            </p>
          ))}
        </div>
      ) : (
        <p className="status">No conflicting publisher or scan codes found.</p>
      )}
      {register.map((p) => (
        <p key={p.code}>
          <strong>
            {p.action === "CREATE" ? "Register" : "Name existing code"}
          </strong>{" "}
          · {p.code} · {p.name || "Name required"}
        </p>
      ))}
      <label>
        Check titles, prices and barcodes
        <input
          type="search"
          value={query}
          placeholder="SKU, title, publisher or barcode"
          onChange={(e) => {
            search(e.target.value);
            turn(0);
          }}
        />
      </label>
      {matches.slice(page * 10, page * 10 + 10).map((r) => (
        <div className="line" key={r.skuId}>
          <b>
            {r.title} · {r.skuId}
          </b>
          <p>
            {r.publisher} · {r.category ?? "books"} ·{" "}
            {r.barcode ?? "No barcode"}
          </p>
          <p>
            List {money(Number(r.pricePaise))}
            {r.costPaise ? " · Cost " + money(Number(r.costPaise)) : ""}
          </p>
        </div>
      ))}
      <div className="row">
        <button
          disabled={!page}
          className="light"
          onClick={() => turn(page - 1)}
        >
          Previous
        </button>
        <span>
          {matches.length ? page * 10 + 1 : 0}–
          {Math.min(page * 10 + 10, matches.length)} of {matches.length}
        </span>
        <button
          disabled={page * 10 + 10 >= matches.length}
          className="light"
          onClick={() => turn(page + 1)}
        >
          Next
        </button>
      </div>
    </section>
  );
}
