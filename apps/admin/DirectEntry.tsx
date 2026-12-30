import { requireExplicitAction } from "./explicitAction";
import React, { useState } from "react";
import { call } from "../../packages/api-client/browser";
import { money, stamp } from "../../packages/ui/shared";
import { useDeskPosting } from "./useDeskPosting";
import { ReturnHistory } from "./ReturnHistory";
import { ExchangeQueue } from "./ExchangeQueue";

const entries = {
  Return: {
    op: "refund",
    desk: "return",
    fields: ["invoiceId", "skuId", "quantity", "reason"],
  },
  Receive: {
    op: "receive",
    desk: "receive",
    fields: ["skuId", "quantity", "reference"],
  },
  Seal: { op: "seal", desk: "seal", fields: ["recipeId", "bagId"] },
} as const;
const fields = {
  invoiceId: "Original invoice ID",
  skuId: "SKU",
  quantity: "Quantity",
  reference: "Delivery reference",
  recipeId: "Booklist recipe ID",
  bagId: "New bag ID",
  reason: "Reason for return",
};
type Eligibility = {
  postedAt: string;
  originalCashier: boolean;
  originalCardPaise: number;
  window: null | {
    policy: string;
    deadline: string;
    late: boolean;
    mode: string;
  };
  items: Array<{
    skuId: string;
    issued: number;
    returned: number;
    remainingPaise: number;
    pending: boolean;
  }>;
};

export function DirectEntry({ view }: { view: keyof typeof entries }) {
  const config = entries[view],
    returning = view === "Return";
  const { feedback, busy, locked, run, submit } = useDeskPosting(config.desk);
  const [eligible, preview] = useState<Eligibility>();
  const [notice, record] = useState("");
  const readEligibility = (form: HTMLFormElement) => {
    const fields = new FormData(form);
    const body = {
      invoiceId: fields.get("invoiceId"),
      receiptId: fields.get("receiptId"),
    };
    preview(undefined);
    run(async () => {
      const result = await call("returnEligibility", { body });
      // The controls stay locked throughout this lookup. Drop results if the
      // operator navigated away before the response arrived.
      if (form.isConnected) preview(result);
    });
  };
  return (
    <>
      <section className="box stack">
        <h2>{view}</h2>
        {feedback}
        <form onKeyDown={requireExplicitAction}
          autoComplete="off"
          onChange={() => record("")}
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const body: Record<string, FormDataEntryValue | number> =
              Object.fromEntries(new FormData(form));
            if (body.quantity) body.quantity = Number(body.quantity);
            if (returning)
              for (const key of ["replacementSkuId", "receiptId"])
                if (!body[key]) delete body[key];
            submit(() => ({
              op: config.op,
              body,
              saved(result) {
                form.reset();
                preview(undefined);
                if (view === "Return") {
                  const replacement =
                    result.replacementPaise == null
                      ? ""
                      : " · Replacement " + money(result.replacementPaise);
                  record(
                    "Request " +
                      result.id +
                      " · Returned value " +
                      money(result.refundPaise) +
                      replacement +
                      " · Awaiting independent review",
                  );
                } else if (view === "Seal")
                  record("Bag " + result.bagId + " · " + result.recipeId);
                else
                  record(
                    result.quantity +
                      " × " +
                      result.skuId +
                      " · Delivery " +
                      result.reference,
                  );
              },
              read: async () => {},
            }));
          }}
        >
          <fieldset disabled={busy || locked} className="stack">
            {config.fields.map((name) => (
              <label key={name}>
                {fields[name]}
                <input
                  name={name}
                  type={name === "quantity" ? "number" : "text"}
                  required
                  min={name === "quantity" ? 1 : undefined}
                  max={name === "quantity" ? 100000 : undefined}
                  maxLength={name === "reason" ? 300 : 100}
                  minLength={name === "reason" ? 3 : undefined}
                  onChange={() => {
                    if (name === "invoiceId") preview(undefined);
                  }}
                />
              </label>
            ))}
            {returning && (
              <>
                <p>
                  Check the original sale at this location. Keep returned copies
                  in inspection. Return requests expire after 15 minutes and
                  exchanges after 5 minutes.
                </p>
                <label>
                  Original receipt ID for guest orders and sales by another
                  cashier
                  <input
                    name="receiptId"
                    maxLength={100}
                    onChange={() => preview(undefined)}
                  />
                </label>
                <button
                  type="button"
                  onClick={(e) => readEligibility(e.currentTarget.form!)}
                >
                  Check receipt and eligible items
                </button>
                {eligible && (
                  <section className="box">
                    <p>
                      Sold {stamp(eligible.postedAt)} ·{" "}
                      {eligible.originalCashier
                        ? "Your sale"
                        : "Another cashier at this location"}
                    </p>
                    {eligible.window && (
                      <p>
                        {eligible.window.policy} · Through{" "}
                        {eligible.window.deadline} IST ·{" "}
                        {eligible.window.late
                          ? eligible.window.mode === "BLOCK"
                            ? "Window closed"
                            : "Late return requires a waiver"
                          : "Within return window"}
                      </p>
                    )}
                    {eligible.originalCardPaise > 0 && (
                      <p role="status">
                        Original card payment{" "}
                        {money(eligible.originalCardPaise)}. Check the terminal
                        before requesting cash. A verified exception is
                        required.
                      </p>
                    )}
                    {eligible.items.map((x) => (
                      <p key={x.skuId}>
                        {x.skuId} · Issued {x.issued} · Returned {x.returned} ·
                        Remaining value {money(x.remainingPaise)}{" "}
                        {x.pending ? (
                          "Under review"
                        ) : x.issued > x.returned ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              const elements =
                                event.currentTarget.form!.elements;
                              (
                                elements.namedItem("skuId") as HTMLInputElement
                              ).value = x.skuId;
                              (
                                elements.namedItem(
                                  "quantity",
                                ) as HTMLInputElement
                              ).value = "1";
                              record("");
                            }}
                          >
                            Select {x.skuId}
                          </button>
                        ) : (
                          "Fully returned"
                        )}
                      </p>
                    ))}
                  </section>
                )}
                <label>
                  Replacement SKU for an exchange (same quantity)
                  <input name="replacementSkuId" maxLength={100} />
                </label>
              </>
            )}
            <button>
              {returning ? "Request approval" : "Confirm " + view.toLowerCase()}
            </button>
          </fieldset>
        </form>
        {notice && (
          <div role="status">
            <b>Recorded</b>
            <p>{notice}</p>
          </div>
        )}
      </section>
      {returning && (
        <>
          <ReturnHistory />
          <ExchangeQueue />
        </>
      )}
    </>
  );
}
