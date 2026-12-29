import {
  previewSupplierDebits,
  supplierHeader as heading,
} from "../../packages/supplierStatement";
import React, { useEffect, useMemo, useState } from "react";
import { call } from "../../packages/api-client/browser";
import { useDeskPosting } from "./useDeskPosting";
import { money, stamp } from "../../packages/ui/shared";

type Payment = {
  reference: string;
  invoice: string | null;
  publisher: string;
  amountPaise: number;
};
type Debit = Payment & {
  id: string;
  version: number;
  statement: string;
  importer: string;
  valueDate: string;
  state: string;
  entryId: string | null;
  entryPublisher: string | null;
  entryInvoice: string | null;
  entryPaise: number | null;
  proposer: string | null;
  reviewer: string | null;
  approver: string | null;
  reviewed: string | null;
  reason: string | null;
  postedDate: string | null;
};
type Desk = {
  control: {
    statementPaise: number;
    bankPaise: number;
    matched: number;
    openDebits: number;
    openPayments: number;
    invalid: number;
  };
  lines: Debit[];
  unmatched: Payment[];
  page: number;
  paymentsPage: number;
  hasMore: boolean;
  morePayments: boolean;
};
const explanation: Record<string, string> = {
  NO_ENTRY: "No supplier transaction uses this reference.",
  NOT_BANK: "An advance allocation does not move money through Bank.",
  DECLINED: "The supplier transaction was declined.",
  PENDING: "Waiting for supplier payment approval.",
  PUBLISHER_MISMATCH: "The publisher IDs differ.",
  INVOICE_MISMATCH: "The invoice does not match the purchase.",
  AMOUNT_MISMATCH: "The bank and ERP amounts differ.",
  JOURNAL_MISMATCH: "Check the ledger posting with accounts.",
  READY: "Details agree. A second administrator must check the statement.",
  MATCHED: "Bank debit reconciled.",
  VOID: "Excluded from totals. The imported evidence is retained.",
};
export function BankReconciliation({ user }: { user: string }) {
  const [data, set] = useState<Desk>(),
    [filter, search] = useState(""),
    [notice, say] = useState(""),
    [csv, setCsv] = useState(""),
    [checked, confirmExtract] = useState(false);
  const preview = useMemo(
    () => (csv ? previewSupplierDebits(csv) : undefined),
    [csv],
  );
  const validExtract = !!preview && !preview.error;
  const { run, busy, locked, pending, submit, refresh, feedback } =
    useDeskPosting("bank");
  const [active, setActive] = useState({ q: "", scope: "open" });
  const load = async (page = 1, paymentsPage = 1, criteria = active) => {
    const result = await call("supplierBank", {
      query: {
        ...criteria,
        page: String(page),
        paymentsPage: String(paymentsPage),
      },
    });
    set(result);
    setActive(criteria);
  };
  useEffect(() => {
    run(load);
  }, []);
  function resetVerification(e: React.FormEvent<HTMLFormElement>) {
    const input = e.target;
    if (input instanceof HTMLInputElement && input.type === "checkbox") return;
    const form = e.currentTarget;
    for (const name of ["checked", "dateChecked"]) {
      const box = form.elements.namedItem(name);
      if (box instanceof HTMLInputElement) box.checked = false;
    }
  }
  function send(form: HTMLFormElement, d?: Debit) {
    if (locked || (!d && (!validExtract || !checked))) return;
    const fields = new FormData(form);
    const decision = fields.get("decision");
    const body = d
      ? {
          decision,
          checked: fields.has("checked"),
          reason: fields.get("reason"),
          ...(decision === "MATCH"
            ? { entryId: d.entryId, dateChecked: fields.has("dateChecked") }
            : { entryId: null }),
        }
      : {
          reference: fields.get("reference"),
          csv,
          reason: fields.get("reason"),
          checked: fields.has("checked"),
        };
    say("");
    const criteria = d ? active : { q: "", scope: "open" };
    submit(() => ({
      op: d ? "reviewBankDebit" : "importSupplierStatement",
      body,
      id: d?.id,
      version: d?.version,
      saved: (result) => {
        form.reset();
        if (!d) {
          setCsv("");
          confirmExtract(false);
          changeScope(false);
          search("");
        }
        say(
          d
            ? d.reference + " · " + result.state
            : "Imported " +
                result.count +
                (result.count === 1 ? " debit" : " debits") +
                " totalling " +
                money(result.amountPaise) +
                ". Review each line separately.",
        );
      },
      read: () => load(1, 1, criteria),
    }));
  }
  const showAll = active.scope === "all";
  const c = data?.control;
  const closed =
    c &&
    c.openDebits === 0 &&
    c.openPayments === 0 &&
    c.invalid === 0 &&
    c.statementPaise === c.bankPaise;
  const filtered = data?.lines;
  const changeScope = (all: boolean) => {
    run(() =>
      load(1, data?.paymentsPage ?? 1, {
        q: filter.trim(),
        scope: all ? "all" : "open",
      }),
    );
  };
  return (
    <fieldset disabled={busy} className="stack">
      <div className="row">
        <h2>Bank reconciliation</h2>
        <button
          className="light"
          disabled={pending}
          onClick={() => refresh(load)}
        >
          Refresh bank records
        </button>
      </div>
      <p>
        Compare INR supplier debits with approved payments and advances.
        Matching records evidence only. No funds are sent and no new journal is
        posted.
      </p>
      {feedback}
      {notice && (
        <p role="status" className="status">
          {notice}
        </p>
      )}
      {c && (
        <fieldset className="stack" disabled={locked}>
          <section className="box stack">
            <div className="row">
              <h3>Supplier bank control</h3>
              <b className={closed ? "status" : "note"}>
                {closed && !c.matched && !c.openDebits && !c.openPayments
                  ? "No activity"
                  : closed
                    ? "Reconciled"
                    : "Review required"}
              </b>
            </div>
            <div className="tiles">
              <div>
                Statement debits
                <div className="bill">{money(c.statementPaise)}</div>
              </div>
              <div>
                Bank credits in ERP
                <div className="bill">{money(c.bankPaise)}</div>
              </div>
              <div>
                Difference
                <div className="bill">
                  {money(c.statementPaise - c.bankPaise)}
                </div>
              </div>
            </div>
            <p>
              {c.matched} matched · {c.openDebits} open statement{" "}
              {c.openDebits === 1 ? "line" : "lines"} · {c.openPayments}{" "}
              unmatched ERP {c.openPayments === 1 ? "payment" : "payments"}
            </p>
            {c.invalid > 0 && (
              <p role="alert" className="error">
                Inconsistent bank evidence. Ask accounts to check the journal
                before closing.
              </p>
            )}
          </section>
          <details className="box">
            <summary>Import statement debits</summary>
            <form
              onChange={(event) => {
                if (!(
                  event.target instanceof HTMLInputElement &&
                  event.target.name === "checked"
                ))
                  confirmExtract(false);
              }}
              onSubmit={(e) => {
                e.preventDefault();
                send(e.currentTarget);
              }}
            >
              <p>
                Use one row per supplier debit. Include only the seven columns
                below. Do not include account numbers, passwords or personal
                details.
              </p>
              <code style={{ overflowWrap: "anywhere" }}>{heading}</code>
              <small>
                Use YYYY-MM-DD in India time, a unique transaction reference,
                publisher ID, DEBIT, integer paise, INR and the matched invoice.
                For advances leave the invoice blank. Quote invoice lists
                containing commas. Up to 200 rows per import.
              </small>
              <label>
                Statement reference
                <input
                  name="reference"
                  required
                  maxLength={100}
                  pattern="[a-zA-Z0-9_.\-]+"
                />
              </label>
              <label>
                Choose a CSV file
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => {
                    const input = e.currentTarget,
                      file = input.files?.[0];
                    input.value = "";
                    setCsv("");
                    if (file)
                      run(async () => {
                        if (file.size > 240000)
                          throw Error("Choose a CSV smaller than 240 KB.");
                        setCsv(await file.text());
                      });
                  }}
                />
              </label>
              <label>
                Statement CSV
                <textarea
                  rows={5}
                  value={csv}
                  onChange={(e) => setCsv(e.target.value)}
                  maxLength={240000}
                  placeholder={heading}
                  required
                />
              </label>
              <label>
                Import evidence
                <input name="reason" required minLength={3} maxLength={300} />
              </label>
              {preview &&
                (preview.error ? (
                  <p role="alert" className="error">
                    {preview.error}
                  </p>
                ) : (
                  <p role="status" className="note">
                    {preview.count} {preview.count === 1 ? "debit" : "debits"} ·{" "}
                    {money(preview.total)} · {preview.period} IST
                  </p>
                ))}
              <label className="actions">
                <input
                  type="checkbox"
                  name="checked"
                  required
                  checked={checked}
                  disabled={!validExtract}
                  onChange={(event) => confirmExtract(event.target.checked)}
                />
                I checked this extract and total against the source statement.
              </label>
              <button disabled={!validExtract || !checked}>
                Import bank debits
              </button>
            </form>
          </details>
          {data && (data.unmatched.length > 0 || data.paymentsPage > 1) && (
            <details className="box">
              <summary>Unmatched ERP payments ({c.openPayments})</summary>
              {data.unmatched.map((x) => (
                <p className="line" key={x.reference}>
                  {x.reference} · {x.publisher} · {x.invoice || "Advance"} ·{" "}
                  {money(x.amountPaise)}
                </p>
              ))}
              {(data.morePayments || data.paymentsPage > 1) && (
                <div className="actions">
                  <button
                    className="soft"
                    disabled={data.paymentsPage === 1}
                    onClick={() =>
                      run(() => load(data.page, data.paymentsPage - 1))
                    }
                  >
                    Previous payments
                  </button>
                  <span>Page {data.paymentsPage}</span>
                  <button
                    className="soft"
                    disabled={!data.morePayments}
                    onClick={() =>
                      run(() => load(data.page, data.paymentsPage + 1))
                    }
                  >
                    Next payments
                  </button>
                </div>
              )}
            </details>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              changeScope(showAll);
            }}
          >
            <label>
              Find a statement line
              <input
                type="search"
                maxLength={100}
                value={filter}
                onChange={(e) => search(e.target.value)}
                placeholder="Reference, publisher, invoice or status"
              />
            </label>
            <div className="actions">
              <button type="submit">Search statements</button>
              <button
                type="button"
                className="light"
                onClick={() => {
                  search("");
                  run(() => load(1, 1, { q: "", scope: "open" }));
                }}
              >
                Clear search
              </button>
              <label className="actions">
                <input
                  type="checkbox"
                  checked={showAll}
                  onChange={(e) => changeScope(e.target.checked)}
                />
                Include reviewed lines
              </label>
            </div>
          </form>
          {active.q && (
            <small>
              Showing results for “{active.q}” · Totals above include every
              statement.
            </small>
          )}
          {data && (data.hasMore || data.page > 1) && (
            <div className="actions">
              <button
                className="soft"
                disabled={data.page === 1}
                onClick={() =>
                  run(() => load(data.page - 1, data.paymentsPage))
                }
              >
                Previous lines
              </button>
              <span>Page {data.page}</span>
              <button
                className="soft"
                disabled={!data.hasMore}
                onClick={() =>
                  run(() => load(data.page + 1, data.paymentsPage))
                }
              >
                Next lines
              </button>
            </div>
          )}
          {!filtered?.length && (
            <p>
              {active.q
                ? "No statement lines match this search."
                : active.scope === "all"
                  ? "No statements imported."
                  : "No open lines to review."}
            </p>
          )}
          {filtered?.map((d) => {
            const differentDate =
              d.state === "READY" && d.postedDate !== d.valueDate;
            const canMatch = d.state === "READY" && user !== d.proposer;
            return (
              <section
                className="box stack"
                key={JSON.stringify([
                  d.id,
                  d.version,
                  d.state,
                  d.entryId,
                  d.postedDate,
                  d.entryPaise,
                  d.entryInvoice,
                  d.entryPublisher,
                ])}
              >
                <div className="row">
                  <h3>{d.reference}</h3>
                  <span className="status">{d.state.replaceAll("_", " ")}</span>
                </div>
                <small>
                  {d.statement} · Imported by {d.importer}
                </small>
                <div className="line">
                  <b>Statement · {money(d.amountPaise)}</b>
                  <p>
                    {d.valueDate} · {d.publisher} · {d.invoice || "Advance"}
                  </p>
                </div>
                {d.entryId && (
                  <div className="line">
                    <b>ERP · {money(d.entryPaise ?? undefined)}</b>
                    <p>
                      {d.postedDate || "No bank posting"} · {d.entryPublisher} ·{" "}
                      {d.entryInvoice || "Advance"}
                    </p>
                    <small>
                      Submitted by {d.proposer} ·{" "}
                      {d.approver
                        ? "Reviewed by " + d.approver
                        : "Awaiting payment review"}
                    </small>
                  </div>
                )}
                <p>
                  {explanation[d.state] ||
                    "Investigate this line before closing."}
                </p>
                {d.reviewer ? (
                  <small>
                    {d.reviewer} · {stamp(d.reviewed ?? "")} · {d.reason}
                  </small>
                ) : d.importer === user ? (
                  <p className="note">
                    A different administrator must review your import.
                  </p>
                ) : (
                  <form
                    onChange={(event) => {
                      if (
                        event.target instanceof HTMLInputElement &&
                        event.target.name === "checked"
                      )
                        return;
                      const attestation =
                        event.currentTarget.elements.namedItem("checked");
                      if (attestation instanceof HTMLInputElement)
                        attestation.checked = false;
                    }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      send(e.currentTarget, d);
                    }}
                  >
                    {d.proposer === user && (
                      <p className="note">
                        A different administrator must match the payment you
                        entered.
                      </p>
                    )}
                    <label>
                      Bank decision
                      <select name="decision" required defaultValue="">
                        <option value="">Choose a decision</option>
                        {canMatch && (
                          <option value="MATCH">Match approved posting</option>
                        )}
                        <option value="VOID">
                          Void incorrect statement line
                        </option>
                      </select>
                    </label>
                    {differentDate && (
                      <label className="actions">
                        <input type="checkbox" name="dateChecked" />I verified
                        why the statement and posting dates differ.
                      </label>
                    )}
                    <label>
                      Bank review note
                      <input
                        name="reason"
                        minLength={3}
                        maxLength={300}
                        required
                      />
                    </label>
                    <label className="actions">
                      <input type="checkbox" name="checked" required />I
                      verified the source, amount and decision. The review is
                      permanent.
                    </label>
                    <button>Record bank review</button>
                  </form>
                )}
              </section>
            );
          })}
        </fieldset>
      )}
    </fieldset>
  );
}
