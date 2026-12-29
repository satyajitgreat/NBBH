import { requireExplicitAction, resetVerification } from "./explicitAction";
import {PrintLink} from "./PrintLanguage";
import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { money, useTask } from "../../packages/ui/shared";
export function ReturnHistory({ adminUser }: { adminUser?: string }) {
  const admin = !!adminUser;
  const { busy, run, alert } = useTask(),
    [rows, set] = useState<any[]>([]),
    [query, filter] = useState(""),
    [lookup, change] = useState(""),
    [exact, searched] = useState(""),
    [pendingCheck, verify] = useState("");
  async function refresh(code = exact) {
    const items = code
      ? (await call("lookupReturn", { id: code })).items
      : (await call("returnHistory")).items;
    set(items);
    if (items.some((item: any) => item.id === pendingCheck)) verify("");
    searched(code);
    filter("");
  }
  return (
    <details className="box">
      <summary data-guide="lookupReturn">Return payments and vouchers</summary>
      <p>
        Approval posts the cash refund to the drawer. Confirm the physical
        payout only once. If interrupted, compare the receipt and payout record
        before handing over cash. Recording proof has no effect on the balance.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => run(() => refresh(""))}
      >
        Refresh return payments
      </button>
      <label>
        Exact invoice, receipt, return ID or payout reference
        <input
          value={lookup}
          maxLength={100}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      <button
        type="button"
        disabled={busy || !/^([\w.-]{1,100})$/.test(lookup.trim())}
        onClick={() => run(() => refresh(lookup.trim()))}
      >
        Find historical return
      </button>
      {exact && (
        <p>
          {rows.length} matching records for {exact} (all open and up to 300 closed). Refresh to
          show the latest returns.
        </p>
      )}
      {alert}
      {pendingCheck && <p role="alert">Check return {pendingCheck} before continuing. Do not pay again. Refresh or look up this return to verify the payout record.</p>}
      <label>
        {exact ? "Filter matching rows" : "Filter open and recent returns"}
        <input value={query} onChange={(e) => filter(e.target.value)} />
      </label>
      {rows
        .filter((x) =>
          [
            x.id,
            x.loc,
            x.invoice,
            x.uid,
            x.receipt,
            x.state,
            x.reference,
            x.exceptionReference,
            x.sku,
          ]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
        )
        .map((x) => (
          <section key={x.id} className="box">
            <strong>
              {x.state === "POSTED"
                ? "Posted · verify physical payment"
                : x.state}{" "}
              · {money(x.refundPaise)}
            </strong>
            <p>
              {x.qty} × {x.sku} · {x.loc} · {x.uid} · {x.invoice}
            </p>
            <p>
              Request {x.id} · Original receipt {x.receipt}
            </p>
            {x.policy && (
              <p>
                {x.policy} · Through {x.deadline} IST{" "}
                {x.waiver && " · Waiver " + x.waiver}
              </p>
            )}
            {x.originalCardPaise > 0 && (
              <p>
                Original card payment {money(x.originalCardPaise)}{" "}
                {x.exceptionReference &&
                  " · Cash exception " + x.exceptionReference}
              </p>
            )}
            {x.withdrawalReason && (
              <p>
                {x.withdrawalReason} · {new Date(x.withdrawn).toLocaleString()}
              </p>
            )}
            {!admin && ["REVIEW", "AUTHORIZED"].includes(x.state) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const reason = prompt(
                    "Reason for withdrawing this request",
                  )?.trim();
                  if (
                    reason &&
                    confirm(
                      "Confirm no cash or goods changed hands and withdraw this request?",
                    )
                  )
                    run(async () => {
                      await call("withdrawReturn", {
                        id: x.id,
                        version: x.state === "AUTHORIZED" ? 2 : 1,
                        body: { reason, noHandover: true },
                      });
                      await refresh();
                    });
                }}
              >
                Withdraw request
              </button>
            )}
            {x.state === "DECLINED" && <p>{x.decision}</p>}
            {x.reference && (
              <p>
                Paid · {x.reference} · {new Date(x.recorded).toLocaleString()}
              </p>
            )}
            {x.state === "EXCHANGED" && (
              <p>
                Replacement {x.replacementInvoice} · Difference{" "}
                {money(x.differencePaise)}
              </p>
            )}
            {["CONFIRMED", "EXCHANGED"].includes(x.state) && (
              <PrintLink href={"/api/v1/returns/" + x.id + "/voucher"}>
                Print return voucher
              </PrintLink>
            )}
            {x.attestationId && x.attestationApproved === null && (
              <p>Under independent review. Do not pay again.</p>
            )}
            {admin && x.attestationId && (
              <p>
                Proposed by {x.proposer} · {x.proposedProof} ·{" "}
                {x.attestationReason}
                {x.attestedBy && (
                  <>
                    {" "}
                    · {x.attestationApproved ? "Approved" : "Rejected"} by{" "}
                    {x.attestedBy} · {x.reviewEvidence} · {x.reviewReason}
                  </>
                )}
              </p>
            )}
            {admin &&
              x.state === "POSTED" &&
              (x.attestationId && x.attestationApproved === null ? (
                x.proposer === adminUser ? (
                  <p>A different administrator must review your payout proof.</p>
                ) : (
                  <form
                    key={x.attestationId}
                    onKeyDown={requireExplicitAction}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const data = new FormData(e.currentTarget);
                      const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                      if (decision !== "approve" && decision !== "reject") return;
                      const approve = decision === "approve";
                      if (
                        confirm(
                          approve
                            ? "Confirm independently verified cash already paid? No additional cash will move."
                            : "Reject this proof and reopen confirmation?",
                        )
                      )
                        run(async () => {
                          await call("decidePayoutProof", {
                            id: x.attestationId,
                            version: 1,
                            body: {
                              approve,
                              evidence: String(data.get("evidence")),
                              reason: String(data.get("reason")),
                            },
                          });
                          await refresh();
                        });
                    }}
                  >
                    <label>
                      Independent payout evidence
                      <input name="evidence" required pattern="[A-Za-z0-9._\-]{1,100}" maxLength={100} />
                    </label>
                    <label>
                      Verification findings
                      <input
                        name="reason"
                        minLength={3}
                        maxLength={300}
                        required
                      />
                    </label>
                    <button type="submit" value="approve" disabled={busy}>
                      Approve payout proof
                    </button>
                    <button type="submit" value="reject" disabled={busy}>
                      Reject payout proof
                    </button>
                  </form>
                )
              ) : (
                <details>
                  <summary>Original cashier unavailable</summary>
                  <form
                    onKeyDown={requireExplicitAction}
                    onChange={resetVerification}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const data = new FormData(e.currentTarget);
                      run(async () => {
                        await call("proposePayoutProof", {
                          id: x.id,
                          body: {
                            verified: true,
                            amountPaise: x.refundPaise,
                            reference: String(data.get("reference")),
                            reason: String(data.get("reason")),
                          },
                        });
                        await refresh();
                      });
                    }}
                  >
                    <label>
                      Signed payout reference
                      <input name="reference" required pattern="[A-Za-z0-9._\-]{1,100}" maxLength={100} />
                    </label>
                    <label>
                      Reason for alternate verification
                      <input
                        name="reason"
                        minLength={3}
                        maxLength={300}
                        required
                      />
                    </label>
                    <label>
                      <input type="checkbox" required />I verified the customer
                      already received {money(x.refundPaise)}.
                    </label>
                    <button type="submit" disabled={busy}>
                      Submit payout proof for review
                    </button>
                  </form>
                </details>
              ))}
            {!admin &&
              x.state === "POSTED" &&
              !pendingCheck &&
              !(x.attestationId && x.attestationApproved === null) && (
                <button
                  disabled={busy}
                  type="button"
                  onClick={() => {
                    const reference = prompt(
                      "Verify that " +
                        money(x.refundPaise) +
                        " was handed to the original customer. Enter the unique payout record reference.",
                    );
                    if (reference)
                      run(async () => {
                        // Retire the stale action even when only the response or refresh was lost.
                        verify(x.id);
                        await call("confirmReturnPayment", {
                          id: x.id,
                          body: {
                            verified: true,
                            reference,
                            amountPaise: x.refundPaise,
                          },
                        });
                        await refresh();
                        verify("");
                      });
                  }}
                >
                  Record completed payout
                </button>
              )}
          </section>
        ))}
    </details>
  );
}
