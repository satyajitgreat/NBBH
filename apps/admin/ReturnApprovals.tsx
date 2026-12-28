import React, { useEffect, useState } from "react";
import { call } from "../../packages/api-client/browser";
import { money, stamp } from "../../packages/ui/shared";
import { useDeskPosting } from "./useDeskPosting";
import { GuestCashHistory } from "./GuestCashHistory";
import { ReturnHistory } from "./ReturnHistory";

type Request = {
  id: string;
  uid: string;
  invoice: string;
  sku: string;
  qty: number;
  version: number;
  reason: string;
  amount: string;
  expires: string;
  payment_shift: string;
  refund_shift: string;
  replacement?: string | null;
  replacementPaise?: number | null;
  differencePaise?: number | null;
  originalCardPaise: number;
  late: boolean;
  deadline: string | null;
  policy: string | null;
};
function describe(row: Request) {
  const amount = Number(row.amount);
  if (!row.replacement) return "Post a cash refund of " + money(amount);
  const difference = row.differencePaise ?? 0;
  return (
    "Authorize replacement " +
    row.replacement +
    " · " +
    (difference === 0
      ? "Even exchange"
      : difference < 0
        ? "Pay back " + money(-difference)
        : "Collect " + money(difference))
  );
}
export function ReturnApprovals({ userId }: { userId: string }) {
  const { busy, locked, pending, submit, refresh, feedback } =
    useDeskPosting("approval");
  const [rows, set] = useState<Request[]>();
  const [notice, show] = useState("");
  async function load() {
    set((await call("requests")).items);
  }
  useEffect(() => {
    refresh(load);
  }, []);
  function decide(row: Request, approve: boolean) {
    const body: {
      waiver?: string;
      cardException?: { reference: string; reason: string; noCardRefund: true };
      reason?: string;
    } = {};
    if (approve) {
      if (!confirm(describe(row) + " for invoice " + row.invoice + "?")) return;
      if (row.late) {
        const waiver = prompt(
          "Record independent grounds for a late return under " +
            row.policy +
            " (deadline " +
            row.deadline +
            ")",
        )?.trim();
        if (!waiver) return;
        body.waiver = waiver;
      }
      if (
        row.originalCardPaise > 0 &&
        (!row.replacement || Number(row.differencePaise) < 0)
      ) {
        if (
          !confirm(
            "Original card payment " +
              money(row.originalCardPaise) +
              ". Have you independently verified that no terminal refund or chargeback exists and cash is authorized?",
          )
        )
          return;
        const reference = prompt(
          "Enter a separate cash exception reference.",
        )?.trim();
        if (!reference) return;
        const reason = prompt("Why is a cash payout necessary?")?.trim();
        if (!reason) return;
        body.cardException = { reference, reason, noCardRefund: true };
      }
    } else {
      const reason = prompt("Reason for declining this return")?.trim();
      if (!reason) return;
      body.reason = reason;
    }
    show("");
    submit(() => ({
      op: approve ? "authorize" : "declineReturn",
      id: row.id,
      version: row.version,
      body,
      saved(result) {
        const status =
          result.state === "REFUNDED"
            ? "Cash refund posted. Verify physical payment once."
            : result.state === "AUTHORIZED"
              ? "Exchange authorized. The cashier completes the handover."
              : "Return declined.";
        show(status + " Invoice " + row.invoice);
      },
      read: load,
      rejected: async (code) => {
        if (
          ["APPROVAL_INVALID", "ALREADY_DECIDED", "STALE_VERSION"].includes(
            code,
          )
        )
          await load();
      },
    }));
  }
  return (
    <section className="stack">
      <div className="row">
        <h2>Approvals</h2>
        <button
          className="soft"
          disabled={busy || pending}
          onClick={() => refresh(load)}
        >
          Refresh
        </button>
      </div>
      {feedback}
      {notice && <p role="status">{notice}</p>}
      <GuestCashHistory />
      <ReturnHistory administrator={userId} />
      <fieldset disabled={busy || locked} className="stack">
        {rows?.length === 0 && <p>No returns awaiting review.</p>}
        {rows?.map((row) => (
          <section className="box stack" key={row.id}>
            <h3>
              {row.qty} × {row.sku} · {money(Number(row.amount))}
            </h3>
            <p>
              Requested by {row.uid} · Expires {stamp(row.expires)}
            </p>
            <p>
              Invoice {row.invoice} · Request {row.id}
            </p>
            <p>
              Payment shift {row.payment_shift} · Refund shift{" "}
              {row.refund_shift}
            </p>
            <p>{row.reason}</p>
            {row.policy && (
              <p>
                {row.policy} · Through {row.deadline} IST
                {row.late ? " · Independent waiver required" : ""}
              </p>
            )}
            {row.originalCardPaise > 0 && (
              <p>Original card payment {money(row.originalCardPaise)}</p>
            )}
            {row.replacement && (
              <p>
                Replacement value {money(row.replacementPaise ?? undefined)}
              </p>
            )}
            <strong>{describe(row)}</strong>
            {row.uid === userId ? (
              <p>A different administrator must review this request.</p>
            ) : (
              <div className="row">
                <button className="soft" onClick={() => decide(row, false)}>
                  Decline return
                </button>
                <button onClick={() => decide(row, true)}>
                  {row.replacement ? "Authorize exchange" : "Approve return"}
                </button>
              </div>
            )}
          </section>
        ))}
      </fieldset>
    </section>
  );
}
