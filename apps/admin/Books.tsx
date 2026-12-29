import {PrintLanguage} from "./PrintLanguage";
import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { money, useTask } from "../../packages/ui/shared";

export function Books() {
  const { run, busy, alert } = useTask();
  const [lang,setLang]=useState("en");
  const [data, set] = useState<any>();
  const [view, select] = useState("Trial balance");
  const [account, focus] = useState("");
  const [limit, show] = useState(50);
  const [query, filters] = useState<Record<string, string>>({});
  const liquid = (x: string) => ["Cash", "Bank"].includes(x);
  const entries =
    data?.entries.filter((j: any) => {
      if (view === "Cash flow") return liquid(j.debit) !== liquid(j.credit);
      if (view === "Cash book" || view === "Bank book")
        return [j.debit, j.credit].includes(view.split(" ")[0]);
      return !account || [j.debit, j.credit].includes(account);
    }) ?? [];
  const trial = view === "Trial balance",
    pnl = view === "Profit and loss",
    balance = view === "Balance sheet";
  const accounts =
    data?.accounts.filter(
      (a: any) => trial || pnl === ["Expense", "Income"].includes(a.kind),
    ) ?? [];
  return (
    <details className="box">
      <summary>Financial books</summary>
      <fieldset className="stack" disabled={busy}>
        {alert}
        <small>
          Management accounts in INR. Dates include the full day in India. Leave
          filters empty for all dates and locations. The balance sheet includes
          opening balances.
        </small>
        <form
          className="stack"
          onChange={() => set(undefined)}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const query: Record<string, string> = {};
            for (const key of ["start", "end", "location"]) {
              const v = String(f.get(key) ?? "").trim();
              if (v) query[key] = v;
            }
            run(async () => {
              set(await call("financialBooks", { query }));
              filters(query);
              focus("");
              show(50);
            });
          }}
        >
          <label>
            Books from
            <input type="date" name="start" />
          </label>
          <label>
            Books through
            <input type="date" name="end" />
          </label>
          <label>
            Ledger location ID
            <input name="location" placeholder="All locations" />
          </label>
          <button>Load financial books</button>
        </form>
        {data && (
          <>
            <PrintLanguage value={lang} onChange={setLang}/>
            <button
              className="light"
              onClick={() =>
                run(async () => {
                  const file = await call("financialExcel", { query: {...query,lang} });
                  const link = document.createElement("a");
                  link.href = URL.createObjectURL(file);
                  link.download = "financial-books.xlsx";
                  link.click();
                  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
                })
              }
            >
              Download financial books
            </button>
            <label>
              Statement view
              <select
                aria-label="Statement view"
                value={view}
                onChange={(e) => {
                  select(e.target.value);
                  focus("");
                  show(50);
                }}
              >
                {[
                  "Trial balance",
                  "Profit and loss",
                  "Balance sheet",
                  "Cash flow",
                  "Cash book",
                  "Bank book",
                  "Journal",
                ].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            {trial && (
              <small>
                Opening and closing balances are debit less credit. Select an
                account for its journal entries in the chosen period.
              </small>
            )}
            {pnl && <strong>Period result {money(data.profit)}</strong>}
            {balance && (
              <>
                <strong>
                  Assets {money(data.assets)} · Liabilities{" "}
                  {money(data.liabilities)} · Equity {money(data.equity)}
                </strong>
                <span>
                  Cumulative earnings in equity{" "}
                  {money(
                    data.equity +
                      data.accounts
                        .filter((a: any) => a.kind === "Equity")
                        .reduce((n: number, a: any) => n + a.closing, 0),
                  )}
                </span>
              </>
            )}
            {trial || pnl || balance ? (
              accounts.map((a: any) => (
                <button
                  className="light"
                  key={a.name}
                  onClick={() => {
                    focus(a.name);
                    select("Journal");
                    show(50);
                  }}
                >
                  {a.kind} · {a.name} ·{" "}
                  {trial
                    ? "Open " +
                      money(a.opening) +
                      " · Dr " +
                      money(a.debit) +
                      " · Cr " +
                      money(a.credit) +
                      " · Close " +
                      money(a.closing)
                    : money(
                        pnl
                          ? a.credit - a.debit
                          : a.kind === "Asset"
                            ? a.closing
                            : -a.closing,
                      )}
                </button>
              ))
            ) : (
              <>
                {view === "Cash flow" && (
                  <strong>
                    Cash and bank · Opening {money(data.cashOpening)} · Change{" "}
                    {money(data.cashChange)} · Closing {money(data.cashClosing)}
                  </strong>
                )}
                {account && (
                  <button className="light" onClick={() => focus("")}>
                    Clear account filter · {account}
                  </button>
                )}
                <span>{entries.length} entries</span>
                {entries.slice(0, limit).map((j: any) => (
                  <article className="box stack" key={j.id}>
                    <strong>
                      Journal {j.id} · {j.date} · {j.loc}
                    </strong>
                    <span>
                      Dr {j.debit} · Cr {j.credit} ·{" "}
                      {money(
                        view === "Cash flow" && liquid(j.credit)
                          ? -j.amount
                          : j.amount,
                      )}
                    </span>
                    <small style={{ overflowWrap: "anywhere" }}>
                      Source {j.source}
                    </small>
                  </article>
                ))}
                {entries.length > limit && (
                  <button onClick={() => show(limit + 50)}>
                    Show more entries
                  </button>
                )}
              </>
            )}
            {!data.entries.length && (
              <small>No postings during this period.</small>
            )}
          </>
        )}
      </fieldset>
    </details>
  );
}
