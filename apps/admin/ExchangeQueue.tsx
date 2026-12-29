import { exchangeCash } from "../../packages/exchange-cash";
import { ReceiptLink } from "./ReceiptPreview";
import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { money, useTask } from "../../packages/ui/shared";
export function ExchangeQueue() {
  const { run, busy, alert } = useTask(),
    [rows, set] = useState<any[]>([]),
    [notes, enter] = useState<Record<string, string>>({}),
    [receipt, show] = useState<any>(),
    [uncertain, verify] = useState<{ id: string; version: number; body: object; key: string }>();
  async function load() {
    const items = (await call("myExchanges")).items;
    set(items);
    if (uncertain) {
      const row = items.find((r: any) => r.id === uncertain.id);
      if (row?.replacementInvoice && row.replacementReceipt) {
        show({ invoiceId: row.replacementInvoice, receiptId: row.replacementReceipt });
      }
      if (row?.replacementInvoice || row?.approved === false) verify(undefined);
    }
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
      {uncertain && (
        <p role="alert">
          Exchange {uncertain.id} could not be confirmed. Do not repeat the handover
          or payment. Refresh exchanges and check the return history before continuing.
        </p>
      )}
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
            ) : uncertain?.id === x.id ? (
              <button type="button" disabled={busy} onClick={() => {
                if (!confirm("Resend the same exchange record only? Do not exchange goods or cash again.")) return;
                run(async () => {
                  const result = await call("completeExchange", uncertain);
                  set(old => old.filter(row => row.id !== x.id));
                  show(result);
                  verify(undefined);
                  await load();
                });
              }}>
                Retry original exchange record
              </button>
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
                    busy || !!uncertain ||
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
                        show(undefined);
                        const request = {
                          key: crypto.randomUUID(),
                          id: x.id,
                          version: x.version,
                          body: {
                            verified: true,
                            payoutReference,
                            cashReceivedPaise: tender?.cashReceivedPaise,
                            differencePaise: x.differencePaise,
                          },
                        };
                        const result = await call("completeExchange", request).catch((error) => {
                          if (!error?.status || error.status >= 500 || error.status === 408) {
                            verify(request);
                            set([]);
                            enter({});
                          }
                          throw error;
                        });
                        // A failed refresh must never offer a second handover.
                        set((old) => old.filter((row) => row.id !== x.id));
                        show(result);
                        enter((old) => ({ ...old, [x.id]: "" }));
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
