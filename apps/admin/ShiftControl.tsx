import React from "react";
import { money, paise, stamp } from "../../packages/ui/shared";

export function Payouts({ u, rows, busy, submit }: any) {
  const admin = u.role === "ADMIN";
  return (
    <>
      {!admin && u.activeShiftId && (
        <details>
          <summary>Request cash payout</summary>
          <p>
            For business expenses only. Obtain approval before paying. Use the
            refund workflow for customer returns.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget,
                f = new FormData(form);
              submit(
                "requestPayout",
                null,
                () => ({
                  reference: f.get("reference"),
                  payee: f.get("payee"),
                  amountPaise: paise(String(f.get("amount"))),
                  reason: f.get("reason"),
                  shiftId: u.activeShiftId,
                }),
                form,
              );
            }}
          >
            <label>
              Expense voucher
              <input required name="reference" maxLength={100} />
            </label>
            <label>
              Payee
              <input required name="payee" minLength={2} maxLength={100} />
            </label>
            <label>
              Payout amount (INR)
              <input
                required
                type="number"
                name="amount"
                min="0.01"
                step="0.01"
                max="10000000000"
              />
            </label>
            <label>
              Business purpose
              <input required name="reason" minLength={3} maxLength={300} />
            </label>
            <button disabled={busy}>Reserve and request payout</button>
          </form>
        </details>
      )}
      {rows.length > 0 && <h3>Expense vouchers</h3>}
      {rows.map((x: any) => {
        const review = admin && x.uid !== u.userId && x.state === "PENDING";
        const pay =
          !admin && x.state === "AUTHORIZED" && x.shift === u.activeShiftId;
        const cancel =
          x.state === "AUTHORIZED" &&
          (pay || (admin && x.reviewer !== u.userId));
        return (
          <article key={x.id + x.version}>
            <strong>
              {x.reference} · {x.state} · {money(x.amountPaise)}
            </strong>
            <p>
              {x.payee} · {x.reason} · {x.uid} · {x.loc} · {stamp(x.requested)}
            </p>
            {x.reviewer && (
              <p>
                Review · {x.reviewer} · {x.decision} · {stamp(x.reviewed)}
              </p>
            )}
            {x.actor && (
              <p>
                {x.actor} · {x.outcome} · {x.proof}{" "}
                {x.journalId && "· Journal " + x.journalId}
              </p>
            )}
            {(review || cancel) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const action = (
                    e.nativeEvent as SubmitEvent
                  ).submitter?.getAttribute("value");
                  if (review ? action !== "approve" && action !== "decline"
                    : action !== "cancel" && !(pay && action === "paid")) return;
                  if (action === "cancel" && !e.currentTarget.querySelector<HTMLInputElement>('input[name="reason"]')?.reportValidity()) return;
                  const reason = f.get("reason");
                  if (review)
                    submit("reviewPayout", x, {
                      approve: action === "approve",
                      reason,
                    });
                  else if (action === "paid")
                    submit("finishPayout", x, {
                      paid: true,
                      proof: f.get("proof"),
                      reason,
                    });
                  else if (
                    confirm("Confirm no cash was paid for this voucher.")
                  )
                    submit("finishPayout", x, { paid: false, reason });
                }}
              >
                <label>
                  {review
                    ? "Approval evidence"
                    : "Payment or cancellation details"}
                  <input name="reason" required minLength={3} maxLength={300} />
                </label>
                {review ? (
                  <>
                    <button disabled={busy} value="approve">
                      Authorize payout
                    </button>
                    <button value="decline" disabled={busy} className="light">
                      Decline payout
                    </button>
                  </>
                ) : (
                  <>
                    {pay && (
                      <>
                        <label>
                          Signed receipt reference
                          <input name="proof" required maxLength={100} />
                        </label>
                        <button disabled={busy} value="paid">
                          Record cash paid
                        </button>
                      </>
                    )}
                    <button
                      disabled={busy}
                      formNoValidate
                      value="cancel"
                      className="light"
                    >
                      Cancel unpaid voucher
                    </button>
                  </>
                )}
              </form>
            )}
          </article>
        );
      })}
    </>
  );
}
export function ShiftReview({ row: s, user, busy, submit }: any) {
  const variance = s.expected - s.latest;
  const own = user === s.investigator;
  const investigated = s.history.some((h: any) =>
    h.actor === user && ["TAKE", "NOTE", "FINDING"].includes(h.action),
  );
  const blocked = s.uid === user || s.attempts.some((x: any) => x.actor === user);
  return (
    <section>
      <p>
        Shift {s.id} · Paid expenses {money(s.payouts)} · Latest count{" "}
        {money(s.latest)}
      </p>
      {s.investigator && <p>Investigator · {s.investigator}</p>}
      {s.unmatched.length > 0 && (
        <p>
          Match these safe drops to bank deposits before sign-off ·{" "}
          {s.unmatched.join(", ")}
        </p>
      )}
      {s.history.map((h: any, i: number) => (
        <p key={i}>
          {h.action} · {stamp(h.recorded)} · {h.actor} · {h.reason} · {h.proof}{" "}
          · {money(h.counted)}
        </p>
      ))}
      {s.status === "SIGNED" ? null : blocked ? (
        <p>Another administrator must review this count.</p>
      ) : s.status === "REVIEW" && own ? (
        <p>Awaiting independent sign-off.</p>
      ) : (
        <form
          key={s.version}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const action = (
              e.nativeEvent as SubmitEvent
            ).submitter?.getAttribute("value");
            if (!action) return;
            const detail = { reason: f.get("reason"), proof: f.get("proof") };
            if (action === "SIGN") {
              if (
                confirm(
                  "Finalize this shift with " +
                    (variance === 0
                      ? "no difference"
                      : money(Math.abs(variance)) +
                        (variance > 0 ? " short" : " over")) +
                    "? This locks further recounts.",
                )
              )
                submit("signShift", s, {
                  ...detail,
                  verified: true,
                  variancePaise: variance,
                });
            } else submit("investigateShift", s, { ...detail, action });
          }}
        >
          <label>
            Shift evidence ID
            <input name="proof" required maxLength={100} />
          </label>
          <label>
            Review notes
            <textarea name="reason" required minLength={3} maxLength={300} />
          </label>
          {s.status === "INVESTIGATING" && !own ? (
            <>
              <p>
                The assigned investigator must submit findings. Take over only
                if their account has been deactivated.
              </p>
              <button disabled={busy} value="TAKE">
                Take over inactive case
              </button>
            </>
          ) : s.status === "OPEN" ? (
            <button disabled={busy} value="TAKE">
              Take investigation
            </button>
          ) : s.status === "INVESTIGATING" ? (
            <>
              <button className="light" disabled={busy} value="NOTE">
                Add evidence
              </button>
              <button disabled={busy} value="FINDING">
                Submit findings
              </button>
              {s.attempts.length === 1 && (
                <p>
                  Ask the active cashier for a blind recount before submitting
                  findings.
                </p>
              )}
            </>
          ) : (
            <>
              {s.status === "REVIEW" && (
                <button disabled={busy} className="light" value="RETURN">
                  Return for investigation
                </button>
              )}
              <p>
                Verify receipts, transfers, expense vouchers and counts. Signing
                records the difference without posting a write-off.
              </p>
              {investigated && <p>A previous investigator cannot sign off this shift.</p>}
              <button disabled={busy || investigated || s.unmatched.length > 0} value="SIGN">
                Sign off shift
              </button>
            </>
          )}
        </form>
      )}
    </section>
  );
}
export function DepositCorrection({ d, rows, submit, user, busy }: any) {
  const pending = rows.find((c: any) => c.approved === null);
  return (
    <>
      {rows.map((c: any) => (
        <p key={c.id}>
          {c.reference} · {c.maker} · {c.reason} ·{" "}
          {c.approved === null
            ? "Awaiting independent review"
            : c.approved
              ? "Reversed · Journal " + c.adjustment
              : "Declined"}{" "}
          · {c.reviewer} {c.decision}
        </p>
      ))}
      {!rows.some((c: any) => c.approved) && pending?.maker !== user && (
        <details key={pending?.id ?? "new"}>
          <summary>{pending ? "Review correction" : "Correct deposit"}</summary>
          <p>
            For a mistaken posting only. Undo all related bank matches first.
            Approval offsets the journal and releases the original drops.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                reason = f.get("reason");
              if (!pending)
                submit("correctDeposit", d, {
                  reference: f.get("reference"),
                  reason,
                });
              else {
                const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                if (action !== "yes" && action !== "no") return;
                submit("decideDepositCorrection", pending, {
                  approve: action === "yes",
                  reason,
                });
              }
            }}
          >
            {!pending && (
              <label>
                Correction reference
                <input name="reference" required />
              </label>
            )}
            <label>
              Correction evidence
              <input name="reason" required minLength={3} />
            </label>
            <button disabled={busy} value="yes">
              {pending ? "Approve reversal" : "Request correction"}
            </button>
            {pending && (
              <button disabled={busy} value="no" className="light">
                Decline correction
              </button>
            )}
          </form>
        </details>
      )}
    </>
  );
}
