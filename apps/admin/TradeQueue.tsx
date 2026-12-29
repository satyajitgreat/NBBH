import React, { useState, useRef } from "react";
import { call } from "../../packages/api-client/browser";
import { money } from "../../packages/ui/shared";

type View = {
  account: string;
  q: string;
  scope: string;
  page: number;
  pendingPage: number;
};
const first: View = {
  account: "",
  q: "",
  scope: "all",
  page: 1,
  pendingPage: 1,
};
type Account = { debtor: string; postedPaise: string; overduePaise: string };
type Report = {
  accounts: Account[];
  items: any[];
  pending: any[];
  hasMore: boolean;
  pendingMore: boolean;
};
type Run = (task: () => Promise<void>) => void;

function Pager({
  name,
  page,
  more,
  change,
}: {
  name: string;
  page: number;
  more: boolean;
  change: (number: number) => void;
}) {
  if (page === 1 && !more) return null;
  return (
    <div className="row">
      <small role="status">
        {name} · Page {page}
      </small>
      <button
        type="button"
        className="light"
        disabled={page === 1}
        aria-label={"Previous " + name}
        onClick={() => change(page - 1)}
      >
        Previous
      </button>
      <button
        type="button"
        className="light"
        disabled={!more}
        aria-label={"Next " + name}
        onClick={() => change(page + 1)}
      >
        Next
      </button>
    </div>
  );
}

export function useTradeRegister(run: Run) {
  const [data, setData] = useState<Report>();
  const [view, setView] = useState(first);
  const [q, setQuery] = useState("");
  const [scope, setScope] = useState("all");
  const [failed, setFailed] = useState(false);
  const current = useRef(first);
  const revision = useRef(0);
  async function read(target: View) {
    const sequence = ++revision.current;
    current.current = target;
    try {
      const result = await call("tradeList", {
        query: {
          ...target,
          page: String(target.page),
          pendingPage: String(target.pendingPage),
        },
      });
      if (sequence === revision.current) {
        setView(target);
        setData(result);
        setFailed(false);
      }
    } catch (error) {
      if (sequence !== revision.current) return;
      setView(target);
      setFailed(true);
      throw error;
    }
  }
  // A report refresh requested by a child must use the current page even
  // when the original command was saved before the filter changed.
  const load = () => read(current.current);
  const change = (target: View) => run(() => read(target));
  const reset = () => {
    setQuery("");
    setScope("all");
    return read(first);
  };
  const party = view.account;
  const account = data?.accounts.find((a) => a.debtor === party);
  const dirty = q.trim() !== view.q || scope !== view.scope;
  const visible = data && !failed ? data : undefined;
  const accountPanel = data && (
    <>
      <label>
        Credit account
        <select
          value={party}
          onChange={(e) =>
            change({
              ...view,
              account: e.target.value,
              page: 1,
              pendingPage: 1,
            })
          }
        >
          <option value="">All accounts</option>
          {data.accounts.map((a) => (
            <option key={a.debtor}>{a.debtor}</option>
          ))}
        </select>
      </label>
      {account && visible && (
        <p>
          Posted debt {money(Number(account.postedPaise))} · Overdue{" "}
          {money(Number(account.overduePaise))}
        </p>
      )}
      {failed && (
        <p role="alert">
          Refresh Trade to reload invoices and pending collections.
        </p>
      )}
    </>
  );
  const collectionPanel = visible && (
    <Pager
      name="pending collections"
      page={view.pendingPage}
      more={visible.pendingMore}
      change={(pendingPage) => change({ ...view, pendingPage })}
    />
  );
  const invoicePanel = data && (
    <form
      className="stack box"
      role="search"
      aria-label="Filter trade invoices"
      onSubmit={(e) => {
        e.preventDefault();
        change({ ...view, q: q.trim(), scope, page: 1 });
      }}
    >
      <label>
        Search trade invoices
        <input
          type="search"
          maxLength={100}
          placeholder="Reference, account or SKU"
          value={q}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <label>
        Invoice status
        <select value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="all">All invoices</option>
          <option value="review">Awaiting approval</option>
          <option value="outstanding">Outstanding</option>
          <option value="overdue">Overdue</option>
        </select>
      </label>
      <div className="row">
        <button>Find invoices</button>
        <button
          type="button"
          className="light"
          onClick={() => {
            setQuery("");
            setScope("all");
            change({ ...view, q: "", scope: "all", page: 1 });
          }}
        >
          Clear invoice filters
        </button>
      </div>
      <small>
        Invoice filters leave the full account totals and pending collections
        unchanged.
      </small>
      {dirty ? (
        <small role="status">Apply the filters to see matching invoices.</small>
      ) : (
        visible && (
          <>
            {!visible.items.length && (
              <small role="status">No matching trade invoices.</small>
            )}
            <Pager
              name="trade invoices"
              page={view.page}
              more={visible.hasMore}
              change={(page) => change({ ...view, page })}
            />
          </>
        )
      )}
    </form>
  );
  return {
    data,
    load,
    reset,
    party,
    accountPanel,
    collectionPanel,
    invoicePanel,
    pendingRows: visible?.pending ?? [],
    invoices: dirty ? [] : (visible?.items ?? []),
  };
}
