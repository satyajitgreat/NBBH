import { requireExplicitAction } from "./explicitAction";
import React, { useState } from "react";
import { useFinanceCommand } from "./useFinanceCommand";
import { money, paise, stamp, useTask } from "../../packages/ui/shared";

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
export function CustomerActions({
  user,
  party,
  bills,
  documents,
  desk,
  sync,
}: {
  user: string;
  party: string;
  bills: any[];
  documents: any[];
  desk: any;
  sync: () => Promise<void>;
}) {
  const [mode, select] = useState("RETURN"),
    [target, choose] = useState("");
  const { run, busy, alert } = useTask();
  const physical = mode === "RETURN",
    refund = mode === "REFUND";
  const items = desk.items.filter((d: any) => !party || d.debtor === party);
  const documentsWithReturns = new Set(
    desk.items.filter((a: any) => a.creditNote).map((a: any) => a.creditNote),
  );
  const possible = physical
    ? bills.filter((t) => desk.eligible.some((l: any) => l.invoiceId === t.id))
    : documents.filter(
        (d) =>
          d.state === "POSTED" &&
          (refund
            ? d.remainingPaise > 0
            : !documentsWithReturns.has(d.reference)),
      );
  const current = possible.find((t) => t.id === target);
  const lines = desk.eligible.filter((l: any) => l.invoiceId === target);
  const send = useFinanceCommand();
  const submit = (op: Parameters<typeof send>[0], row: any, input: object | (() => object)) =>
    run(async () => {
      // Parse monetary fields inside the task so errors stay with the draft.
      const body = typeof input === "function" ? input() : input;
      await send(op, { body, id: row.id, version: row.version });
      choose("");
      await sync();
    });
  return (
    <details className="box">
      <summary data-guide="customerActions">Returns, refunds and reversals</summary>
      <fieldset className="stack" disabled={busy} onKeyDown={requireExplicitAction}>
        {alert}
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
                  choose("");
                }}
              >
                <option value="RETURN">Inspect a physical return</option>
                <option value="REFUND">Request bank refund</option>
                <option value="REVERSE">Reverse a customer document</option>
              </select>
            </label>
            <label>
              Original transaction
              <select value={target} onChange={(e) => choose(e.target.value)}>
                <option value="">Choose original transaction</option>
                {possible.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.reference} ·{" "}
                    {physical
                      ? d.channel
                      : refund
                        ? "Available " + money(d.remainingPaise)
                        : d.kind + " " + money(d.amountPaise)}
                  </option>
                ))}
              </select>
            </label>
            {current && (
              <form
                className="stack"
                key={JSON.stringify([mode, target, current.version])}
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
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
                      return run(async () => {
                        throw Error(
                          "Enter the total received and include damaged copies in that total.",
                        );
                      });
                    submit("receiveCustomerReturn", current, () => ({
                      ...base,
                      ...exchangeDetails(f),
                      ...(f.get("exception")
                        ? { exception: f.get("exception") }
                        : {}),
                      lines: rows.filter((l: any) => l.quantity > 0),
                    }));
                  } else if (refund)
                    submit("requestDisbursement", current, () => ({
                      ...base,
                      amountPaise: paise(String(f.get("amount"))),
                    }));
                  else submit("requestSettlementReversal", current, () => ({
                    ...base,
                    ...(current.kind === "RECEIPT" ? { amountPaise: paise(String(f.get("principal"))) } : {}),
                  }));
                }}
              >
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
                        Replacement stock will be issued from {current.stock_from} under the original route.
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
                      max={current.remainingPaise / 100}
                      required
                    />
                  </label>
                ) : current.kind==="RECEIPT" ? <label>Principal to reverse (INR)
                  <input key={current.id} type="number" name="principal" min="0.01" step="0.01" required max={current.principalPaise/100} defaultValue={current.principalPaise/100}/>
                  <small>Uses unapplied funds first, then reopens invoices in reference order. Reverse dependent applications first. No money is sent.</small>
                </label> : (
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
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                  if (decision !== "approve" && decision !== "decline") return;
                  const approve = decision === "approve";
                  submit("reviewCustomerAction", x, {
                    approve,
                    reason: new FormData(e.currentTarget).get("reason"),
                  });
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
              <form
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
                    submit("finishCustomerRefund", x, {
                      paid,
                      reference: f.get("reference"),
                      reason: f.get("reason"),
                    });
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
