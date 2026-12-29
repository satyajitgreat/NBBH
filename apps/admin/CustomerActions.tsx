import { requireExplicitAction, resetVerification } from "./explicitAction";
import React, { useMemo, useState } from "react";
import { money, paise, stamp } from "../../packages/ui/shared";

export type SettlementAction = {
  op:
    | "customerReceipt"
    | "applyCustomerBalance"
    | "customerCreditNote"
    | "reviewSettlement"
    | "receiveCustomerReturn"
    | "requestDisbursement"
    | "requestSettlementReversal"
    | "reviewCustomerAction"
    | "finishCustomerRefund";
  body: unknown;
  id?: string;
  version?: number;
  after?: () => void;
};

function Replacement() {
  const [n, set] = useState(0);
  return (
    <div className="stack">
      {n > 0 && (
        <>
          <label>
            Replacement invoice reference
            <input name="newRef" required />
          </label>
          <label>
            Replacement delivery proof
            <input name="newProof" required />
          </label>
          <label>
            Replacement due date
            <input type="date" name="newDue" required />
          </label>
          {Array.from({ length: n }, (_, i) => (
            <fieldset key={i} className="stack">
              <legend>Replacement title {i + 1}</legend>
              <label>
                Replacement SKU
                <input name={"newSku" + i} required />
              </label>
              <label>
                Replacement copies
                <input
                  type="number"
                  min={1}
                  max={100000}
                  defaultValue={1}
                  name={"newQty" + i}
                  required
                />
              </label>
              <label>
                Replacement unit price (INR)
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  name={"newRate" + i}
                  required
                />
              </label>
            </fieldset>
          ))}
          <small>
            Approval issues the replacement and applies any credit left after
            clearing the original invoice.
          </small>
          <button className="light" type="button" onClick={() => set(n - 1)}>
            Remove last replacement
          </button>
        </>
      )}
      <button
        className="light"
        type="button"
        disabled={n >= 100}
        onClick={() => set(n + 1)}
      >
        Add replacement title
      </button>
    </div>
  );
}
function exchangeDetails(f: FormData) {
  const lines = [];
  for (let i = 0; f.has("newSku" + i); i++)
    lines.push({
      skuId: f.get("newSku" + i),
      quantity: Number(f.get("newQty" + i)),
      unitPaise: paise(String(f.get("newRate" + i))),
    });
  return lines.length
    ? {
        replacement: {
          reference: f.get("newRef"),
          proof: f.get("newProof"),
          dueDate: f.get("newDue"),
          lines,
        },
      }
    : {};
}
type ReturnLine = {
  skuId: string;
  invoiceId: string;
  units: number;
  netPaise: number;
  policy: string | null;
  deadline: string | null;
  expired: boolean;
  allowException: boolean;
};

type Source = {
  id: string;
  version: number;
  reference: string;
  kind?: string;
  stock_from?: string | null;
  outstanding?: number | string;
  remainingPaise?: number;
  principalPaise?: number;
};

type Selection = {
  document: Source;
  lines: ReturnLine[];
  revision: number;
};

function changedSelection(
  original: Selection,
  latest: Source | undefined,
  lines: ReturnLine[],
) {
  const previous = original.document;
  if (
    !latest ||
    latest.version !== previous.version ||
    latest.remainingPaise !== previous.remainingPaise ||
    latest.principalPaise !== previous.principalPaise ||
    latest.outstanding !== previous.outstanding ||
    latest.stock_from !== previous.stock_from ||
    original.lines.length !== lines.length
  )
    return true;
  // Server ordering may change even if eligibility is identical.
  const current = new Map(lines.map((line) => [line.skuId, line]));
  return original.lines.some((line) => {
    const item = current.get(line.skuId);
    return (
      !item ||
      item.units !== line.units ||
      item.netPaise !== line.netPaise ||
      item.policy !== line.policy ||
      item.deadline !== line.deadline ||
      item.expired !== line.expired ||
      item.allowException !== line.allowException
    );
  });
}

type SettlementRow = {
  reference: string;
  state: string;
  source: string | null;
  invoice: string | null;
  allocations: { reference: string }[];
};
type Activity = {
  id: string;
  original: string;
  state: string;
  kind: string;
  creditNote: string | null;
  appliedPaise: number;
};

