import {
  exchangeCash,
  exchangeDraftKey,
  currentExchangeDrafts,
  exchangeDeadline,
  timeLeft,
  validExchangeAmounts,
  type ExchangeDeadline,
} from "../../packages/exchange-cash";
import { ReceiptLink } from "./ReceiptPreview";
import React, { useEffect, useState } from "react";
import { call } from "../../packages/api-client/browser";
import { money } from "../../packages/ui/shared";
import { useDeskPosting } from "./useDeskPosting";

type Exchange = {
  id: string;
  version: number;
  expires: string;
  invoice: string;
  sku: string;
  qty: number;
  replacement: string;
  refundPaise: number;
  replacementPaise: number;
  differencePaise: number;
  approved: boolean | null;
  reason: string | null;
  replacementInvoice: string | null;
  replacementReceipt: string | null;
  cashReceivedPaise: number | null;
  changePaise: number | null;
  payoutReference: string | null;
};

type DisplayExchange = Exchange & ExchangeDeadline & { expired: boolean };
function remaining(row: DisplayExchange) {
  return timeLeft(row, Date.now(), performance.now());
}

type Receipt = {
  invoiceId: string;
  receiptId: string;
  cashReceivedPaise?: number;
  changePaise?: number;
  payoutReference?: string;
};

