import { requireExplicitAction, resetVerification } from "./explicitAction";
import React, { useEffect, useState } from "react";
import { call } from "../../packages/api-client/browser";
import { money, stamp, paise } from "../../packages/ui/shared";
import { useDeskPosting } from "./useDeskPosting";

type Unit = "inr" | "paise";
const maxPaise = 1e12;

function parseAmount(input: string, unit: Unit) {
  if (!input) return;
  try {
    if (unit === "inr") return paise(input);
    if (/^\d+$/.test(input) && Number.isSafeInteger(Number(input)))
      return Number(input);
  } catch {
    // Invalid precision or unsafe integer. Keep the typed value for correction.
  }
}

type Purchase = {
  reference: string;
  publisher: string;
  invoice: string;
  balancePaise: number;
  billedPaise: number;
  paidPaise: number;
  creditedPaise: number;
  returnPending: boolean;
};
type Advance = Pick<Purchase, "publisher" | "reference" | "balancePaise"> & {
  amountPaise: number;
};
type Entry = {
  id: string;
  version: number;
  kind: "PAYMENT" | "ADVANCE" | "ALLOCATE";
  publisher: string;
  reference: string;
  amountPaise: number;
  proposer: string;
  reason: string;
  state: "PENDING" | "DECLINED" | "POSTED";
  purchaseReference: string | null;
  advanceReference: string | null;
  paymentInvoice: string | null;
  documentSource: string | null;
  created: string;
  reviewer: string | null;
  decision: string | null;
};
type Ledger = {
  page: number;
  hasMore: boolean;
  entries: Entry[];
  orders: Purchase[];
  advances: Advance[];
};

