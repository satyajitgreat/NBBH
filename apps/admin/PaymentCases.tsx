import {PrintLink} from "./PrintLanguage";
import { bucket, inRange, queues } from "../../packages/payment-queue";
import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { money, useTask } from "../../packages/ui/shared";
export function PaymentCases() {
  const [rows, set] = useState<any[]>([]),
    [loaded, mark] = useState(false),
    [filter, search] = useState(""),
    [queue, choose] = useState("All");
  const [start, from] = useState(""),
    [end, to] = useState("");
  const parameters = new URLSearchParams({
    queue,
    ...(start ? { start } : {}),
    ...(end ? { end } : {}),
  });
  const matching = rows.filter(
    (x) =>
      inRange(x, start, end) &&
      [
        x.payment_id,
        x.order_id,
        x.status,
        x.settlement,
        x.reference,
        x.maker,
        x.reviewer,
        ...x.history.flatMap((h: any) => [h.reference, h.independentProof, h.maker, h.reviewer]),
      ]
        .join(" ")
        .toUpperCase()
        .includes(filter.trim().toUpperCase()),
  );
  const visible = matching.filter(
    (x) => queue === "All" || bucket(x) === queue,
  );
  const { run, busy, alert } = useTask();
  async function load() {
    set((await call("paymentDesk")).items);
    mark(true);
  }
  function group(x: any) {
    return rows.filter((y) => y.settlement === x.settlement);
  }
  function external(x: any) {
    return (
      [
        "WRONG_AMOUNT",
        "MULTIPLE_PAYMENTS",
        "LATE_OR_CLOSED",
        "UNKNOWN_ORDER",
      ].includes(x.status) &&
      x.timeline.filter((t: any) => t.kind === "CAPTURED").length === 1
    );
  }
  function previousReturn(x: any) {
    return x.history.find(
      (h: any) => h.approved && h.action === "EXTERNAL_RETURN",
    );
  }
  function canResolve(x: any) {
    return external(x) || eligible(x) || ["FAILED", "REVERSAL"].includes(x.status);
  }
  function eligible(x: any) {
    return (
      x.status === "BANK_REVIEW" &&
      (x.batch_size === "1" ||
        (group(x).length === Number(x.batch_size) &&
          group(x).length <= 500 &&
          group(x).every((y) => y.status === "BANK_REVIEW")))
    );
  }
  return (
    <details className="box">
      <summary data-guide="paymentDesk">Digital payment exceptions</summary>
      <p>
        Simulation evidence only. Review does not post a journal or issue goods.
        Verify every failed attempt or reversal independently before collecting
        cash. Escalation leaves the issue open.
      </p>
      <fieldset disabled={busy} className="stack">
        <button onClick={() => run(load)}>Refresh payment evidence</button>
        {alert}
        <label>
          Find payment, order, status, reference or reviewer
          <input value={filter} onChange={(e) => search(e.target.value)} />
        </label>
        {loaded && !rows.length && <p>No payment evidence received</p>}
        {loaded && (
          <label>
            Payment work queue
            <select value={queue} onChange={(e) => choose(e.target.value)}>
              {queues.map((q) => (
                <option key={q} value={q}>
                  {q} (
                  {q === "All"
                    ? matching.length
                    : matching.filter((x) => bucket(x) === q).length}
                  )
                </option>
              ))}
            </select>
          </label>
        )}
        {loaded && (
          <>
            <label>
              Latest callback from (IST)
              <input
                type="date"
                value={start}
                onChange={(e) => from(e.target.value)}
              />
            </label>
            <label>
              Latest callback through (IST)
              <input
                type="date"
                value={end}
                onChange={(e) => to(e.target.value)}
              />
            </label>
            {end && start > end ? (
              <p role="alert">Check the date range.</p>
            ) : filter.trim() ? (
              <p>Clear the text search to export this queue and date range.</p>
            ) : (
              <PrintLink
                href={
                  "/api/v1/admin/payment-register.xlsx?" + parameters.toString()
                }
              >
                Download payment review register
              </PrintLink>
            )}
            <small>
              The export refreshes the selected queue and date range. A
              settlement fee is shown once for the whole finding.
            </small>
          </>
        )}
        {loaded && !!rows.length && !visible.length && (
          <p role="status">No matching payments</p>
        )}
        {visible.map((x) => (
          <section
            className="box"
            key={
              x.payment_id + x.fingerprint + String(x.id) + String(x.approved)
            }
          >
            <h3>
              {x.payment_id} · {money(Number(x.amount))} · {x.status}
            </h3>
            <strong>{bucket(x)}</strong>
            {x.status === "PENDING" && (
              <p>
                Wait for a final provider response. Do not retry collection.
              </p>
            )}
            {x.status === "EVENT_CONFLICT" && (
              <p>
                Preserve both signed records. Escalate the conflicting event for
                investigation.
                {x.latestConflict != null && " Latest conflict received " +
                  new Date(x.latestConflict * 1000).toLocaleString("en-IN", {timeZone:"Asia/Kolkata"}) + " IST."}
              </p>
            )}
            <p>
              Order {x.order_id} · {x.order_state ?? "Unknown"} · Settlement{" "}
              {x.settlement ?? "Pending"} · {x.conflicts} conflicting callbacks
            </p>
            {Number(x.batch_size) > 1 && (
              <details>
                <summary>
                  Settlement {x.settlement} · {x.batch_size} payments ·{" "}
                  {money(group(x).reduce((n, y) => n + Number(y.amount), 0))}{" "}
                  gross
                </summary>
                <p>
                  Matching and approval apply to every payment below. Enter the
                  combined net and fees once.
                </p>
                {group(x).map((y) => (
                  <p key={y.payment_id}>
                    {y.payment_id} · {y.order_id} · {money(Number(y.amount))} ·{" "}
                    {y.status}
                  </p>
                ))}
              </details>
            )}
            {x.history.length > 0 && (
              <details>
                <summary>Review history ({x.history.length})</summary>
                {x.history.map((h: any) => (
                  <p key={h.id}>
                    {new Date(h.created).toLocaleString()} ·{" "}
                    {h.current ? "Current evidence" : "Superseded evidence"} ·{" "}
                    {h.status} · {h.maker} · {h.action} · {h.reference} ·{" "}
                    {h.reason} · Gross {money(Number(h.gross))} · Net{" "}
                    {money(Number(h.net))} · Fee {money(Number(h.fee))} ·{" "}
                    {h.independentProof && (
                      <>
                        External return checked against {h.independentProof}{" "}
                        ·{" "}
                      </>
                    )}
                    {h.approved === null
                      ? "Undecided"
                      : (h.approved ? "Accepted" : "Declined") +
                        " by " +
                        h.reviewer +
                        " · " +
                        h.decision}
                  </p>
                ))}
              </details>
            )}
            {x.timeline.map((t: any) => (
              <p key={t.event}>
                {t.kind} · {t.event} · {money(Number(t.amount))} ·{" "}
                {new Date(t.received * 1000).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                })}{" "}
                IST
              </p>
            ))}
            {x.id && (
              <p>
                {x.action} · {x.maker} · {x.reason} · {x.reference} · Net{" "}
                {money(Number(x.net))} · Fees {money(Number(x.fee))} ·{" "}
                {x.approved === null
                  ? "Awaiting independent review"
                  : (x.approved ? "Accepted" : "Declined") +
                    " by " +
                    x.reviewer +
                    " · " +
                    x.decision}
              </p>
            )}
            {x.id && x.approved === null ? (
              <div className="row">
                {[true, false].map((approve) => (
                  <button
                    key={String(approve)}
                    onClick={() => {
                      const reason = prompt(
                        "Record the independent verification and reason",
                      );
                      const needsProof =
                        approve && x.action === "EXTERNAL_RETURN";
                      const independentProof =
                        needsProof && reason
                          ? prompt(
                              "Enter the independent statement reference for the completed return of " +
                                money(Number(x.amount)),
                            )
                          : undefined;
                      if (reason && (!needsProof || independentProof))
                        run(async () => {
                          await call("decidePaymentCase", {
                            id: x.id,
                            body: {
                              approve,
                              reason,
                              ...(independentProof ? { independentProof } : {}),
                            },
                          });
                          await load();
                        });
                    }}
                  >
                    {approve ? "Accept finding" : "Decline finding"}
                  </button>
                ))}
              </div>
            ) : (
              x.approved && x.action === "ESCALATE" && !canResolve(x) ? (
                <p>Escalation accepted. Await further evidence before recording a resolution.</p>
              ) : (!x.approved || x.action === "ESCALATE") && (
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const data = new FormData(e.currentTarget);
                    run(async () => {
                      await call("openPaymentCase", {
                        body: {
                          ...(data.get("action") === "BANK_MATCHED" &&
                          Number(x.batch_size) > 1
                            ? {
                                members: [
                                  x,
                                  ...group(x).filter((y) => y !== x),
                                ].map((y) => ({
                                  paymentId: y.payment_id,
                                  fingerprint: y.fingerprint,
                                })),
                              }
                            : {}),
                          paymentId: x.payment_id,
                          fingerprint: x.fingerprint,
                          action: data.get("action"),
                          ...(data.get("action") === "EXTERNAL_RETURN"
                            ? { returnedPaise: Number(data.get("returned")) }
                            : {}),
                          reason: data.get("reason"),
                          reference: data.get("reference"),
                          netPaise: Number(data.get("net")),
                          feePaise: Number(data.get("fee")),
                        },
                      });
                      await load();
                    });
                  }}
                >
                  <label>
                    Finding
                    <select name="action" required>
                      {(!x.approved || x.action !== "ESCALATE") && (
                        <option value="ESCALATE">
                          Escalate for investigation
                        </option>
                      )}
                      {external(x) && (
                        <option value="EXTERNAL_RETURN">
                          {previousReturn(x)
                            ? "Recheck the original external return"
                            : "Full external return already completed"}
                        </option>
                      )}
                      {x.status === "FAILED" && (
                        <option value="NO_DEBIT">No debit verified</option>
                      )}
                      {x.status === "REVERSAL" && (
                        <option value="REVERSAL_VERIFIED">
                          Reversal verified
                        </option>
                      )}
                      {eligible(x) && (
                        <option value="BANK_MATCHED">
                          {x.batch_size === "1"
                            ? "Single payment matched to statement"
                            : "Match entire settlement to statement"}
                        </option>
                      )}
                    </select>
                  </label>
                  {external(x) && (
                    <label>
                      {previousReturn(x) && (
                        <strong>
                          Return already verified. Do not repay. Recheck{" "}
                          {previousReturn(x).reference} with a fresh independent
                          statement. Use that original evidence reference for
                          the recheck.
                        </strong>
                      )}
                      Already returned in paise (external return only)
                      <input type="number" min="1" name="returned" />
                      Verify the original capture and completed repayment to the
                      same payer. This records evidence only.
                    </label>
                  )}
                  {eligible(x) && (
                    <>
                      <label>
                        Net paise
                        <input
                          type="number"
                          min="0"
                          name="net"
                          defaultValue="0"
                        />
                      </label>
                      <label>
                        Fee paise
                        <input
                          type="number"
                          min="0"
                          name="fee"
                          defaultValue="0"
                        />
                      </label>
                    </>
                  )}
                  <label>
                    Evidence reference
                    <input name="reference" required />
                  </label>
                  <label>
                    Evidence reviewed
                    <textarea name="reason" required />
                  </label>
                  <button>Submit payment finding</button>
                </form>
              )
            )}
          </section>
        ))}
      </fieldset>
    </details>
  );
}
