import { requireExplicitAction } from "./explicitAction";
import React, { useEffect, useRef, useState } from "react";
import { call } from "../../packages/api-client/browser";
import { useDeskPosting } from "./useDeskPosting";
import { money, paise } from "../../packages/ui/shared";

type Filters = { q: string; scope: string; page: number };
const firstPage: Filters = { q: "", scope: "all", page: 1 };
type Case = {
  id: string;
  order_id: string;
  event: string;
  status: string;
  created: string;
  maker: string;
  evidence: string;
  reason: string;
  reviewer: string | null;
  decision: string | null;
};
type Ticket = { order: string; secret: string; validUntil: string };

const reference = /^[\w.-]{1,100}$/;
const recordId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function RecoveryForm({
  row,
  holdRef,
  send,
}: {
  row?: Case;
  holdRef?: React.Ref<HTMLFormElement>;
  send: (body: Record<string, unknown>, row?: Case) => void;
}) {
  const [error, mark] = useState<{ field: string; message: string }>();
  const errorId = React.useId();
  function field(name: string) {
    return {
      name,
      required: true,
      "aria-invalid": error?.field === name || undefined,
      "aria-describedby": error?.field === name ? errorId : undefined,
    };
  }
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      data = new FormData(form);
    const read = (name: string) => String(data.get(name) ?? "").trim();
    function invalid(name: string, message: string) {
      mark({ field: name, message });
      const control = form.elements.namedItem(name);
      if (control instanceof HTMLElement) control.focus();
    }
    const evidence = read("evidence"),
      reason = read("reason");
    if (!reference.test(evidence))
      return invalid(
        "evidence",
        "Use a record reference with letters A–Z, numbers, dots, underscores or hyphens.",
      );
    if (reason.length < 3 || reason.length > 300)
      return invalid("reason", "Enter a reason of 3 to 300 characters.");
    if (row) {
      const decision = read("action");
      if (decision !== "issue" && decision !== "decline")
        return invalid("action", "Choose a decision.");
      const approve = decision === "issue";
      if (approve && evidence.toUpperCase() === row.evidence.toUpperCase())
        return invalid(
          "evidence",
          "Use a different evidence reference for an independent approval.",
        );
      if (
        confirm(
          approve
            ? "Replace all previous access with a single-use code?"
            : "Remove the hold and retain previous access?",
        )
      )
        send({ approve, evidence, reason }, row);
      return;
    }
    const orderId = read("orderId").toLowerCase(),
      receiptId = read("receiptId").toLowerCase(),
      eventId = read("eventId");
    if (!recordId.test(orderId))
      return invalid(
        "orderId",
        "Enter the complete order ID, including hyphens.",
      );
    if (!recordId.test(receiptId))
      return invalid(
        "receiptId",
        "Enter the complete receipt ID, including hyphens.",
      );
    if (!reference.test(eventId))
      return invalid(
        "eventId",
        "Check the event ID. It must match the school event on the receipt.",
      );
    let amountPaise: number;
    try {
      amountPaise = paise(read("amountRupees"));
    } catch {
      return invalid(
        "amountRupees",
        "Enter the receipt total in rupees with up to two decimal places.",
      );
    }
    if (amountPaise < 1 || amountPaise > 1e12)
      return invalid(
        "amountRupees",
        "The receipt total must be positive and within the order limit.",
      );
    if (
      confirm(
        "Pause pickup and refunds for " +
          money(amountPaise) +
          " at " +
          eventId +
          "? The current pickup code will stop working.",
      )
    )
      send({ orderId, receiptId, eventId, amountPaise, evidence, reason });
  }
  return (
    <form onKeyDown={requireExplicitAction}
      className="stack"
      autoComplete="off"
      ref={holdRef}
      onSubmit={submit}
      onChange={() => mark(undefined)}
      onReset={() => mark(undefined)}
    >
      {row ? (
        <p>
          A second administrator must independently verify the customer before
          issuing a code.
        </p>
      ) : (
        <>
          <label>
            Order ID
            <input {...field("orderId")} />
          </label>
          <label>
            Receipt ID
            <input {...field("receiptId")} />
          </label>
          <label>
            Event ID
            <input {...field("eventId")} maxLength={100} />
          </label>
          <label>
            Receipt total (₹)
            <input
              {...field("amountRupees")}
              inputMode="decimal"
              placeholder="150.25"
            />
          </label>
          <small>
            Copy the order total in rupees from the receipt. Leave out the
            currency symbol and commas.
          </small>
        </>
      )}
      <label>
        Recovery evidence reference
        <input {...field("evidence")} maxLength={100} />
      </label>
      <label>
        Reason
        <textarea {...field("reason")} minLength={3} maxLength={300} />
      </label>
      {row && (
        <label>
          Decision
          <select {...field("action")} defaultValue="">
            <option value="">Choose</option>
            <option value="issue">Issue 15-minute restore code</option>
            <option value="decline">Decline and lift hold</option>
          </select>
        </label>
      )}
      {error && (
        <p role="alert" className="error" id={errorId}>
          {error.message}
        </p>
      )}
      <button>
        {row ? "Record recovery decision" : "Pause pickup for verification"}
      </button>
    </form>
  );
}