export function Suppliers({ user }: { user: string }) {
  const [data, set] = useState<Ledger>(),
    [kind, choose] = useState("ADVANCE"),
    [order, select] = useState("");
  const [advance, setAdvance] = useState("");
  const [input, setInput] = useState("");
  const [unit, setUnit] = useState<Unit>("inr");
  const {
    run,
    busy,
    feedback,
    locked,
    pending,
    submit: send,
    refresh,
  } = useDeskPosting("ledger");
  const [active, setActive] = useState({ q: "", scope: "all" });
  const [q, search] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  async function reload(page = 1, criteria = active, reportChange = true) {
    const result = await call("supplierDesk", {
      query: { ...criteria, page: String(page) },
    });
    set(result);
    setActive(criteria);
    if (selected) {
      const next = (result as Ledger).orders.find(item => item.reference === order);
      if (!next || next.invoice !== selected.invoice ||
          next.balancePaise !== selected.balancePaise || next.returnPending) {
        select("");
        setAdvance("");
        setInput("");
        if (reportChange) throw Error("Invoice or balance changed. Check the bank evidence and select the purchase again.");
      }
    }
  }
  function clear() {
    search("");
    setOpenOnly(false);
    return reload(1, { q: "", scope: "all" }, false);
  }
  useEffect(() => {
    run(reload);
  }, []);
  const selected = data?.orders.find(
    (item) =>
      item.reference === order && item.balancePaise > 0 && !item.returnPending,
  );
  const source = data?.advances.find(
    (item) =>
      item.reference === advance &&
      item.publisher === selected?.publisher &&
      item.balancePaise > 0,
  );
  const limit = Math.min(
    maxPaise,
    selected?.balancePaise ?? maxPaise,
    kind === "ALLOCATE" ? (source?.balancePaise ?? maxPaise) : maxPaise,
  );
  const amount = parseAmount(input, unit);
  const valid = amount !== undefined && amount > 0 && amount <= limit;
  const incomplete =
    (kind !== "ADVANCE" && !selected) || (kind === "ALLOCATE" && !source);

  function changeUnit(next: Unit) {
    if (input && amount === undefined) return;
    if (amount !== undefined)
      setInput(
        next === "paise"
          ? String(amount)
          : Math.floor(amount / 100) +
              "." +
              String(amount % 100).padStart(2, "0"),
      );
    setUnit(next);
  }
  function resetEntry() {
    select("");
    setAdvance("");
    setInput("");
    setUnit("inr");
    choose("ADVANCE");
  }
  function submit(e: React.FormEvent<HTMLFormElement>, entry?: Entry) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = new FormData(form);
    send(() => {
      if (entry) {
        const approve = fields.get("approve") === "yes";
        const verified = fields.has("verified");
        if (approve && !verified)
          throw Error(
            "Check the source evidence and current balances before approval.",
          );
        if (
          approve &&
          !confirm(
            "Record " +
              money(entry.amountPaise) +
              " for " +
              entry.publisher +
              " against " +
              entry.reference +
              "?",
          )
        )
          return;
        return {
          op: "supplierDecision",
          id: entry.id,
          version: entry.version,
          body: { approve, verified, reason: fields.get("reason") },
          saved: () => form.reset(),
          read: () => reload(1, active, false),
        };
      }
      if (!valid || incomplete)
        throw Error(
          "Check the supplier, amount and available balance before submitting.",
        );
      return {
        op: "supplierEntry",
        body: {
          ...Object.fromEntries(fields),
          amountPaise: amount,
          ...(kind === "PAYMENT" ? { expectedInvoice: selected?.invoice } : {}),
        },
        saved: () => {
          form.reset();
          resetEntry();
        },
        read: clear,
        rejected: async (code) => {
          if (code !== "INVOICE_LIST_CHANGED") return;
          select("");
          setAdvance("");
          await reload(1, active, false);
          throw Error(
            "The invoice list changed. Check the bank evidence and select the purchase again.",
          );
        },
      };
    });
  }
  return (
    <fieldset className="stack" disabled={busy}>
      <div className="row">
        <h2>Supplier ledger</h2>
        <button disabled={pending} onClick={() => refresh(reload)}>
          Refresh
        </button>
      </div>
      <p>
        Record completed bank transactions or apply a verified advance. No money
        is sent. A separate administrator must verify the evidence.
      </p>
      {feedback}
      {data && (
        <fieldset className="stack" disabled={locked}>
          <form onKeyDown={requireExplicitAction} className="box stack" onSubmit={(e) => submit(e)}>
            <label>
              Entry type
              <select
                name="kind"
                value={kind}
                onChange={(e) => {
                  choose(e.target.value);
                  select("");
                  setAdvance("");
                  setInput("");
                }}
              >
                <option value="ADVANCE">Publisher advance</option>
                <option value="PAYMENT">Invoice payment</option>
                <option value="ALLOCATE">Apply advance to invoice</option>
              </select>
            </label>
            {kind === "ADVANCE" ? (
              <label>
                Publisher ID
                <input required name="publisher" />
              </label>
            ) : (
              <label>
                Matched purchase
                <select
                  required
                  name="purchaseReference"
                  value={selected?.reference ?? ""}
                  onChange={(e) => {
                    select(e.target.value);
                    setAdvance("");
                    setInput("");
                  }}
                >
                  <option value="">Choose purchase</option>
                  {data.orders
                    .filter((o) => o.balancePaise > 0 && !o.returnPending)
                    .map((o) => (
                      <option key={o.reference} value={o.reference}>
                        {o.publisher} · {o.reference} · {o.invoice} ·{" "}
                        {money(o.balancePaise)}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {kind === "ALLOCATE" && (
              <label>
                Available advance
                <select
                  key={order}
                  required
                  name="advanceReference"
                  value={source?.reference ?? ""}
                  onChange={(e) => {
                    setAdvance(e.target.value);
                    setInput("");
                  }}
                >
                  <option value="">Choose advance</option>
                  {data.advances
                    .filter(
                      (a) =>
                        a.publisher === selected?.publisher &&
                        a.balancePaise > 0,
                    )
                    .map((a) => (
                      <option value={a.reference} key={a.reference}>
                        {a.reference} · {money(a.balancePaise)}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label>
              {kind === "ALLOCATE"
                ? "Allocation reference"
                : "Bank transaction reference"}
              <input required name="reference" />
            </label>
            <label>
              Amount unit
              <select
                value={unit}
                disabled={!!input && amount === undefined}
                onChange={(e) => changeUnit(e.target.value as Unit)}
              >
                <option value="inr">Rupees (₹)</option>
                <option value="paise">Paise</option>
              </select>
            </label>
            <label>
              {unit === "inr" ? "Amount in INR" : "Amount in paise"}
              <input
                type="text"
                inputMode={unit === "inr" ? "decimal" : "numeric"}
                maxLength={18}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                aria-describedby="supplier-amount-help"
                aria-invalid={!!input && !valid}
                required
              />
            </label>
            <small id="supplier-amount-help" role="status">
              {valid
                ? "Recording " +
                  money(amount) +
                  " · " +
                  amount.toLocaleString("en-IN") +
                  " paise"
                : amount !== undefined && amount > limit
                  ? "Enter no more than " + money(limit) + "."
                  : unit === "inr"
                    ? "Enter a positive rupee amount with up to two decimal places."
                    : "Enter a positive whole number of paise."}
            </small>
            <label>
              Evidence note
              <input name="reason" required minLength={3} maxLength={300} />
            </label>
            <button disabled={!valid || incomplete}>
              Submit supplier entry
            </button>
          </form>
          <h3>Matched invoices</h3>
          {data.orders.map((o) => (
            <section className="box stack" key={o.reference}>
              <b>
                {o.publisher} · {o.reference} · {o.invoice}
              </b>
              <span>
                Invoice {money(o.billedPaise)} · Credits{" "}
                {money(o.creditedPaise)} · Applied {money(o.paidPaise)}
              </span>
              {o.returnPending && (
                <p>Payments paused until the publisher return is settled.</p>
              )}
              <strong>
                {o.balancePaise < 0
                  ? "Credit due from publisher"
                  : "Outstanding"}{" "}
                {money(Math.abs(o.balancePaise))}
              </strong>
            </section>
          ))}
          <h3>Advances</h3>
          {data.advances.map((x) => (
            <p key={x.reference}>
              {x.publisher} · {x.reference} · {money(x.balancePaise)} available
              of {money(x.amountPaise)}
            </p>
          ))}
          <h3>Entries and approvals</h3>
          <form onKeyDown={requireExplicitAction}
            className="box stack"
            onSubmit={(e) => {
              e.preventDefault();
              run(() =>
                reload(1, { q: q.trim(), scope: openOnly ? "open" : "all" }),
              );
            }}
          >
            <label>
              Find a supplier entry
              <input
                type="search"
                maxLength={100}
                value={q}
                placeholder="Publisher, invoice or reference"
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <label className="actions">
              <input
                type="checkbox"
                checked={openOnly}
                onChange={(e) => setOpenOnly(e.target.checked)}
              />
              Pending approvals only
            </label>
            <div className="actions">
              <button>Search entries</button>
              <button
                type="button"
                className="light"
                onClick={() => run(clear)}
              >
                Clear search
              </button>
            </div>
          </form>
          <small role="status">
            {active.scope === "open" ? "Pending approvals" : "All entries"}
            {active.q && " matching “" + active.q + "”"} · Page {data.page}
            {" · "}Invoice and advance balances include all entries.
          </small>
          {(data.hasMore || data.page > 1) && (
            <div className="actions">
              <button
                disabled={data.page === 1}
                onClick={() => run(() => reload(data.page - 1))}
              >
                Previous entries
              </button>
              <button
                disabled={!data.hasMore}
                onClick={() => run(() => reload(data.page + 1))}
              >
                Next entries
              </button>
            </div>
          )}
          {!data.entries.length && <p>No supplier entries on this page.</p>}
          {data.entries.map((x) => (
            <section className="box stack" key={x.id + ":" + x.version}>
              <b>
                {x.reference} · {x.state}
              </b>
              <p>
                {x.kind} · {x.publisher} · {money(x.amountPaise)}{" "}
                {x.advanceReference} {x.purchaseReference}
              </p>
              {x.paymentInvoice && (
                <p>
                  Payment invoices · {x.paymentInvoice}
                  {x.documentSource === "MIGRATION" && (
                    <small>
                      {" "}
                      · Captured during upgrade. Verify against original
                      documents.
                    </small>
                  )}
                  {x.documentSource === "REVIEW" && (
                    <small> · Verified from an earlier bank review</small>
                  )}
                </p>
              )}
              <small>
                {stamp(x.created)} · {x.proposer} · {x.reason}
              </small>
              {x.reviewer && (
                <p>
                  {x.reviewer} · {x.decision}
                </p>
              )}
              {x.state === "PENDING" && x.proposer !== user && (
                <form onKeyDown={requireExplicitAction} className="stack"
                  onChange={(e) => {
                    const evidence = e.currentTarget.elements.namedItem("verified");
                    if (evidence instanceof HTMLInputElement && evidence !== e.nativeEvent.target)
                      evidence.checked = false;
                  }}
                  onSubmit={(e) => submit(e, x)}
                >
                  <label>
                    Decision
                    <select name="approve" required defaultValue="">
                      <option value="">Choose</option>
                      <option value="yes">Approve</option>
                      <option value="no">Decline</option>
                    </select>
                  </label>
                  <label className="actions">
                    <input type="checkbox" name="verified" />I checked the
                    source evidence and current balances
                  </label>
                  <label>
                    Review note
                    <input
                      name="reason"
                      minLength={3}
                      required
                      maxLength={300}
                    />
                  </label>
                  {x.kind !== "ALLOCATE" && (
                    <p>
                      Check the posted debit separately under Bank
                      reconciliation.
                    </p>
                  )}
                  <button>Record decision</button>
                </form>
              )}
            </section>
          ))}
        </fieldset>
      )}
    </fieldset>
  );
}
