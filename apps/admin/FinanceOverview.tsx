import React, { useState } from "react";
import { money, stamp } from "../../packages/ui/shared";
type FinanceReport = {
  salesPaise: number;
  cardPaise: number;
  cashPaise: number;
  costPaise: number;
  reservedPickupPaise: number;
  physical: {
    attempts: number;
    originals: number;
    rejections: number;
    inTransit: number;
    acknowledged: number;
    verified: number;
    replacementsReceived: number;
    awaitingReturn: number;
    awaitingReplacement: number;
    quarantined: number;
    missing: number;
    inspecting: number;
    publisherCases: number;
    cartons: number;
    unchecked: number;
    openCartons: number;
    openCopies: number;
    toPlace: number;
    consistentCounts: boolean;
    handoverComplete: boolean;
    returnsClear: boolean;
    dockClear: boolean;
  };
  bank: {
    statementPaise: number;
    bankPaise: number;
    matched: number;
    openDebits: number;
    openPayments: number;
    invalid: number;
  };
  supplier: { payablePaise: number; creditPaise: number; advancePaise: number };
  counts: {
    id: string;
    loc: string;
    cashier: string;
    closed: string | null;
    counted: number;
    shortage: number;
    latest?: number;
    attempt?: number;
    discrepancy?: boolean;
    status?: "OPEN" | "INVESTIGATING" | "REVIEW" | "READY" | "SIGNED";
  }[];
  items: {
    invoiceNumber: string;
    locationId: string;
    postedAt: string;
    totalPaise: number;
    separatePickup: string | null;
  }[];
  serverTime: string;
};
function PhysicalControls({
  data: p,
  navigate,
}: {
  data: FinanceReport["physical"];
  navigate: (name: string) => void;
}) {
  const receiving = p.inTransit + p.awaitingReturn + p.awaitingReplacement;
  return (
    <article className="box stack">
      <div className="row">
        <h3>School deliveries and stock</h3>
        <button className="soft" onClick={() => navigate("Live workflow")}>
          View workflow
        </button>
      </div>
      <small>
        All locations since the first dispatch. Each replacement fulfils an
        existing set. Later stock transfers between sites are excluded from
        school totals.
      </small>
      {!p.consistentCounts && (
        <p role="alert" className="error">
          Dispatch and receipt counts disagree. Check the transfer history
          before closing.
        </p>
      )}
      <div className="line stack">
        <div className="row">
          <b>School handover</b>
          <span className={p.handoverComplete ? "status" : "note"}>
            {!p.attempts
              ? "No dispatches"
              : p.handoverComplete
                ? "Acknowledged"
                : "Review required"}
          </span>
        </div>
        <strong>
          {p.acknowledged} of {p.originals} dispatched sets acknowledged ·{" "}
          {p.verified} seals verified
        </strong>
        <small>
          {p.attempts} dispatch attempts · {p.rejections} rejected ·{" "}
          {p.replacementsReceived} replacements received
        </small>
        {!!receiving && (
          <p>
            {p.inTransit} in transit · {p.awaitingReturn} awaiting return ·{" "}
            {p.awaitingReplacement} awaiting replacement dispatch
          </p>
        )}
        {p.verified !== p.acknowledged && (
          <p className="note">
            Check seal evidence for {p.acknowledged - p.verified} receipts in
            Transfer history.
          </p>
        )}
        <div className="row">
          <button
            className="light"
            onClick={() => navigate("School receiving")}
          >
            Receipts by school and class
          </button>
          <button
            className="light"
            onClick={() => navigate("Delivery exceptions")}
          >
            Review rejections
          </button>
        </div>
      </div>
      <div className="line stack">
        <div className="row">
          <b>Returned books</b>
          <span className={p.returnsClear ? "status" : "note"}>
            {p.returnsClear ? "No open returns" : "Review required"}
          </span>
        </div>
        <small>
          {p.quarantined} in quarantine · {p.missing} missing · {p.inspecting}{" "}
          awaiting inspection decisions · {p.publisherCases} open publisher
          cases linked to returns
        </small>
        <div className="row">
          <button
            className="light"
            onClick={() => navigate("Return inspection")}
          >
            Review returned books
          </button>
        </div>
      </div>
      <div className="line stack">
        <div className="row">
          <b>Incoming cartons</b>
          <span className={p.dockClear ? "status" : "note"}>
            {!p.cartons
              ? "No cartons"
              : p.dockClear
                ? "Dock clear"
                : "Review required"}
          </span>
        </div>
        <small>
          {p.cartons - p.unchecked} of {p.cartons} checked · {p.toPlace} copies
          awaiting placement
        </small>
        {p.openCartons > 0 && (
          <p className="note">
            {p.openCopies} {p.openCopies === 1 ? "copy" : "copies"} in{" "}
            {p.openCartons} {p.openCartons === 1 ? "carton" : "cartons"}{" "}
            awaiting review. Check the handback or recount evidence in Carton
            exceptions.
          </p>
        )}
        <div className="row">
          <button className="light" onClick={() => navigate("Carton sorting")}>
            Review incoming cartons
          </button>
        </div>
      </div>
    </article>
  );
}
export function FinanceOverview({
  report: r,
  navigate,
}: {
  report: FinanceReport;
  navigate: (name: string) => void;
}) {
  const [query, setQuery] = useState(""),
    [limit, setLimit] = useState(25),
    [showAll, setAll] = useState(false);
  const { bank, supplier } = r;
  const delta = bank.statementPaise - bank.bankPaise;
  const balanced =
    !delta && !bank.invalid && !bank.openPayments && !bank.openDebits;
  // A first-count difference stays on the audit trail even after a
  // corrected recount. Balance and independent sign-off are separate.
  const counts = r.counts.map((row) => ({
    ...row,
    difference: row.latest == null ? null : row.counted + row.shortage - row.latest,
  }));
  const unavailable = counts.some((row) => row.difference === null);
  const variance = counts.filter((row) => row.difference !== 0);
  const balancedDrawers = counts.filter((row) => row.difference === 0);
  const unsigned = counts.filter((row) => row.status !== "SIGNED");
  const reviewLabel = {
    OPEN: "Investigation needed",
    INVESTIGATING: "Under investigation",
    REVIEW: "Findings awaiting review",
    READY: "Awaiting sign-off",
    SIGNED: "Signed off",
  };
  const invoices = r.items.filter((x) =>
    [x.invoiceNumber, x.locationId, x.separatePickup]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const numbers = [
    ["Net sales", r.salesPaise],
    ["Cost of sales", r.costPaise],
    ["Cash movement", r.cashPaise],
    ["Card receipts", r.cardPaise],
  ] as const;
  return (
    <section className="moneyDesk stack">
      <small>
        All locations · Cumulative activity through {stamp(r.serverTime)}
      </small>
      <div className="moneyFigures">
        {numbers.map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{money(value)}</strong>
          </div>
        ))}
      </div>
      <div className="moneyColumns">
        <article className="box stack">
          <div className="row">
            <h3>Supplier accounts</h3>
          </div>
          <div className="statementAmount">
            <small>Outstanding payable</small>
            <strong>{money(supplier.payablePaise)}</strong>
          </div>
          <div>
            <div className="row line">
              <span>Credit owed to NBBH</span>
              <b>{money(supplier.creditPaise)}</b>
            </div>
            <div className="row line">
              <span>Unused advances</span>
              <b>{money(supplier.advancePaise)}</b>
            </div>
          </div>
          <small>Includes opening balances, purchase orders and direct routed supplies. Unused advances are shown separately.</small>
          <button className="soft" onClick={() => navigate("Supplier ledger")}>
            View supplier balances
          </button>
          <div className="actions">
            <button className="light" onClick={() => navigate("Administration")}>Opening balances</button>
            <button className="light" onClick={() => navigate("Trade")}>Routed supplies</button>
          </div>
        </article>
        <article className="box stack">
          <div className="row">
            <h3>Bank statement</h3>
            <span className={balanced ? "status" : "note"}>
              {!balanced
                ? "Review required"
                : bank.matched
                  ? "Reconciled"
                  : "No activity"}
            </span>
          </div>
          <div className="statementAmount">
            <small>Supplier debit difference</small>
            <strong>{money(delta)}</strong>
          </div>
          <div>
            <div className="row line">
              <span>Unmatched payments</span>
              <b>{bank.openPayments}</b>
            </div>
            <div className="row line">
              <span>Open statement lines</span>
              <b>{bank.openDebits}</b>
            </div>
            {bank.invalid > 0 && (
              <p className="error" role="alert">
                {bank.invalid} inconsistent bank records
              </p>
            )}
          </div>
          <button
            className="soft"
            onClick={() => navigate("Bank reconciliation")}
          >
            Review bank evidence
          </button>
        </article>
      </div>
      {r.physical ? (
        <PhysicalControls data={r.physical} navigate={navigate} />
      ) : (
        <p className="note">
          Delivery and dock status unavailable. Refresh before closing.
        </p>
      )}
      <div className="row box">
        <div>
          <h3>Reserved for pickup</h3>
          <small>Paid counter orders still awaiting collection</small>
        </div>
        <strong className="bill">{money(r.reservedPickupPaise)}</strong>
        <button className="light" onClick={() => navigate("Pickup review")}>
          Review collections
        </button>
      </div>
      <div className="box stack">
        <div className="row">
          <h3>Cash drawer counts</h3>
          <b className={variance.length ? "note" : "status"}>
            {unavailable
              ? "Latest counts unavailable. Refresh before closing."
              : variance.length + " of " + counts.length + " with a current difference"}
          </b>
        </div>
        {!counts.length && <small>No completed counts.</small>}
        {!unavailable && unsigned.length > 0 && (
          <button className="light no-print" onClick={() => navigate("Cash custody")}>
            Review unsigned shifts ({unsigned.length})
          </button>
        )}
        {r.counts.length > 5 && (
          <label className="actions no-print">
            <input
              type="checkbox"
              checked={showAll}
              onChange={(e) => setAll(e.target.checked)}
            />
            Show every count
          </label>
        )}
        {(showAll
          ? counts
          : [...variance, ...balancedDrawers].slice(0, 5)
        ).map((x) => (
          <div className="line drawer" key={x.id}>
            <div>
              <b>
                {x.loc} · {x.cashier}
              </b>
              <small>{x.closed ? stamp(x.closed) : "Count submitted"}</small>
            </div>
            <div>
              <small>Expected</small>
              <b>{money(x.counted + x.shortage)}</b>
            </div>
            <div>
              <small>Latest count</small>
              <b>{money(x.latest)}</b>
              {(x.latest == null || (x.attempt ?? 0) > 1 || x.discrepancy) && (
                <small>First count {money(x.counted)}</small>
              )}
            </div>
            <div>
              <b className={x.difference === 0 ? "status" : "error"}>
                {x.difference == null
                  ? "Check custody"
                  : x.difference > 0
                    ? "Short " + money(x.difference)
                    : x.difference < 0
                      ? "Over " + money(-x.difference)
                      : "Balanced"}
              </b>
              <small>{x.status ? reviewLabel[x.status] : "Sign-off unavailable"}</small>
            </div>
          </div>
        ))}
      </div>
      <article className="box stack">
        <div className="row">
          <h3>Invoices</h3>
          <small>
            {invoices.length} of {r.items.length}
          </small>
        </div>
        <label className="no-print">
          Find an invoice
          <input
            type="search"
            placeholder="Invoice number, location or pickup status"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(25);
            }}
          />
        </label>
        {!invoices.length && (
          <p>{query ? "No matching invoices." : "No invoices yet."}</p>
        )}
        {invoices.slice(0, limit).map((x) => (
          <div className="row line" key={x.invoiceNumber}>
            <div>
              <span>Invoice </span>
              <b>{x.invoiceNumber}</b>
              <small>
                {x.locationId} · {stamp(x.postedAt)}
              </small>
            </div>
            {x.separatePickup && (
              <span className="status">{x.separatePickup}</span>
            )}
            <b>{money(x.totalPaise)}</b>
          </div>
        ))}
        {invoices.length > limit && (
          <button className="light" onClick={() => setLimit((n) => n + 25)}>
            Show more invoices
          </button>
        )}
      </article>
    </section>
  );
}