export function GuestAccess({ user }: { user: string }) {
  const { busy, pending, locked, submit, refresh, feedback, setError } =
    useDeskPosting("familyAccess");
  const [rows, set] = useState<Case[]>([]),
    [draft, edit] = useState(firstPage),
    [loaded, remember] = useState<{ page: number; hasMore: boolean }>(),
    current = useRef(firstPage),
    [stale, markStale] = useState(false),
    [ticket, show] = useState<Ticket>(),
    [notice, inform] = useState(""),
    view = useRef(0),
    panel = useRef<HTMLDetailsElement>(null),
    hold = useRef<HTMLFormElement>(null);

  function active(stamp: number) {
    return view.current === stamp && panel.current?.open && !document.hidden;
  }
  function leave() {
    view.current++;
    show(undefined);
    inform("");
    set([]);
    setError("");
    remember(undefined);
    current.current = firstPage;
    edit(firstPage);
    panel.current?.querySelectorAll("form").forEach((form) => form.reset());
  }
  useEffect(() => {
    // A response can arrive after the operator leaves a shared counter.
    document.addEventListener("visibilitychange", leave);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", leave);
      window.removeEventListener("pagehide", leave);
    };
  }, []);
  useEffect(() => {
    if (!ticket) return;
    const timer = setTimeout(() => show(undefined), 60000);
    return () => clearTimeout(timer);
  }, [ticket]);

  async function load() {
    const stamp = view.current;
    if (!active(stamp)) return;
    set([]);
    remember(undefined);
    const { q, scope, page } = current.current;
    try {
      const result = await call("guestAccessDesk", {
        query: { q, scope, page: String(page) },
      });
      if (active(stamp)) {
        set(result.items);
        remember({ page, hasMore: result.hasMore });
        markStale(false);
      }
    } catch (error) {
      if (active(stamp)) markStale(true);
      throw error;
    }
  }
  function change(filters: Filters) {
    if (busy || locked) return;
    edit(filters);
    current.current = filters;
    show(undefined);
    inform("");
    refresh(load);
  }
  function revise(filters: Filters) {
    edit(filters);
    set([]);
    remember(undefined);
    show(undefined);
  }
  const blocked = busy || locked || stale;
  function send(body: Record<string, unknown>, row?: Case) {
    if (blocked || row?.maker === user) return;
    const stamp = view.current;
    show(undefined);
    inform("");
    submit(() => ({
      op: row ? "reviewGuestAccess" : "holdGuestAccess",
      id: row?.id,
      body,
      saved(result) {
        if (!row) hold.current?.reset();
        if (!active(stamp)) return;
        if (!row) {
          inform(
            "Pickup paused. A second administrator must review this case. Request " +
              result.id,
          );
          return;
        }
        if (!body.approve) {
          inform("Review declined. The hold was removed.");
          return;
        }
        // Replays confirm the original command without reissuing a secret.
        if (result.secret && result.validUntil) {
          show({
            order: row.order_id,
            secret: result.secret,
            validUntil: result.validUntil,
          });
        } else {
          inform(
            "Approval recorded. The code cannot be shown again. A lost code requires another independent review.",
          );
        }
      },
      read: load,
      async rejected(code) {
        if (
          ["STALE_VERSION", "CHECK_PAID_ORDER", "INDEPENDENT_REVIEW"].includes(
            code,
          )
        )
          await load();
      },
    }));
  }

  return (
    <details
      ref={panel}
      className="box no-print"
      onToggle={(e) => {
        if (!e.currentTarget.open) leave();
      }}
    >
      <summary
        data-guide="guestAccessDesk"
        onClick={() => {
          if (panel.current?.open) leave();
        }}
      >
        Lost guest access
      </summary>
      <p>
        Use only if both session and restore code are lost. Verify the original
        receipt and claimant in person. Enter record references only. Keep
        personal details and codes out of notes.
      </p>
      <fieldset className="stack" disabled={busy}>
        <button
          disabled={pending}
          onClick={() => {
            show(undefined);
            inform("");
            edit(current.current);
            refresh(load);
          }}
        >
          Refresh recovery cases
        </button>
        <form
          className="stack"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            change({ ...draft, q: draft.q.trim(), page: 1 });
          }}
        >
          <label>
            Find recovery by school, order or request
            <input
              maxLength={100}
              disabled={locked}
              value={draft.q}
              onChange={(event) => revise({ ...draft, q: event.target.value })}
            />
          </label>
          <label>
            Recovery status
            <select
              disabled={locked}
              value={draft.scope}
              onChange={(event) =>
                revise({ ...draft, scope: event.target.value })
              }
            >
              <option value="all">All cases</option>
              <option value="open">Awaiting review</option>
              <option value="ready">I can review</option>
            </select>
          </label>
          <div className="actions">
            <button disabled={locked}>Find recovery cases</button>
            <button
              disabled={locked}
              className="light"
              type="button"
              onClick={() => change(firstPage)}
            >
              Reset recovery filters
            </button>
          </div>
        </form>
        {loaded && (
          <>
            <p role="status">
              {rows.length === 0
                ? "No cases on this page."
                : rows.length +
                  " on this page. Oldest pending cases first."}{" "}
              Page {loaded.page}
            </p>
            <div className="actions">
              <button
                disabled={locked || loaded.page === 1}
                type="button"
                onClick={() =>
                  change({ ...current.current, page: loaded.page - 1 })
                }
              >
                Previous recovery page
              </button>
              <button
                disabled={locked || !loaded.hasMore}
                type="button"
                onClick={() =>
                  change({ ...current.current, page: loaded.page + 1 })
                }
              >
                Next recovery page
              </button>
            </div>
          </>
        )}
        {feedback}
        {notice && <p role="status">{notice}</p>}
        {stale && (
          <p role="alert">
            Recovery cases unavailable. Refresh before making a decision.
          </p>
        )}
      </fieldset>
      {ticket && (
        <section className="bill">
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
      <fieldset className="stack" disabled={blocked}>
        <RecoveryForm holdRef={hold} send={send} />
        {rows.map((r) => (
          <section
            className="box"
            key={r.id}
            style={{ overflowWrap: "anywhere" }}
          >
            <strong>
              {r.event} · {r.status} · {r.order_id}
            </strong>
            <p>
              Request {r.id} · {new Date(r.created).toLocaleString("en-IN")}
            </p>
            <p>
              {r.maker} · {r.evidence} · {r.reason}
            </p>
            {r.reviewer ? (
              <p>
                {r.reviewer} · {r.decision}
              </p>
            ) : r.maker === user ? (
              <p>A different administrator must review your request.</p>
            ) : (
              <RecoveryForm row={r} send={send} />
            )}
          </section>
        ))}
      </fieldset>
    </details>
  );
}
