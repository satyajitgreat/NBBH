import { requireExplicitAction } from "./explicitAction";
import { PrintLink } from "./PrintLanguage";
import React, { useState } from "react";
import { call } from "../../packages/api-client/browser";
import { useDeskPosting } from "./useDeskPosting";
import { money } from "../../packages/ui/shared";
export function ReturnHistory({ administrator }: { administrator?: string }) {
  const admin = !!administrator;
  const {
    busy,
    locked,
    pending,
    refresh: reload,
    submit,
    feedback,
  } = useDeskPosting("payout");
  const [rows, set] = useState<any[]>([]),
    [query, filter] = useState(""),
    [lookup, change] = useState(""),
    [exact, searched] = useState(""),
    [stale, markStale] = useState(false);
  const changed = lookup.trim() !== exact;
  const hideResults = changed || stale;

  function search(code: string) {
    // Keep unsent drafts mounted but inaccessible when the visible document
    // no longer matches them or the last manual read did not complete.
    reload(async () => {
      markStale(true);
      await refresh(code);
    });
  }
  async function refresh(code = exact) {
    const items = code
      ? (await call("lookupReturn", { id: code })).items
      : (await call("returnHistory")).items;
    set(items);
    searched(code);
    change(code);
    markStale(false);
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
        disabled={busy || pending}
        onClick={() => search("")}
      >
        Refresh return payments
      </button>
      {feedback}
      <fieldset className="stack" disabled={busy || locked}>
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
          onClick={() => search(lookup.trim())}
        >
          Find historical return
        </button>
        {stale && !busy ? (
          <p className="note">
            Return records unavailable. Refresh or retry the exact search before
            recording a payment.
          </p>
        ) : changed && !busy ? (
          <p className="note">
            Find the document or refresh the recent list to see payment actions.
          </p>
        ) : null}
        <fieldset
          className="stack"
          aria-label="Return search results"
          disabled={hideResults}
          style={hideResults ? { display: "none" } : undefined}
        >
          {exact && (
            <p>
              {rows.length} matching {rows.length === 1 ? "record" : "records"}{" "}
              for {exact} (up to 300). An exchange can match the original or
              replacement document. Compare request IDs before acting.
            </p>
          )}
          <label>
            {exact ? "Filter matching rows" : "Filter latest 300 returns"}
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
                x.replacementInvoice,
                x.replacement,
                x.state,
                x.reference,
                x.exceptionReference,
                admin ? x.proposedProof : undefined,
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
                    {x.withdrawalReason} ·{" "}
                    {new Date(x.withdrawn).toLocaleString()}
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
                        submit(() => ({
                          op: "withdrawReturn",
                          id: x.id,
                          version: x.state === "AUTHORIZED" ? 2 : 1,
                          body: { reason, noHandover: true },
                          saved: () => {},
                          read: () => refresh(),
                        }));
                    }}
                  >
                    Withdraw request
                  </button>
                )}
                {x.state === "DECLINED" && <p>{x.decision}</p>}
                {x.reference && (
                  <p>
                    Paid · {x.reference} ·{" "}
                    {new Date(x.recorded).toLocaleString()}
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
                        · {x.attestationApproved
                          ? "Approved"
                          : "Rejected"} by {x.attestedBy} · {x.reviewEvidence} ·{" "}
                        {x.reviewReason}
                      </>
                    )}
                  </p>
                )}
                {admin &&
                  x.state === "POSTED" &&
                  (x.attestationId && x.attestationApproved === null ? (
                    !x.proposer || x.proposer === administrator ? (
                      <p>
                        A different administrator must review this evidence.
                      </p>
                    ) : (
                      <form onKeyDown={requireExplicitAction}
                        key={x.attestationId}
                        autoComplete="off"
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
                            submit(() => ({
                              op: "decidePayoutProof",
                              id: x.attestationId,
                              version: 1,
                              body: {
                                approve,
                                evidence: String(data.get("evidence")),
                                reason: String(data.get("reason")),
                              },
                              saved: () => {},
                              read: () => refresh(),
                            }));
                        }}
                      >
                        <label>
                          Independent payout evidence
                          <input name="evidence" required maxLength={100} />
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
                      <form onKeyDown={requireExplicitAction}
                        autoComplete="off"
                        key={x.attestationId ?? x.id}
                        onChange={(event) => {
                          const verified =
                            event.currentTarget.elements.namedItem("verified");
                          if (
                            verified instanceof HTMLInputElement &&
                            event.nativeEvent.target !== verified
                          )
                            verified.checked = false;
                        }}
                        onSubmit={(e) => {
                          e.preventDefault();
                          const data = new FormData(e.currentTarget);
                          submit(() => ({
                            op: "proposePayoutProof",
                            id: x.id,
                            body: {
                              verified: true,
                              amountPaise: x.refundPaise,
                              reference: String(data.get("reference")),
                              reason: String(data.get("reason")),
                            },
                            saved: () => {},
                            read: () => refresh(),
                          }));
                        }}
                      >
                        <label>
                          Signed payout reference
                          <input name="reference" required maxLength={100} />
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
                          <input type="checkbox" name="verified" required />I
                          verified the customer already received{" "}
                          {money(x.refundPaise)}.
                        </label>
                        <button type="submit" disabled={busy}>
                          Submit payout proof for review
                        </button>
                      </form>
                    </details>
                  ))}
                {!admin &&
                  x.state === "POSTED" &&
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
                          submit(() => ({
                            op: "confirmReturnPayment",
                            id: x.id,
                            body: {
                              verified: true,
                              reference,
                              amountPaise: x.refundPaise,
                            },
                            saved: () => {},
                            read: () => refresh(),
                          }));
                      }}
                    >
                      Record completed payout
                    </button>
                  )}
              </section>
            ))}
        </fieldset>
      </fieldset>
    </details>
  );
}
