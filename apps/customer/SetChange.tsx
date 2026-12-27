import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { money, stamp, Lines } from "../../packages/ui/shared";
export function SetChange({
  order,
  apply,
  run,
  busy,
}: {
  order: any;
  apply: (o: any) => void;
  run: (task: () => Promise<unknown>) => Promise<void>;
  busy: boolean;
}) {
  const [child, choose] = useState(1),
    [phrase, write] = useState(""),
    [result, set] = useState<any>(),
    [message, say] = useState("");
  const approved = order.state === "APPROVED";
  const row = { id: order.id, version: order.version };
  function clear() {
    set(undefined);
    say("");
  }
  function preview(skuId?: string) {
    run(async () => {
      clear();
      try {
        set(
          await call("previewGuestChange", {
            ...row,
            body: { phrase, childNumber: child, skuId },
          }),
        );
      } catch (e: any) {
        if (e.code === "OUT_OF_SCOPE")
          say(
            "I can only help with NAVIN BHARATI BOOK HOUSE orders and services. Use one exact title or SKU from this set.",
          );
        else if (e.code === "NO_ITEMS")
          say("Keep at least one item in each set.");
        else if (e.code === "REQUOTE_REQUIRED")
          say("Use a new quote to add items after approval.");
        else throw e;
      }
    });
  }
  return (
    <details className="box">
      <summary data-guide="change">Review a change by title or SKU</summary>
      <fieldset className="stack" disabled={busy}>
        <p>
          Enter “remove” followed by the exact title or SKU. You can also write “BK3 हटाएँ” or “BK3 বাদ দিন”.{" "}
          {approved
            ? "A confirmed change releases all holds for a fresh review."
            : "Use “restore” to add back a title removed from this set."}
        </p>
        {order.childGroups && (
          <label>
            Set to change
            <select
              value={child}
              onChange={(e) => {
                clear();
                choose(Number(e.target.value));
              }}
            >
              {order.childGroups.map((x: any, i: number) => (
                <option key={i} value={i + 1}>
                  Child {i + 1} · {x.classLabel} · {x.language2}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Change request
          <input
            autoComplete="off"
            value={phrase}
            maxLength={100}
            onChange={(e) => {
              clear();
              write(e.target.value);
            }}
          />
        </label>
        <button
          type="button"
          disabled={!phrase.trim()}
          onClick={() => preview()}
        >
          Preview set change
        </button>
        {message && <p role="alert">{message}</p>}
        {result?.choices.length > 0 && (
          <div>
            <p>Which edition?</p>
            {result.choices.map((x: any) => (
              <button
                key={x.skuId}
                type="button"
                onClick={() => preview(x.skuId)}
              >
                {x.title} · {x.skuId} · {x.edition} · {money(x.pricePaise)}
              </button>
            ))}
          </div>
        )}
        {result?.preview && (
          <section className="stack" role="status">
            <strong>
              Child {child} ·{" "}
              {result.intent === "REMOVE_ITEM" ? "Remove" : "Restore"}{" "}
              {result.item.quantity} × {result.item.title} · {result.item.skuId}{" "}
              · {result.item.edition}
            </strong>
            {result.preview.groups.map((g: any, i: number) => (
              <section key={i}>
                <h4>Child {i + 1} after change</h4>
                <Lines items={g.items} />
              </section>
            ))}
            <p>
              Previous {money(result.originalPaise)} · Revised{" "}
              {money(result.preview.totalPaise)} · Difference{" "}
              {money(result.preview.totalPaise - result.originalPaise)}
            </p>
            <small>
              Review by {stamp(result.expiresAt)}. You will still need to accept
              the updated quote.
            </small>
            <button
              type="button"
              onClick={() =>
                run(async () => {
                  try {
                    apply(
                      await call("confirmGuestChange", {
                        ...row,
                        body: { reviewed: true, proposalId: result.proposalId },
                      }),
                    );
                  } catch (e: any) {
                    clear();
                    if (
                      [
                        "REPRICE_REQUIRED",
                        "PROPOSAL_EXPIRED",
                        "STALE_VERSION",
                      ].includes(e.code)
                    )
                      say(
                        "This preview is out of date. Check the current order and preview again.",
                      );
                    else throw e;
                  }
                })
              }
            >
              {approved
                ? "Release holds and request revised quote"
                : "Apply to draft quote"}
            </button>
            <button type="button" onClick={clear}>
              Discard preview
            </button>
          </section>
        )}
      </fieldset>
    </details>
  );
}