// Only explain dependencies visible in the two registers. The service checks
// them again under lock at proposal and at independent review.
function dependencies(documents: SettlementRow[], actions: Activity[]) {
  const pending = new Map<string, string>();
  const blocked = new Map<string, string>();
  const returned = new Set<string>();
  const credited = new Set<string>();
  for (const a of actions) {
    if (a.kind === "RETURN") {
      if (a.state === "PENDING") pending.set(a.original, "Pending inspection");
      if (a.state === "POSTED") {
        returned.add(a.original);
        if (a.creditNote)
          blocked.set(a.creditNote, "Linked to a physical return");
        // Exchange applications use the return action ID as their unique reference.
        if (a.appliedPaise > 0)
          blocked.set("EX-" + a.id.toUpperCase(), "Linked to an exchange");
      }
    } else if (
      a.kind === "REFUND" &&
      (a.state === "AUTHORIZED" || a.state === "PAID")
    ) {
      blocked.set(a.original, "Linked to an authorized or paid refund");
    }
  }
  for (const d of documents) {
    if (d.state !== "POSTED") continue;
    if (d.source && !blocked.has(d.source))
      blocked.set(d.source, "Reverse the linked application first");
    if (d.invoice) {
      credited.add(d.invoice);
      if (returned.has(d.invoice))
        blocked.set(d.reference, "Linked to a physical return");
    }
  }
  for (const d of documents) {
    if (d.state !== "POSTED" || d.invoice || blocked.has(d.reference)) continue;
    if (d.allocations.some((row) => credited.has(row.reference))) {
      blocked.set(d.reference, "Linked invoice has a posted credit note");
    }
  }
  return { pending, blocked };
}

