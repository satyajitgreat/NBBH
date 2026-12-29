import React, { useState, useEffect } from "react";
import { call } from "../../packages/api-client";
import { useTask } from "../../packages/ui/shared";
export function GuestAccess({user}: {user: string}) {
  const visibility = React.useRef(0);
  const { run, busy, alert } = useTask(),
    [rows, set] = useState<any[]>([]),
    [ticket, show] = useState<any>();
  async function refresh() {
    set((await call("guestAccessDesk")).items);
  }
  useEffect(() => {
    const hide = () => {
      visibility.current++;
      show(undefined);
    };
    const timer = ticket ? setTimeout(hide, 60000) : undefined;
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", hide);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [ticket]);
  const fields = (
    <>
      <label>
        Recovery evidence reference
        <input name="evidence" required maxLength={100} />
      </label>
      <label>
        Reason
        <textarea required name="reason" minLength={3} />
      </label>
    </>
  );
  return (
    <details
      className="box"
      onToggle={(e) => {
        if (!e.currentTarget.open) {
          visibility.current++;
          show(undefined);
        }
      }}
    >
      <summary data-guide="guestAccessDesk">Lost guest access</summary>
      <p>
        Use only if both session and restore code are lost. Verify the original
        receipt and claimant in person. Enter record references only. Keep
        personal details and codes out of notes.
      </p>
      <fieldset className="stack" disabled={busy}>
        <button onClick={() => run(refresh)}>Refresh recovery cases</button>
        {alert}
        {ticket && (
          <section className="bill no-print">
            <strong>Give this code privately to the verified customer</strong>
            <p>Order {ticket.order}</p>
            <code style={{ overflowWrap: "anywhere" }}>{ticket.secret}</code>
            <p>
              Single use until {new Date(ticket.validUntil).toLocaleString()}.
              This view clears in one minute. A lost code requires another
              independent review.
            </p>
            <button onClick={() => show(undefined)}>Hide code</button>
          </section>
        )}
        <form
          className="stack"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget,
              data = Object.fromEntries(new FormData(form));
            if (
              confirm(
                "Invalidate the pickup code and freeze collection and refunds?",
              )
            )
              run(async () => {
                show(undefined);
                await call("holdGuestAccess", {
                  body: { ...data, amountPaise: Number(data.amountPaise) },
                });
                form.reset();
                await refresh();
              });
          }}
        >
          {["Order ID", "Receipt ID", "Event ID", "Receipt total in paise"].map(
            (label, i) => (
              <label key={label}>
                {label}
                <input
                  name={["orderId", "receiptId", "eventId", "amountPaise"][i]}
                  required
                  type={i === 3 ? "number" : "text"}
                  min={1}
                />
              </label>
            ),
          )}
          {fields}
          <button>Pause pickup for verification</button>
        </form>
        {rows.map((r) => (
          <section className="box" key={r.id}>
            <strong>
              {r.event} · {r.status} · {r.order_id}
            </strong>
            <p>
              {r.maker} · {r.evidence} · {r.reason}
            </p>
            {r.reviewer ? (
              <p>
                {r.reviewer} · {r.decision}
              </p>
            ) : r.maker === user ? (
              <p>Another administrator must independently review this request.</p>
            ) : (
              <form
                className="stack"
                autoComplete="off"
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = Object.fromEntries(
                      new FormData(e.currentTarget),
                    ),
                    approve = data.action === "issue";
                  if (
                    confirm(
                      approve
                        ? "Replace all previous access with a single-use code?"
                        : "Remove the hold and retain previous access?",
                    )
                  )
                    run(async () => {
                      show(undefined);
                      const revision = visibility.current;
                      const result = await call("reviewGuestAccess", {
                        id: r.id,
                        body: {
                          approve,
                          evidence: data.evidence,
                          reason: data.reason,
                        },
                      });
                      if (result.secret && !document.hidden && visibility.current === revision)
                        show({ ...result, order: r.order_id });
                      await refresh();
                    });
                }}
              >
                <p>
                  A second administrator must independently verify the customer
                  before issuing a code.
                </p>
                {fields}
                <label>
                  Decision
                  <select required defaultValue="" name="action">
                    <option value="">Choose</option>
                    <option value="issue">Issue 15-minute restore code</option>
                    <option value="decline">Decline and lift hold</option>
                  </select>
                </label>
                <button>Record recovery decision</button>
              </form>
            )}
          </section>
        ))}
      </fieldset>
    </details>
  );
}
