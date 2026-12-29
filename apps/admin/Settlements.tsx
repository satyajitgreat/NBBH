import { requireExplicitAction } from "./explicitAction";
import {PrintLink} from "./PrintLanguage";
import React, { useState, useEffect } from "react";
import { call } from "../../packages/api-client";
import { explain, money, paise, stamp, useTask } from "../../packages/ui/shared";

import { useFinanceCommand } from "./useFinanceCommand";
import { CustomerActions } from "./CustomerActions";
export function Settlements({
  user,
  invoices,
  reload,
}: {
  user: string;
  invoices: any[];
  reload: () => Promise<void>;
}) {
  const send = useFinanceCommand();
  const [desk, setDesk] = useState<any>({ items: [], parties: [] });
  const [party, setParty] = useState(""),
    [mode, setMode] = useState("RECEIPT"),
    [target, setTarget] = useState("");
  const { run, busy, alert } = useTask();
  const [actions, setActions] = useState<any>({ items: [], eligible: [] });
  const [unavailable, block] = useState(true);
  const [refreshError, report] = useState("");
  const [snapshot, snapshotFor] = useState<any[]>();
  // Every successful parent reload supplies a fresh invoice array. Let only
  // that revision fetch and enable its corresponding settlement documents.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    block(true);
    report("");
    Promise.all([
      call("settlementDesk", {signal}),
      call("customerActions", {signal}),
    ]).then(([docs, changes]) => {
      if (signal.aborted) return;
      setDesk(docs);
      setActions(changes);
      snapshotFor(invoices);
      block(false);
    }).catch(error => {
      if (!signal.aborted) report(explain(error));
    });
    return () => controller.abort();
  }, [invoices]);
  const sync = async () => {
    block(true);
    await reload();
  };
  const history = desk.items.filter((x: any) => !party || x.debtor === party);
  const sources = history.filter((d: any) => d.remainingPaise > 0);
  const disputed = new Set(invoices.filter(t => t.dispute).map(t => t.reference));
  const bills = invoices.filter((t) => t.debtor === party && t.confirmed_by && !t.dispute);
  const note = mode === "NOTE",
    apply = mode === "APPLY";
  const selected = (note ? bills : sources).find((r: any) => r.id === target);
  const rows = note
    ? (selected?.lines ?? [])
    : bills.filter((t) => Number(t.outstanding) > 0);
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
  const [values, setValues] = useState<Record<string, string>>({});
  const reset = () => {
    setValues({});
    setTarget("");
  };
  const amount = apply
    ? (selected?.remainingPaise ?? 0)
    : Math.round(Number(values.amount || 0) * 100);
  const sum = rows.reduce(
    (n: number, r: any) =>
      n + Math.round(Number(values[r.skuId ?? r.id] || 0) * 100),
    0,
  );
  const stale = !note && Object.keys(values).some(key =>
    key !== "amount" && Number(values[key]) > 0 && !rows.some((r: any) => r.id === key));
  const balance = (kind: string) =>
    sources
      .filter((x: any) => x.kind === kind)
      .reduce((n: number, x: any) => n + x.remainingPaise, 0);
  return (
    <details className="box">
      <summary data-guide="settlementDesk">Customer receipts and credit notes</summary>
      <fieldset className="stack" disabled={busy}>
        <button className="light" onClick={() => run(sync)}>
          Refresh customer balances
        </button>
        {alert}
        {refreshError && <><p role="alert">{refreshError}</p><p>Refresh customer balances before continuing.</p></>}
        <fieldset disabled={unavailable || snapshot !== invoices} className="stack">
        <label>
          Settlement account
          <select
            value={party}
            onChange={(e) => {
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
        {invoices.filter(t => t.debtor === party && t.dispute).map(t =>
          <small key={t.id}>Invoice {t.reference} is on hold for dispute {t.dispute}. Resolve the dispute before applying funds, credits or returns.</small>
        )}
        <CustomerActions
          key={party}
          desk={actions}
          user={user}
          party={party}
          bills={bills}
          documents={history}
          sync={sync}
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
                  value={target}
                  onChange={(e) => {
                    setTarget(e.target.value);
                    setValues({});
                  }}
                >
                  <option value="">Choose a document</option>
                  {(note ? bills : sources).map((x: any) => (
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
            {(!(apply || note) || selected) && (
              <form onKeyDown={requireExplicitAction}
                key={JSON.stringify([party, mode, target, selected?.version])}
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (stale) return;
                  const f = e.currentTarget,
                    fields = Object.fromEntries(new FormData(f));
                  run(async () => {
                    const parts = rows
                      .map((x: any) => ({
                        ...(note ? { skuId: x.skuId } : { invoiceId: x.id }),
                        amountPaise: paise(values[x.skuId ?? x.id] || "0"),
                      }))
                      .filter((x: any) => x.amountPaise > 0);
                    const body = note
                      ? { ...fields, lines: parts }
                      : apply
                        ? { ...fields, allocations: parts }
                        : {
                            ...fields,
                            amountPaise: paise(values.amount),
                            debtor: party,
                            allocations: parts,
                          };
                    await send(
                      note
                        ? "customerCreditNote"
                        : apply
                          ? "applyCustomerBalance"
                          : "customerReceipt",
                      { id: selected?.id, version: selected?.version, body },
                    );
                    f.reset();
                    reset();
                    await sync();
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
                      value={values.amount ?? ""}
                      onChange={(e) =>
                        setValues({ ...values, amount: e.target.value })
                      }
                    />
                  </label>
                )}
                <small>
                  {note
                    ? "Enter the commercial adjustment for each title. Excess becomes a customer credit. No stock or cash moves."
                    : "Enter the amount against each invoice. Leave unused lines blank. Any remaining funds stay on this account."}
                </small>
                {rows.map((x: any) => {
                  const key = note ? x.skuId : x.id;
                  return (
                    <label key={key}>
                      {note ? "Credit " + key : "Apply to " + x.reference} (INR)
                      ·{" "}
                      {note
                        ? "Available credit " + money(creditLimit(x))
                        : "Due " + money(Number(x.outstanding))}
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        max={
                          (note
                            ? creditLimit(x)
                            : Number(x.outstanding)) / 100
                        }
                        value={values[key] ?? ""}
                        onChange={(e) =>
                          setValues({ ...values, [key]: e.target.value })
                        }
                      />
                    </label>
                  );
                })}
                <strong>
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
                {stale && <p role="alert">A selected invoice is no longer available.
                  <button type="button" onClick={reset}>Clear draft allocations</button>
                </p>}
                <button
                  disabled={stale || (note ? !sum : sum > amount || (apply && !sum))}
                >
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
            {d.kind==="RECEIPT"&&d.principalPaise<d.amountPaise&&<strong>
              Principal reversed {money(d.amountPaise-d.principalPaise)} · Remaining {money(d.principalPaise)}
            </strong>}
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
                <PrintLink
                  className="button"
                  href={
                    "/api/v1/customer-settlements/" + d.id + "/document.xlsx"
                  }
                >
                  Download {d.reference}
                </PrintLink>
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
                      const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                      if (decision !== "approve" && decision !== "reject") return;
                      const approve = decision === "approve";
                      const reason = new FormData(e.currentTarget).get("reason");
                      run(async () => {
                        if (approve && (disputed.has(d.invoice) || d.allocations.some((x: any) => disputed.has(x.reference))))
                          throw Error("Resolve the invoice dispute before posting this settlement.");
                        await send("reviewSettlement", {
                          id: d.id,
                          version: d.version,
                          body: { reason, approve },
                        });
                        await sync();
                      });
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
      </fieldset>
    </details>
  );
}
