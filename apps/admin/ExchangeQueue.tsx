import { exchangeCash } from "../../packages/exchange-cash";
import { ReceiptLink } from "./ReceiptPreview";
import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { money, useTask } from "../../packages/ui/shared";
export function ExchangeQueue() {
  const { run, busy, alert } = useTask(),
    [rows, set] = useState<any[]>([]),
    [notes, enter] = useState<Record<string, string>>({}),
    [receipt, show] = useState<any>();
  async function load() {
    set((await call("myExchanges")).items);
  }
  return (
    <section className="box">
      <h3>Exchange handover</h3>
      <p>
        Refresh after review or an interrupted response. A replacement posts
        only when you confirm the handover and cash difference.
      </p>
      <button disabled={busy} type="button" onClick={() => run(load)}>
        Refresh exchanges
      </button>
      {alert}
      {receipt && (
        <p role="status">
          Issued invoice {receipt.invoiceId} ·{" "}
          <ReceiptLink href={"/api/v1/receipts/" + receipt.receiptId + "/pdf"}>
            Print replacement receipt
          </ReceiptLink>
        </p>
      )}
      {rows.map((x) => {
        const tender = exchangeCash(notes[x.id] ?? "", x.differencePaise);
        const payoutReference =
          x.differencePaise < 0 ? notes[x.id]?.trim() : undefined;
        const due =
          x.differencePaise > 0
            ? "Collect " + money(x.differencePaise)
            : x.differencePaise < 0
              ? "Pay back " + money(-x.differencePaise)
              : "Even exchange";
        return (
          <section key={x.id} className="box">
            <p>
              Original {x.invoice} · {x.qty} × {x.sku} for {x.replacement}
            </p>
            <p>
              Returned value {money(x.refundPaise)} · Replacement{" "}
              {money(x.replacementPaise)} · {due}
            </p>
            {x.replacementInvoice ? (
              <p>
                {x.cashReceivedPaise != null && (
                  <>
                    Tendered {money(x.cashReceivedPaise)} · Change{" "}
                    {money(x.changePaise)} ·{" "}
                  </>
                )}
                {x.payoutReference && "Payout " + x.payoutReference + " · "}
                Issued invoice {x.replacementInvoice}{" "}
                {x.replacementReceipt && (
                  <ReceiptLink href={"/api/v1/receipts/" + x.replacementReceipt + "/pdf"}>
                    Reprint receipt
                  </ReceiptLink>
                )}
              </p>
            ) : x.approved === false ? (
              <p>Declined · {x.reason}</p>
            ) : !x.approved ? (
              <p>Awaiting approval</p>
            ) : (
              <>
                {x.differencePaise > 0 && (
                  <label>
                    Exchange cash received in rupees
                    <input
                      inputMode="decimal"
                      value={notes[x.id] ?? ""}
                      onChange={(e) =>
                        enter({ ...notes, [x.id]: e.target.value })
                      }
                    />
                    {tender ? (
                      <strong>Return {money(tender.changePaise)} change</strong>
                    ) : (
                      <span>Enter at least {money(x.differencePaise)}.</span>
                    )}
                  </label>
                )}
                {x.differencePaise < 0 && (
                  <label>
                    Exchange payout reference
                    <input
                      value={notes[x.id] ?? ""}
                      maxLength={100}
                      onChange={(e) =>
                        enter({ ...notes, [x.id]: e.target.value })
                      }
                    />
                    Use a separate disbursement slip for the difference.
                  </label>
                )}
                <button
                  disabled={
                    busy ||
                    (x.differencePaise > 0 && !tender) ||
                    (x.differencePaise < 0 &&
                      !/^[\w.-]{1,100}$/.test(payoutReference ?? ""))
                  }
                  type="button"
                  onClick={() => {
                    if (
                      confirm(
                        "Check the returned goods, receipt and replacement. " +
                          due +
                          (tender
                            ? " · Return " +
                              money(tender.changePaise) +
                              " change"
                            : "") +
                          ". Confirm this handover?",
                      )
                    )
                      run(async () => {
                        const result = await call("completeExchange", {
                          id: x.id,
                          version: x.version,
                          body: {
                            verified: true,
                            payoutReference,
                            cashReceivedPaise: tender?.cashReceivedPaise,
                            differencePaise: x.differencePaise,
                          },
                        });
                        show(result);
                        enter({});
                        await load();
                      });
                  }}
                >
                  Complete exchange
                </button>
              </>
            )}
          </section>
        );
      })}
    </section>
  );
}