export function ExchangeQueue() {
  const { busy, submit, locked, pending, refresh, feedback } =
    useDeskPosting("exchange");
  const [rows, set] = useState<DisplayExchange[]>(),
    [notes, enter] = useState<Record<string, string>>({}),
    [receipt, show] = useState<Receipt>(),
    [stale, requireRefresh] = useState(false);

  async function load(inspect?: (items: Exchange[]) => void) {
    const started = Date.now();
    const monotonicStart = performance.now();
    try {
      const latest = await call("myExchanges");
      set(
        latest.items.map((x: Exchange) => {
          const row = {
            ...x,
            ...exchangeDeadline(
              x.expires,
              latest.serverTime,
              started,
              monotonicStart,
            ),
            expired: false,
          };
          row.expired = !(remaining(row) > 0);
          return row;
        }),
      );
      enter((current) => currentExchangeDrafts(current, latest.items));
      requireRefresh(false);
      inspect?.(latest.items);
    } catch (error) {
      requireRefresh(true);
      throw error;
    }
  }

  function checkTimes() {
    set((current) =>
      current?.map((x) =>
        x.expired || remaining(x) > 0 ? x : { ...x, expired: true },
      ),
    );
  }
  useEffect(() => {
    const open = rows?.filter(
      (x) => !x.expired && !x.replacementInvoice && x.approved !== false,
    );
    if (!open?.length) return;
    const delay = Math.min(2147483647, ...open.map(remaining));
    const timer = window.setTimeout(checkTimes, Math.max(1, Math.ceil(delay)));
    document.addEventListener("visibilitychange", checkTimes);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkTimes);
    };
  }, [rows]);

  const blocked = busy || locked || stale;
  function saved(quote: Exchange, result: Receipt) {
    const { id } = quote;
    show(result);
    // Keep every other customer's counted tender. A failed reload must not
    // present this receipt as a second instruction to collect or pay cash.
    set((current) =>
      current?.map((x) =>
        x.id !== id
          ? x
          : {
              ...x,
              replacementInvoice: result.invoiceId,
              replacementReceipt: result.receiptId,
              cashReceivedPaise: result.cashReceivedPaise ?? null,
              changePaise: result.changePaise ?? null,
              payoutReference: result.payoutReference ?? null,
            },
      ),
    );
    enter((current) => {
      const remaining = { ...current };
      delete remaining[exchangeDraftKey(quote)];
      return remaining;
    });
  }
  return (
    <section className="box stack">
      <h3>Exchange handover</h3>
      <p>
        Refresh after review. Check the returned books, replacement and cash
        difference together before confirming.
      </p>
      <button
        disabled={busy || pending}
        type="button"
        onClick={() => refresh(load)}
      >
        Refresh exchanges
      </button>
      {feedback}
      {stale && (
        <p role="alert">
          Refresh exchanges and check the original receipt before proceeding.
        </p>
      )}
      {receipt && !pending && (
        <p role="status">
          Latest replacement invoice {receipt.invoiceId} ·{" "}
          <ReceiptLink href={"/api/v1/receipts/" + receipt.receiptId + "/pdf"}>
            Print replacement receipt
          </ReceiptLink>
        </p>
      )}
      {rows?.length === 0 && <p>No exchanges to show.</p>}
      {rows?.map((x) => {
        const draft = exchangeDraftKey(x);
        const tender = exchangeCash(notes[draft] ?? "", x.differencePaise);
        const payoutReference =
          x.differencePaise < 0 ? notes[draft]?.trim() : undefined;
        const due =
          x.differencePaise > 0
            ? "Collect " + money(x.differencePaise)
            : x.differencePaise < 0
              ? "Pay back " + money(-x.differencePaise)
              : "Even exchange";
        const summary =
          x.differencePaise === 0
            ? "Even exchange"
            : (x.replacementInvoice
                ? x.differencePaise > 0
                  ? "Collected "
                  : "Paid back "
                : "Difference ") + money(Math.abs(x.differencePaise));
        return (
          <section key={x.id} className="box">
            <p>
              Original {x.invoice} · {x.qty} × {x.sku} for {x.replacement}
            </p>
            <p>
              Returned value {money(x.refundPaise)} · Replacement{" "}
              {money(x.replacementPaise)} ·{" "}
              {x.approved &&
              !x.replacementInvoice &&
              !x.expired &&
              !blocked &&
              validExchangeAmounts(x)
                ? due
                : summary}
            </p>
            {x.replacementInvoice ? (
              <p>
                {x.cashReceivedPaise != null && (
                  <>
                    Tendered {money(x.cashReceivedPaise)} · Change{" "}
                    {money(x.changePaise ?? undefined)} ·{" "}
                  </>
                )}
                {x.payoutReference && "Payout " + x.payoutReference + " · "}
                Issued invoice {x.replacementInvoice}{" "}
                {x.replacementReceipt && (
                  <ReceiptLink
                    href={"/api/v1/receipts/" + x.replacementReceipt + "/pdf"}
                  >
                    Reprint receipt
                  </ReceiptLink>
                )}
              </p>
            ) : x.approved === false ? (
              <p>Declined · {x.reason}</p>
            ) : !validExchangeAmounts(x) ? (
              <p role="alert">
                Inconsistent exchange amounts. Refresh and check the original
                receipt before handover.
              </p>
            ) : x.expired ? (
              <p role="status">
                Exchange quote expired. Refresh and check the return before
                taking cash or handing over books.
              </p>
            ) : !x.approved ? (
              <p>Awaiting approval</p>
            ) : (
              <fieldset className="stack" disabled={blocked}>
                {x.differencePaise > 0 && (
                  <label>
                    Exchange cash received in rupees
                    <input
                      inputMode="decimal"
                      autoComplete="off"
                      maxLength={14}
                      value={notes[draft] ?? ""}
                      onChange={(e) =>
                        enter({ ...notes, [draft]: e.target.value })
                      }
                    />
                    {!blocked &&
                      (tender ? (
                        <strong>
                          Return {money(tender.changePaise)} change
                        </strong>
                      ) : (
                        <span>Enter at least {money(x.differencePaise)} in 50-paise steps.</span>
                      ))}
                  </label>
                )}
                {x.differencePaise < 0 && (
                  <label>
                    Exchange payout reference
                    <input
                      value={notes[draft] ?? ""}
                      autoComplete="off"
                      maxLength={100}
                      onChange={(e) =>
                        enter({ ...notes, [draft]: e.target.value })
                      }
                    />
                    Use a separate disbursement slip for the difference.
                  </label>
                )}
                <button
                  disabled={
                    (x.differencePaise > 0 && !tender) ||
                    (x.differencePaise < 0 &&
                      !/^[\w.-]{1,100}$/.test(payoutReference ?? ""))
                  }
                  type="button"
                  onClick={() => {
                    if (!(remaining(x) > 0)) return checkTimes();
                    if (
                      !confirm(
                        "Invoice " +
                          x.invoice +
                          " · " +
                          x.qty +
                          " × " +
                          x.sku +
                          " for " +
                          x.replacement +
                          ". " +
                          due +
                          (tender
                            ? " · Return " +
                              money(tender.changePaise) +
                              " change"
                            : "") +
                          ". Confirm this handover?",
                      )
                    )
                      return;
                    // Confirmation may have stayed open beyond the expiry.
                    if (!(remaining(x) > 0)) return checkTimes();
                    submit(() => ({
                      op: "completeExchange",
                      id: x.id,
                      version: x.version,
                      body: {
                        verified: true,
                        payoutReference,
                        cashReceivedPaise: tender?.cashReceivedPaise,
                        differencePaise: x.differencePaise,
                      },
                      saved: (result) => saved(x, result),
                      async checkExchange() {
                        let confirmed = false;
                        await load((items) => {
                          const row = items.find((item) => item.id === x.id);
                          if (!row?.replacementInvoice || !row.replacementReceipt) return;
                          saved(x, {
                            invoiceId: row.replacementInvoice,
                            receiptId: row.replacementReceipt,
                            cashReceivedPaise: row.cashReceivedPaise ?? undefined,
                            changePaise: row.changePaise ?? undefined,
                            payoutReference: row.payoutReference ?? undefined,
                          });
                          confirmed = true;
                        });
                        return confirmed;
                      },
                      read: load,
                      rejected: async (code) => {
                        if (
                          [
                            "APPROVAL_INVALID",
                            "EXCHANGE_NOT_APPROVED",
                            "ALREADY_POSTED",
                            "QUOTE_EXPIRED",
                            "STALE_VERSION",
                            "SHIFT_CLOSED",
                            "STOCK_CONFLICT",
                          ].includes(code)
                        ) {
                          requireRefresh(true);
                          await load();
                        }
                      },
                    }));
                  }}
                >
                  Complete exchange
                </button>
              </fieldset>
            )}
          </section>
        );
      })}
    </section>
  );
}