export function CustomerActions({
  user,
  party,
  bills,
  documents,
  desk,
  submit,
}: {
  user: string;
  party: string;
  bills: any[];
  documents: any[];
  desk: any;
  submit: (build: () => SettlementAction) => void;
}) {
  const [mode, select] = useState("RETURN"),
    [selection, choose] = useState<Selection>(),
    [query, setQuery] = useState(""),
    [page, setPage] = useState(1);
  const target = selection?.document.id ?? "";
  const eligible = useMemo(() => {
    const index = new Map<string, ReturnLine[]>();
    for (const line of desk.eligible as ReturnLine[]) {
      const rows = index.get(line.invoiceId);
      if (rows) rows.push(line);
      else index.set(line.invoiceId, [line]);
    }
    return index;
  }, [desk.eligible]);
  const physical = mode === "RETURN",
    refund = mode === "REFUND";
  const items = useMemo(
    () => desk.items.filter((d: any) => !party || d.debtor === party),
    [desk.items, party],
  );
  const { pending, blocked } = useMemo(
    () => dependencies(documents, items),
    [documents, items],
  );
  const restrictions = physical ? pending : refund ? undefined : blocked;
  const possible = useMemo(
    () =>
      physical
        ? bills.filter((t) => eligible.has(t.id))
        : documents.filter(
            (d) => d.state === "POSTED" && (!refund || d.remainingPaise > 0),
          ),
    [physical, bills, eligible, documents, refund],
  );
  const latest = possible.find((t) => t.id === target);
  // Filter only the choices. A search must never change a draft's invoice
  // or make it appear ineligible when the original is on another page.
  const pageSize = 20;
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!physical || !term) return possible;
    return possible.filter(
      (bill) =>
        bill.reference.toLowerCase().includes(term) ||
        eligible.get(bill.id)?.some((line) => line.skuId.toLowerCase().includes(term)),
    );
  }, [eligible, physical, possible, query]);
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const currentPage = Math.min(page, pages);
  const visible = physical
    ? matches.slice((currentPage - 1) * pageSize, currentPage * pageSize)
    : possible;
  const pinned = latest && !visible.includes(latest);
  const current = selection?.document;
  // Pending inspections remove the invoice from the eligible list, but the
  // original reference still identifies why the saved count cannot be posted.
  const reason = physical && current
    ? pending.get(current.reference)
    : latest && restrictions?.get(latest.reference);
  const lines = selection?.lines ?? [];
  const capacity = (id: string) => (physical ? (eligible.get(id) ?? []) : []);
  const changed =
    selection &&
    (!!reason || changedSelection(selection, latest, capacity(target)));
  function selectTransaction(id: string) {
    const document = possible.find((t) => t.id === id);
    choose(
      document && !restrictions?.has(document.reference)
        ? {
            document,
            lines: capacity(id),
            revision: (selection?.revision ?? 0) + 1,
          }
        : undefined,
    );
  }
  const action = (
    op: SettlementAction["op"],
    row: { id: string; version: number },
    body: unknown,
  ): SettlementAction => ({
    op,
    body,
    id: row.id,
    version: row.version,
    after: () => choose(undefined),
  });
  return (
    <details className="box">
      <summary data-guide="customerActions">
        Returns, refunds and reversals
      </summary>
      <fieldset className="stack">
        {!party ? (
          <small>Select a settlement account to submit a request.</small>
        ) : (
          <>
            <label>
              Customer action
              <select
                value={mode}
                onChange={(e) => {
                  select(e.target.value);
                  setQuery("");
                  setPage(1);
                  choose(undefined);
                }}
              >
                <option value="RETURN">Inspect a physical return</option>
                <option value="REFUND">Request bank refund</option>
                <option value="REVERSE">Reverse a customer document</option>
              </select>
            </label>
            {physical && (possible.length > pageSize || query) && (
              <div className="stack">
                <label>
                  Find return invoice or SKU
                  <input
                    type="search"
                    maxLength={100}
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setPage(1);
                    }}
                  />
                </label>
                <div role="status">
                  <small>
                    {matches.length === 0
                      ? "No matching invoices."
                      : matches.length === 1
                        ? "1 matching invoice."
                        : `${matches.length} matching invoices.`}
                    {pages > 1 && ` Page ${currentPage} of ${pages}.`}
                  </small>
                  {pinned && <div><strong>Still editing {latest.reference}.</strong></div>}
                </div>
                {pages > 1 && (
                  <div className="row">
                    <button
                      type="button"
                      className="light"
                      disabled={currentPage === 1}
                      onClick={() => setPage(currentPage - 1)}
                    >
                      Previous return page
                    </button>
                    <button
                      type="button"
                      className="light"
                      disabled={currentPage === pages}
                      onClick={() => setPage(currentPage + 1)}
                    >
                      Next return page
                    </button>
                  </div>
                )}
              </div>
            )}
            <label>
              Original transaction
              <select
                value={target}
                onChange={(e) => selectTransaction(e.target.value)}
              >
                <option value="">Choose original transaction</option>
                {current && !latest && (
                  <option value={target} disabled>
                    {current.reference} · No longer available
                  </option>
                )}
                {(pinned ? [latest, ...visible] : visible).map((d) => (
                  <option
                    key={d.id}
                    value={d.id}
                    disabled={restrictions?.has(d.reference)}
                  >
                    {d.reference} ·{" "}
                    {physical
                      ? d.channel
                      : refund
                        ? "Available " + money(d.remainingPaise)
                        : d.kind + " " + money(d.principalPaise)}
                    {restrictions?.has(d.reference) &&
                      " · " + restrictions.get(d.reference)}
                  </option>
                ))}
              </select>
            </label>
            {current && changed && (
              <div className="error stack" role="alert">
                <span>
                  {current.reference}{" "}
                  {reason
                    ? "is unavailable. " + reason + "."
                    : latest
                      ? physical
                        ? "has changed. Check the eligible books and recount the copies before submitting."
                        : "has changed. Review the available balance and enter the amount again."
                      : "is no longer available. Check the transaction history before continuing."}
                </span>
                {latest &&
                  !physical &&
                  latest.remainingPaise !== current.remainingPaise && (
                    <span>
                      Available balance changed from{" "}
                      {money(current.remainingPaise ?? 0)} to{" "}
                      {money(latest.remainingPaise)}.
                    </span>
                  )}
                <button
                  type="button"
                  className="light"
                  onClick={() => selectTransaction(target)}
                >
                  {latest && !reason
                    ? "Review updated transaction"
                    : "Clear unavailable transaction"}
                </button>
              </div>
            )}
            {current && (
              <form onKeyDown={requireExplicitAction}
                className="stack"
                key={JSON.stringify([mode, target, selection?.revision])}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (changed) return;
                  const f = new FormData(e.currentTarget);
                  submit(() => {
                    const base = {
                      reference: f.get("reference"),
                      reason: f.get("reason"),
                      proof: f.get("proof"),
                    };
                    if (physical) {
                      const rows = lines.map((l: any, i: number) => ({
                        skuId: l.skuId,
                        quantity: Number(f.get("qty" + i)),
                        damaged: Number(f.get("bad" + i)),
                      }));
                      if (
                        rows.some((l: any) => l.damaged > l.quantity) ||
                        !rows.some((l: any) => l.quantity)
                      )
                        throw Error(
                          "Enter the total received and include damaged copies in that total.",
                        );
                      return action("receiveCustomerReturn", current, {
                        ...base,
                        ...exchangeDetails(f),
                        ...(f.get("exception")
                          ? { exception: f.get("exception") }
                          : {}),
                        lines: rows.filter((l: any) => l.quantity > 0),
                      });
                    }
                    if (refund)
                      return action("requestDisbursement", current, {
                        ...base,
                        amountPaise: paise(String(f.get("amount"))),
                      });
                    return action("requestSettlementReversal", current, {
                      ...base,
                      ...(current.kind === "RECEIPT"
                        ? { amountPaise: paise(String(f.get("principal"))) }
                        : {}),
                    });
                  });
                }}
              >
                <fieldset className="stack" disabled={changed}>
                  {physical ? (
                    <>
                      <small>
                        Keep all copies separate until independent inspection.
                        Approved returns credit the remaining net value. Damaged
                        copies stay in Inspection.
                      </small>
                      {lines[0]?.deadline ? (
                        <strong>
                          {lines[0].policy} · Return by {lines[0].deadline} IST
                        </strong>
                      ) : (
                        <small>
                          Check the original agreement. No dated policy is
                          configured.
                        </small>
                      )}
                      {lines[0]?.expired &&
                        (lines[0].allowException ? (
                          <label>
                            Late return justification
                            <input name="exception" required minLength={3} />
                          </label>
                        ) : (
                          <strong>
                            Return window closed. Late returns are disabled.
                          </strong>
                        ))}
                      {lines.map((l: any, i: number) => (
                        <fieldset key={l.skuId} className="stack">
                          <legend>
                            {l.skuId} · {l.units} eligible · {money(l.netPaise)}{" "}
                            remaining value
                          </legend>
                          <label>
                            Received {l.skuId}
                            <input
                              name={"qty" + i}
                              type="number"
                              min="0"
                              max={l.units}
                              defaultValue={0}
                              required
                            />
                          </label>
                          <label>
                            Damaged {l.skuId}
                            <input
                              name={"bad" + i}
                              type="number"
                              min="0"
                              max={l.units}
                              defaultValue={0}
                              required
                            />
                          </label>
                        </fieldset>
                      ))}
                      {current?.stock_from && (
                        <p>
                          Replacement stock will be issued from{" "}
                          {current.stock_from} under the original route.
                        </p>
                      )}
                      <Replacement />
                    </>
                  ) : refund ? (
                    <label>
                      Refund amount (INR)
                      <input
                        name="amount"
                        type="number"
                        step="0.01"
                        min="0.01"
                        max={(current.remainingPaise ?? 0) / 100}
                        required
                      />
                    </label>
                  ) : current.kind === "RECEIPT" ? (
                    <label>
                      Principal to reverse (INR)
                      <input
                        key={current.id}
                        type="number"
                        name="principal"
                        min="0.01"
                        step="0.01"
                        required
                        max={(current.principalPaise ?? 0) / 100}
                        defaultValue={(current.principalPaise ?? 0) / 100}
                      />
                      <small>
                        Uses unapplied funds first, then reopens invoices in
                        reference order. Reverse dependent applications first.
                        No money is sent.
                      </small>
                    </label>
                  ) : (
                    <small>
                      Reverse the full posted document only to correct an error.
                      Reverse dependent applications first. A reversal does not
                      send a refund.
                    </small>
                  )}
                  <label>
                    Action reference
                    <input name="reference" required />
                  </label>
                  <label>
                    Supporting evidence ID
                    <input name="proof" required />
                  </label>
                  <label>
                    Action reason
                    <input name="reason" minLength={3} required />
                  </label>
                  <button
                    disabled={
                      physical && lines[0]?.expired && !lines[0]?.allowException
                    }
                  >
                    Submit customer action
                  </button>
                </fieldset>
              </form>
            )}
          </>
        )}
        {items.map((x: any) => (
          <article className="box stack" key={x.id + x.version}>
            <strong>
              {x.kind} · {x.reference} · {x.state}
            </strong>
            <span>
              {x.debtor} · Original {x.original} · {money(x.amountPaise)}
            </span>
            <small>
              {x.maker} · {stamp(x.created)} · {x.proof} · {x.reason}
            </small>
            {x.lines.map((l: any) => (
              <span key={l.skuId}>
                {l.skuId} · {l.quantity} received · {l.damaged} damaged ·{" "}
                {money(l.amountPaise)}
              </span>
            ))}
            {x.policy && (
              <small>
                {x.policy} · Deadline {x.deadline} IST{" "}
                {x.exception && " · Late exception · " + x.exception}
              </small>
            )}
            {x.replacement && (
              <>
                <strong>
                  Exchange · {x.replacement.reference} ·{" "}
                  {money(x.replacement.invoice)}
                </strong>
                <small>
                  Delivery {x.replacement.proof} · Due {x.replacement.dueDate}
                </small>
                {x.replacement.lines.map((l: any) => (
                  <span key={l.skuId}>
                    {l.skuId} · {l.quantity} × {money(l.unitPaise)}
                  </span>
                ))}
                {x.state === "POSTED" && (
                  <small>
                    Applied {money(x.appliedPaise)} · Replacement due at issue{" "}
                    {money(x.replacement.invoice - x.appliedPaise)}
                  </small>
                )}
              </>
            )}
            {x.creditNote && <small>Credit note {x.creditNote}</small>}
            {x.reviewer && (
              <small>
                {x.reviewer} · {x.decision}
              </small>
            )}
            {x.finishedBy && (
              <small>
                {x.finishedBy} · {x.bankReference} · {x.completion}
              </small>
            )}
            {x.state === "PENDING" && x.maker !== user && (
              <form onKeyDown={requireExplicitAction}
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const approve =
                    (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
                      "value",
                    ) === "approve";
                  const reason = new FormData(e.currentTarget).get("reason");
                  submit(() =>
                    action("reviewCustomerAction", x, { approve, reason }),
                  );
                }}
              >
                <label>
                  Independent check evidence
                  <input name="reason" required minLength={3} />
                </label>
                <button value="approve">
                  {x.kind === "REFUND"
                    ? "Authorize refund"
                    : x.kind === "RETURN"
                      ? x.replacement
                        ? "Approve exchange"
                        : "Accept inspected return"
                      : "Approve reversal"}
                </button>
                <button className="light" value="decline">
                  Decline action
                </button>
              </form>
            )}
            {x.state === "AUTHORIZED" && (
              <form onKeyDown={requireExplicitAction}
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                  if (decision !== "paid" && decision !== "cancel") return;
                  const paid = decision === "paid";
                  if (
                    confirm(
                      paid
                        ? "Has the bank confirmed this refund?"
                        : "Have you verified that no money was transferred?",
                    )
                  )
                    submit(() =>
                      action("finishCustomerRefund", x, {
                        paid,
                        reference: f.get("reference"),
                        reason: f.get("reason"),
                      }),
                    );
                }}
              >
                <small>
                  This balance is reserved. Verify the original payment route
                  before paying through the bank. Recording a result does not
                  transfer funds.
                </small>
                <label>
                  Bank or cancellation reference
                  <input name="reference" required />
                </label>
                <label>
                  Completion evidence
                  <input name="reason" minLength={3} required />
                </label>
                <button value="paid">Record bank payout</button>
                <button value="cancel" className="light">
                  Cancel unpaid refund
                </button>
              </form>
            )}
          </article>
        ))}
      </fieldset>
    </details>
  );
}
