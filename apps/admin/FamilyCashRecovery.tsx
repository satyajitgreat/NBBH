import React, { useRef, useState } from "react";
import { call } from "../../packages/api-client/browser";
import { money, useTask } from "../../packages/ui/shared";
import { GuestCashHistory } from "./GuestCashHistory";
import { ReceiptLink } from "./ReceiptPreview";

type Order = {
  id: string;
  eventId: string;
  version: number;
  totalPaise: number;
  receiptId?: string;
  exception?: { id: string };
};
type Kind = "cash" | "payGuestRefund";
export type FamilyCashAction = (
  kind: Kind,
  order: Order,
  body: { amountPaise: number },
) => Promise<any>;

type Pending = {
  id: string;
  key: string;
  eventId: string;
  version: number;
  amount: number;
  kind: Kind;
  receiptId?: string;
  caseId?: string;
  change?: number;
  unseen?: boolean;
  confirmed?: string;
};

function matches(ref: Pending, result: any) {
  if (
    result?.id !== ref.id ||
    result.version !== ref.version + 1 ||
    result.eventId !== ref.eventId ||
    typeof result.receiptId !== "string" ||
    !result.receiptId
  )
    return false;
  if (ref.kind === "cash")
    return (
      result.state === "FUNDED" &&
      result.totalPaise === ref.amount &&
      result.changePaise === ref.change
    );
  return (
    result.receiptId === ref.receiptId &&
    !!ref.caseId &&
    Array.isArray(result.refundHistory) &&
    result.refundHistory.some(
      (entry: { id: string; amountPaise: number }) =>
        entry.id === ref.caseId && entry.amountPaise === ref.amount,
    )
  );
}

// This reference lives only on the current desk. A missing reply is never
// permission to post another payment. In particular, do not store the code.
export function useFamilyCashRecovery() {
  const [pending, recover] = useState<Pending>();
  const [sending, post] = useState(false);
  const inFlight = useRef(false);
  const { run, busy, alert, setError } = useTask();

  const submit: FamilyCashAction = async (kind, order, body) => {
    if (inFlight.current || pending)
      throw Error("Resolve the previous family payment first.");
    const ref: Pending = {
      kind,
      id: order.id,
      eventId: order.eventId,
      version: order.version,
      key: crypto.randomUUID(),
      amount: kind === "cash" ? order.totalPaise : body.amountPaise,
      ...(kind === "cash"
        ? { change: body.amountPaise - order.totalPaise }
        : { receiptId: order.receiptId, caseId: order.exception?.id }),
    };
    inFlight.current = true;
    post(true);
    try {
      const result = await call(kind, {
        id: ref.id,
        version: ref.version,
        key: ref.key,
        body,
      });
      if (!matches(ref, result)) throw Error("Cannot match this payment.");
      return result;
    } catch (error: any) {
      if (
        !error.status ||
        error.status >= 500 ||
        [408, 429].includes(error.status)
      )
        recover(ref);
      throw error;
    } finally {
      inFlight.current = false;
      post(false);
    }
  };

  async function check(ref: Pending) {
    recover({ ...ref, unseen: false });
    const { state, result } = await call("command", { id: ref.key });
    if (state === "NOT_SEEN") {
      recover({ ...ref, unseen: true });
      return;
    }
    if (state !== "SUCCEEDED" || !matches(ref, result))
      throw Error(
        "Cannot match this payment. Check the register with a supervisor.",
      );
    if (ref.kind === "cash") {
      recover({
        ...ref,
        confirmed:
          "Receipt " +
          result.receiptId +
          " · Cash recorded " +
          money(ref.amount) +
          " · Change " +
          money(ref.change),
      });
      return;
    }
    // A family may have received more than one disbursement. Check the
    // individual case and original receipt, never just the aggregate amount.
    const row = await call("guestCashHistory", { id: ref.id });
    const entry = row.cases?.find((x: { id: string }) => x.id === ref.caseId);
    if (
      row.orderId !== ref.id ||
      row.location !== ref.eventId ||
      row.receiptId !== ref.receiptId ||
      entry?.state !== "POSTED" ||
      !entry.paid ||
      !entry.recipientChecked ||
      entry.amountPaise !== ref.amount ||
      !entry.reference
    )
      throw Error(
        "Cannot match this refund. Check the signed payout slip and receipt with a supervisor.",
      );
    recover({
      ...ref,
      confirmed:
        "Refund recorded · " +
        money(ref.amount) +
        " · " +
        entry.reference +
        " · Receipt " +
        ref.receiptId,
    });
  }

  function finish() {
    setError("");
    recover(undefined);
  }
  const panel = pending && (
    <section className="box stack">
      <h2>Family payment status</h2>
      <p>
        Order {pending.id} · {pending.kind === "cash" ? "Collection" : "Refund"}{" "}
        {money(pending.amount)}
      </p>
      {pending.confirmed ? (
        <>
          <p role="status">{pending.confirmed}</p>
          <p>
            Compare the record with the cash and any signed slip. Do not collect
            or pay again.
          </p>
          {pending.kind === "cash" && (
            <ReceiptLink
              href={
                "/api/v1/orders/cash-receipt/" + encodeURIComponent(pending.id)
              }
            >
              Print verified cash receipt
            </ReceiptLink>
          )}
          <button type="button" onClick={finish}>
            Finish payment check
          </button>
        </>
      ) : (
        <>
          <p role="alert" className="error">
            Payment confirmation unavailable. Keep the cash aside. Do not
            collect or pay again.
          </p>
          {alert}
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => check(pending))}
          >
            Check family payment status
          </button>
          {pending.unseen && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                finish();
              }}
            >
              <p>
                No payment record yet. Processing may still be underway. Check
                again and compare guest cash history before proceeding.
              </p>
              <label>
                <input required type="checkbox" /> I checked the register and
                confirmed the cash position with a supervisor.
              </label>
              <button disabled={busy}>Return to queue after review</button>
            </form>
          )}
          <GuestCashHistory />
        </>
      )}
    </section>
  );
  return { panel, submit, sending };
}
