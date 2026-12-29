import { requireExplicitAction, resetVerification } from "./explicitAction";
import { PrintLink } from "./PrintLanguage";
import React, { useState, useEffect, useMemo, useRef } from "react";
import { call } from "../../packages/api-client/browser";
import { money, paise, stamp } from "../../packages/ui/shared";
import { useDeskPosting } from "./useDeskPosting";

import { CustomerActions, type SettlementAction } from "./CustomerActions";
type Balance = {
  id: string;
  reference: string;
  version: number;
  outstanding?: string | number;
  remainingPaise?: number;
};
type DraftLine = { value: string; invoice?: Balance };

function available(row: Balance) {
  return Number(row.remainingPaise ?? row.outstanding);
}

function changed(original: Balance, latest?: Balance) {
  return (
    !latest ||
    original.id !== latest.id ||
    original.version !== latest.version ||
    available(original) !== available(latest)
  );
}

export function Settlements({
  user,
  revision,
  reload,
}: {
  user: string;
  revision: unknown;
  reload: () => Promise<void>;
}) {
  const [desk, setDesk] = useState<any>({
    items: [],
    parties: [],
    invoices: [],
  });
  const [loaded, setLoaded] = useState(false);
  const seen = useRef<{ revision: unknown; party: string } | undefined>(
    undefined,
  );
  const [party, setParty] = useState(""),
    [mode, setMode] = useState("RECEIPT"),
    [target, setTarget] = useState<Balance>();
  const {
    run,
    busy,
    pending,
    locked,
    feedback,
    submit: post,
    refresh: read,
  } = useDeskPosting("settlement");
  const [actions, setActions] = useState<any>({ items: [], eligible: [] });
  const refresh = async () => {
    setLoaded(false);
    const [docs, changes] = await Promise.all([
      call("settlementDesk", { query: { party } }),
      call("customerActions", { query: { party } }),
    ]);
    setDesk(docs);
    setActions(changes);
    setLoaded(true);
  };
  useEffect(() => {
    if (busy || locked) return;
    if (seen.current?.revision === revision && seen.current?.party === party)
      return;
    seen.current = { revision, party };
    run(refresh);
  }, [revision, party, busy, locked]);
  const sync = async () => {
    setLoaded(false);
    await reload();
    await refresh();
  };
  const submit = (build: () => SettlementAction) => {
    if (!loaded) return;
    post(() => {
      const { after, ...request } = build();
      return {
        ...request,
        saved: () => after?.(),
        read: sync,
        async rejected(code) {
          if (
            [
              "STALE_VERSION",
              "INVALID_INVOICE",
              "OVER_ALLOCATION",
              "STALE_CREDIT_NOTE",
              "STALE_RETURN",
              "INVALID_RETURN_QUANTITY",
              "NO_RETURN_VALUE",
              "INSPECTION_PENDING",
              "RETURN_WINDOW_CLOSED",
              "EXCEPTION_REASON_REQUIRED",
              "INSUFFICIENT_BALANCE",
            ].includes(code)
          )
            await refresh();
        },
      };
    });
  };
  const history = useMemo(
    () => desk.items.filter((x: any) => !party || x.debtor === party),
    [desk.items, party],
  );
  const sources = history.filter((d: any) => d.remainingPaise > 0);
  const bills = useMemo<any[]>(
    () =>
      desk.invoices.filter((t: any) => t.debtor === party && t.confirmed_by),
    [desk.invoices, party],
  );
  const byId = useMemo(
    () => new Map<string, Balance>(bills.map((t) => [t.id, t])),
    [bills],
  );
  const note = mode === "NOTE",
    apply = mode === "APPLY";
  const choices = note ? bills.filter(t => !t.dispute) : sources;
  const selected = choices.find((row: Balance) => row.id === target?.id);
  const rows = note
    ? (selected?.lines ?? [])
    : bills.filter((t) => !t.dispute && Number(t.outstanding) > 0);
  const credited = new Map<string, number>();
  if (note && selected) {
    for (const doc of history) {
      if (doc.kind !== "NOTE" || doc.state !== "POSTED" || doc.invoice !== selected.reference) continue;
      for (const line of doc.lines)
        credited.set(line.skuId, (credited.get(line.skuId) ?? 0) + line.amountPaise);
    }
  }
  const creditLimit = (line: any) =>
    Math.max(0, line.quantity * line.unitPaise - (credited.get(line.skuId) ?? 0));
  const [payment, setPayment] = useState("");
  const [values, setValues] = useState(() => new Map<string, DraftLine>());
  const [search, find] = useState(""),
    [entered, filterEntered] = useState(false),
    [page, go] = useState(1);
  const resetView = () => {
    find("");
    filterEntered(false);
    go(1);
  };
  const reset = () => {
    resetView();
    setPayment("");
    setValues(new Map());
    setTarget(undefined);
  };

  // Refresh can remove a paid invoice entirely. Compare against the original
  // entries before deriving splits from the invoices still on screen.
  const changedSource = !!target && changed(target, selected);
  const stale = [...values.values()].flatMap(({ invoice, value }) =>
    invoice && changed(invoice, byId.get(invoice.id))
      ? [{ invoice, value }]
      : [],
  );
  const review = changedSource || stale.length > 0;
  // Page the inputs only. Validate every amount, including hidden entries,
  // before computing the remaining balance or sending any allocations.
  const readAmount = (value: string) => {
    try {
      return paise(value || "0");
    } catch {
      return NaN;
    }
  };
  const amount = apply
    ? Number(selected?.remainingPaise ?? 0)
    : readAmount(payment);
  const keyOf = (row: any) => (note ? row.skuId : row.id);
  const enteredAmount = (row: any) =>
    readAmount(values.get(keyOf(row))?.value ?? "");
  const due = (row: any) =>
    note ? creditLimit(row) : Number(row.outstanding);
  const entries = rows.filter((row: any) => !!values.get(keyOf(row))?.value);
  const invalid = entries.find((row: any) => {
    const value = enteredAmount(row);
    return (
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value > Math.min(due(row), 1e12)
    );
  });
  const allocated = entries.filter((row: any) => enteredAmount(row) > 0);
  const sum = allocated.reduce(
    (n: number, row: any) => n + enteredAmount(row),
    0,
  );
  const overLimit = allocated.length > 100 || sum > 1e12;
  const paymentInvalid =
    !note && (!Number.isSafeInteger(amount) || amount <= 0 || amount > 1e12);
  const cannotSubmit =
    review ||
    !!invalid ||
    overLimit ||
    paymentInvalid ||
    (note ? !sum : sum > amount || (apply && !sum));
  const pageSize = 20;
  const matches = note
    ? rows
    : (entered ? entries : rows).filter((row: any) =>
        row.reference.toLowerCase().includes(search.trim().toLowerCase()),
      );
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const currentPage = Math.min(page, pages);
  const visibleRows = note
    ? rows
    : matches.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const balance = (kind: string) =>
    sources
      .filter((x: any) => x.kind === kind)
      .reduce((n: number, x: any) => n + x.remainingPaise, 0);
  return (
    <details className="box">
      <summary data-guide="settlementDesk">
        Customer receipts and credit notes
      </summary>
      <div className="stack">
        {feedback}
        <button
          className="light"
          disabled={busy || pending}
          onClick={() => read(sync)}
        >
          Refresh customer balances
        </button>
      </div>
      <fieldset className="stack" disabled={busy || locked || !loaded}>
        <label>
          Settlement account
          <select
            value={party}
            onChange={(e) => {
              if (party === e.target.value) return;
              setLoaded(false);
              setParty(e.target.value);
              reset();
            }}
          >
            <option value="">All accounts · review only</option>
            {desk.parties.map((id: string) => (
              <option key={id}>{id}</option>
            ))}
          </select>
        </label>
        <strong>
          Unapplied payments {money(balance("RECEIPT"))} · Unused credit notes{" "}
          {money(balance("NOTE"))}
        </strong>
        {bills.filter(t => t.dispute).map(t =>
          <small key={t.id}>Invoice {t.reference} is on hold for dispute {t.dispute}. Resolve the dispute before applying funds, credits or returns.</small>
        )}
        <CustomerActions
          key={party}
          desk={actions}
          user={user}
          party={party}
          bills={bills}
          documents={history}
          submit={submit}
        />
        {party && (
          <>
            <label>
              Document type
              <select
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value);
                  reset();
                }}
              >
                <option value="RECEIPT">Bank receipt</option>
                <option value="APPLY">Apply unused balance</option>
                <option value="NOTE">Customer credit note</option>
              </select>
            </label>
            {(apply || note) && (
              <label>
                {note ? "Adjusted invoice" : "Available document"}
                <select
                  value={target?.id ?? ""}
                  onChange={(e) => {
                    resetView();
                    setTarget(
                      choices.find((row: Balance) => row.id === e.target.value),
                    );
                    setValues(new Map());
                  }}
                >
                  <option value="">Choose a document</option>
                  {target && !selected && (
                    <option disabled value={target.id}>
                      {target.reference} · Unavailable
                    </option>
                  )}
                  {choices.map((x: any) => (
                    <option key={x.id} value={x.id}>
                      {x.reference} ·{" "}
                      {note
                        ? "Debt " + money(Number(x.outstanding))
                        : money(x.remainingPaise)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {changedSource && target && (
              <div className="box stack" role="alert">
                <strong>
                  {target.reference} changed. Check the updated balance.
                </strong>
                {selected ? (
                  <>
                    <span>
                      {note ? "Invoice due" : "Available balance"} changed from{" "}
                      {money(available(target))} to {money(available(selected))}
                      . Review the document and enter the amounts again.
                    </span>
                    <button
                      type="button"
                      className="light"
                      onClick={() => {
                        setTarget(selected);
                        setValues(new Map());
                      }}
                    >
                      Review updated document
                    </button>
                  </>
                ) : (
                  <span>
                    This document is no longer available. Select another
                    document.
                  </span>
                )}
              </div>
            )}
            {!changedSource && stale.length > 0 && (
              <div className="box stack" role="alert">
                <strong>
                  Invoice balances changed. Recheck these allocations.
                </strong>
                {stale.map(({ invoice, value }) => (
                  <span key={invoice.id}>
                    {invoice.reference} · Entered{" "}
                    {money(Math.round(Number(value) * 100))}
                    {" · "}Now due{" "}
                    {byId.has(invoice.id)
                      ? money(available(byId.get(invoice.id)!))
                      : "unavailable"}
                  </span>
                ))}
                <small>
                  Clear the affected amounts and check the remaining payment
                  before submitting. Other entries and evidence will stay in
                  place.
                </small>
                <button
                  type="button"
                  className="light"
                  onClick={() => {
                    const next = new Map(values);
                    for (const { invoice } of stale) next.delete(invoice.id);
                    setValues(next);
                  }}
                >
                  Clear changed allocations
                </button>
              </div>
            )}
            {(!(apply || note) || selected) && (
              <form onKeyDown={requireExplicitAction}
                key={JSON.stringify([party, mode, target?.id])}
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (cannotSubmit) return;
                  const f = e.currentTarget,
                    fields = Object.fromEntries(new FormData(f));
                  submit(() => {
                    const parts = allocated.map((x: any) => ({
                      ...(note ? { skuId: x.skuId } : { invoiceId: x.id }),
                      amountPaise: enteredAmount(x),
                    }));
                    const body = note
                      ? { ...fields, lines: parts }
                      : apply
                        ? { ...fields, allocations: parts }
                        : {
                            ...fields,
                            amountPaise: paise(payment),
                            debtor: party,
                            allocations: parts,
                          };
                    return {
                      op: note
                        ? "customerCreditNote"
                        : apply
                          ? "applyCustomerBalance"
                          : "customerReceipt",
                      id: selected?.id,
                      version: selected?.version,
                      body,
                      after: () => {
                        f.reset();
                        reset();
                      },
                    };
                  });
                }}
              >
                <label>
                  {apply
                    ? "Allocation reference"
                    : note
                      ? "Credit note reference"
                      : "Bank transaction reference"}
                  <input name="reference" required />
                </label>
                {!apply && (
                  <label>
                    Settlement evidence ID
                    <input name="proof" required />
                  </label>
                )}
                <label>
                  Internal settlement reason
                  <input name="reason" required minLength={3} />
                </label>
                {!apply && !note && (
                  <label>
                    Amount received (INR)
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      required
                      value={payment}
                      onChange={(e) => setPayment(e.target.value)}
                    />
                  </label>
                )}
                <small>
                  {note
                    ? "Enter the commercial adjustment for each title. Excess becomes a customer credit. No stock or cash moves."
                    : "Enter the amount against each invoice. Leave unused lines blank. Any remaining funds stay on this account."}
                </small>
                {!note && (rows.length > pageSize || search || entered) && (
                  <div className="box stack">
                    <label>
                      Find allocation invoice
                      <input
                        type="search"
                        maxLength={100}
                        value={search}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.preventDefault();
                        }}
                        onChange={(event) => {
                          find(event.target.value);
                          go(1);
                        }}
                      />
                    </label>
                    <small role="status">
                      {matches.length} matching invoices · Page {currentPage} of{" "}
                      {pages} · {allocated.length} allocated across all pages
                    </small>
                    <div className="actions">
                      <button
                        type="button"
                        className="light"
                        disabled={currentPage === 1}
                        onClick={() => go(currentPage - 1)}
                      >
                        Previous allocation page
                      </button>
                      <button
                        type="button"
                        className="light"
                        disabled={currentPage === pages}
                        onClick={() => go(currentPage + 1)}
                      >
                        Next allocation page
                      </button>
                      <button
                        type="button"
                        className="light"
                        onClick={() => {
                          find("");
                          go(1);
                          filterEntered(!entered);
                        }}
                      >
                        {entered
                          ? "Show all invoices"
                          : "Show entered allocations"}
                      </button>
                    </div>
                  </div>
                )}
                {visibleRows.map((x: any) => {
                  const key = keyOf(x);
                  return (
                    <label key={key}>
                      {note ? "Credit " + key : "Apply to " + x.reference} (INR)
                      ·{" "}
                      {note
                        ? "Available credit " + money(due(x))
                        : "Due " + money(Number(x.outstanding))}
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        max={Math.min(due(x), 1e12) / 100}
                        disabled={review}
                        value={values.get(key)?.value ?? ""}
                        onChange={(e) => {
                          const value = e.target.value;
                          const invoice =
                            !note && Number(value) > 0 ? x : undefined;
                          setValues(
                            new Map(values).set(key, { value, invoice }),
                          );
                        }}
                      />
                    </label>
                  );
                })}
                {!review && invalid && (
                  <p role="alert">
                    Check allocation for{" "}
                    {note ? invalid.skuId : invalid.reference}. Enter a
                    non-negative rupee amount with up to two decimal places
                    within the available balance.
                  </p>
                )}
                {!review && overLimit && (
                  <p role="alert">
                    Allocate up to 100 lines and {money(1e12)} per instruction.
                    Apply any remaining balance separately.
                  </p>
                )}
                {!review && paymentInvalid && payment && (
                  <p role="alert">
                    Enter a positive payment up to {money(1e12)} with at most
                    two decimal places.
                  </p>
                )}
                <strong
                  hidden={review || !!invalid || overLimit || paymentInvalid}
                >
                  {note
                    ? "Credit " +
                      money(sum) +
                      " · Unused " +
                      money(Math.max(0, sum - Number(selected.outstanding)))
                    : "Applying " +
                      money(sum) +
                      " · Remaining " +
                      money(amount - sum)}
                </strong>
                <button disabled={cannotSubmit}>
                  Submit for settlement review
                </button>
              </form>
            )}
          </>
        )}
        {history.map((d: any) => (
          <article key={d.id + ":" + d.version} className="box stack">
            <strong>
              {d.number} · {d.reference} · {d.state}
            </strong>
            <span>
              {d.debtor} · {money(d.amountPaise)} · {stamp(d.created)} ·{" "}
              {d.maker}
            </span>
            <small>
              {d.reason} · {d.proof ?? d.source}
            </small>
            {d.lines.map((l: any) => (
              <span key={l.skuId}>
                {d.invoice} · {l.skuId} credit {money(l.amountPaise)}
              </span>
            ))}
            {d.kind === "RECEIPT" && d.principalPaise < d.amountPaise && (
              <strong>
                Principal reversed {money(d.amountPaise - d.principalPaise)} ·
                Remaining {money(d.principalPaise)}
              </strong>
            )}
            {d.allocations.map((s: any) => (
              <span key={s.invoiceId}>
                Originally against {s.reference} · {money(s.amountPaise)}
              </span>
            ))}
            {d.state === "POSTED" && (
              <>
                {d.kind !== "APPLY" && (
                  <strong>Unused {money(d.remainingPaise)}</strong>
                )}
                {loaded && !locked && !busy && (
                  <PrintLink
                    className="button"
                    href={
                      "/api/v1/customer-settlements/" + d.id + "/document.xlsx"
                    }
                  >
                    Download {d.reference}
                  </PrintLink>
                )}
              </>
            )}
            {d.reviewer && (
              <small>
                {d.reviewer} · {stamp(d.posted)} · {d.decision}
              </small>
            )}
            {d.state === "PENDING" && (
              <>
                <small>
                  Unapplied at issue{" "}
                  {money(
                    d.amountPaise -
                      d.allocations.reduce(
                        (n: number, x: any) => n + x.amountPaise,
                        0,
                      ),
                  )}
                </small>
                {user !== d.maker && (
                  <form onKeyDown={requireExplicitAction}
                    className="stack"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const reason = new FormData(e.currentTarget).get(
                          "reason",
                        ),
                        approve =
                          (
                            e.nativeEvent as SubmitEvent
                          ).submitter?.getAttribute("value") === "approve";
                      submit(() => ({
                        op: "reviewSettlement",
                        id: d.id,
                        version: d.version,
                        body: { reason, approve },
                      }));
                    }}
                  >
                    <label>
                      Settlement decision evidence
                      <input required minLength={3} name="reason" />
                    </label>
                    <button value="approve">Verify and post settlement</button>
                    <button value="reject" className="light">
                      Reject settlement
                    </button>
                  </form>
                )}
              </>
            )}
          </article>
        ))}
      </fieldset>
    </details>
  );
}
