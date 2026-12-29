import React, { useState } from "react";
import { call } from "../../packages/api-client/browser";
import { money, useTask } from "../../packages/ui/shared";
import { ReceiptLink } from "./ReceiptPreview";
import { LookupPanel } from "./LookupPanel";

export function GuestCashHistory() {
  return (
    <LookupPanel title="Guest cash history">
      {(signal) => <CashSearch signal={signal} />}
    </LookupPanel>
  );
}

function CashSearch({ signal }: { signal: AbortSignal }) {
  const { run, busy, alert } = useTask();
  const [key, enter] = useState(""),
    [row, show] = useState<any>();
  return (
    <>
      <p>
        After an interruption, compare this record with the customer receipt and
        signed payout slip. A posted entry must never be paid twice.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          show(undefined);
          run(async () =>
            show(await call("guestCashHistory", { id: key.trim(), signal })),
          );
        }}
      >
        <label>
          Guest order or receipt ID
          <input
            required
            disabled={busy}
            maxLength={36}
            value={key}
            onChange={(e) => {
              show(undefined);
              enter(e.target.value);
            }}
          />
        </label>
        <button disabled={busy || !/^[a-f0-9-]{36}$/i.test(key.trim())}>
          Check guest cash
        </button>
      </form>
      {alert}
      {row && (
        <section>
          <h4>
            {row.location} · {row.state}
          </h4>
          <p>
            Order {row.orderId} · Receipt {row.receiptId}
          </p>
          <p>
            Collected by {row.cashier} · {new Date(row.at).toLocaleString()}
          </p>
          <p>
            Tendered {money(row.tenderPaise)} · Change {money(row.changePaise)}{" "}
            · Receipt {money(row.amountPaise)}
          </p>
          <ReceiptLink
            href={
              "/api/v1/orders/cash-receipt/" + encodeURIComponent(row.orderId)
            }
          >
            Print original cash receipt (PDF)
          </ReceiptLink>
          <strong>Posted guest refunds {money(row.refundedPaise)}</strong>
          <p>
            Returns of collected books appear separately in Return payments and
            vouchers.
          </p>
          {row.cases.map((x: any) => (
            <div key={x.id} className="box">
              <p>
                {x.state} · {money(x.amountPaise)} · Request {x.id}
              </p>
              {x.paid && (
                <p>
                  Recorded by {x.cashier} · {new Date(x.paid).toLocaleString()}{" "}
                  · Reference {x.reference} ·{" "}
                  {x.recipientChecked
                    ? "Recipient code verified"
                    : "Earlier record without a code"}
                </p>
              )}
            </div>
          ))}
        </section>
      )}
    </>
  );
}
