import { requireExplicitAction } from "./explicitAction";
import { useFinanceCommand } from "./useFinanceCommand";
import React from "react";
import { money, paise, useTask } from "../../packages/ui/shared";
type Props = {
  run: ReturnType<typeof useTask>["run"];
  load: () => Promise<void>;
};
export function Payments({
  rows,
  recoveries,
  changes,
  agreements,
  user,
  run,
  load,
}: Props & {
  rows: any[];
  recoveries: any[];
  changes: any[];
  agreements: any[];
  user: string;
}) {
  const send = useFinanceCommand();
  return (
    <>
      <h3>Commission bank payments</h3>
      <p>
        Record verified external transfers only. This screen does not move
        money. Check the beneficiary and outstanding amount before payment.
      </p>
      {rows.map((p) => {
        const review = p.state === "PENDING" && p.maker !== user,
          finish = p.state === "AUTHORIZED" && p.maker === user;
        return (
          <article className="box stack" key={p.id}>
            <strong>
              {p.reference} · {p.state} · {money(p.amountPaise)}
            </strong>
            <span>
              {p.contract} · {p.school} · Pay {p.payee}
            </span>
            <small>
              {p.maker} · {p.reason}
            </small>
            {p.reviewer && (
              <small>
                {p.reviewer} · {p.decision}
              </small>
            )}
            {p.actor && (
              <small>
                {p.actor} · {p.outcome}{" "}
                {p.proof && " · " + p.proof + " · Journal #" + p.journalId}
              </small>
            )}
            {p.state === "PAID" && (
              <Adjust
                p={p}
                receipts={recoveries.filter((r) => r.payment === p.id)}
                agreement={agreements.find((x) => x.id === p.agreement)}
                changes={changes.filter((x) => x.payment === p.id)}
                user={user}
                run={run}
                load={load}
              />
            )}
            {(review || finish) && (
              <form
                onKeyDown={requireExplicitAction}
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                  if (decision !== "yes" && decision !== "no") return;
                  const form = new FormData(e.currentTarget);
                  const yes = decision === "yes";
                  const reason = form.get("reason"),
                    proof = form.get("proof");
                  run(async () => {
                    if (finish && !yes && proof)
                      throw Error(
                        "Clear the proof only if no transfer took place.",
                      );
                    if (finish && yes && !proof)
                      throw Error(
                        "Enter the bank proof before recording payment.",
                      );
                    await send(
                      review
                        ? "reviewCommissionPayment"
                        : "finishCommissionPayment",
                      {
                        id: p.id,
                        version: p.version,
                        body: review
                          ? { reason, approve: yes }
                          : {
                              reason,
                              paid: yes,
                              proof: yes ? proof : undefined,
                            },
                      },
                    );
                    await load();
                  });
                }}
              >
                {finish && (
                  <label>
                    Bank proof for {p.reference}
                    <input name="proof" />
                  </label>
                )}
                <label>
                  Evidence for {p.reference}
                  <input name="reason" minLength={3} required />
                </label>
                <button value="yes">
                  {review ? "Authorize " : "Record paid "}
                  {p.reference}
                </button>
                <button className="light" value="no">
                  {review ? "Decline " : "Cancel unpaid "}
                  {p.reference}
                </button>
              </form>
            )}
          </article>
        );
      })}
    </>
  );
}
export function Balance({ x, run, load }: Props & { x: any }) {
  const send = useFinanceCommand();
  return (
    <>
      <p>
        Paid {money(x.paidPaise)} · Reserved {money(x.reservedPaise)} · Balance{" "}
        {money(x.balancePaise)}
      </p>
      {x.balancePaise < 0 && (
        <strong>Overpaid after adjustments. Investigate recovery.</strong>
      )}
      {x.balancePaise < x.reservedPaise && x.reservedPaise > 0 && (
        <strong>Review pending payments before transferring funds.</strong>
      )}
      {(x.payee || !x.reservedPaise) && x.balancePaise > x.reservedPaise && (
        <form
          onKeyDown={requireExplicitAction}
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            const el = e.currentTarget,
              form = new FormData(el);
            run(async () => {
              await send("requestCommissionPayment", {
                body: {
                  agreement: x.id,
                  legacyPayee: form.get("legacyPayee") || undefined,
                  amountPaise: paise(String(form.get("amount"))),
                  reference: form.get("reference"),
                  reason: form.get("reason"),
                },
              });
              el.reset();
              await load();
            });
          }}
        >
          {!x.payee && (
            <label>
              Legacy beneficiary for independent verification
              <input
                name="legacyPayee"
                required
                minLength={2}
                maxLength={100}
              />
              <small>
                First authorization binds this beneficiary to all payouts under
                this agreement, even if payment is later cancelled.
              </small>
            </label>
          )}
          <label>
            Payment reference
            <input name="reference" required />
          </label>
          <label>
            Payment rupees
            <input
              type="number"
              min="0.01"
              step="0.01"
              max={(x.balancePaise - x.reservedPaise) / 100}
              name="amount"
              required
            />
          </label>
          <label>
            Payment evidence
            <input name="reason" minLength={3} required />
          </label>
          <button>Request payment for {x.reference}</button>
        </form>
      )}
    </>
  );
}
function Adjust({
  p,
  receipts,
  agreement,
  changes,
  user,
  run,
  load,
}: Props & {
  p: any;
  receipts: any[];
  agreement: any;
  changes: any[];
  user: string;
}) {
  const send = useFinanceCommand();
  const recoverable = Math.min(
    p.netPaise,
    Math.max(0, -agreement.balancePaise),
  );
  const [kind, setKind] = React.useState("CORRECTION");
  const [editing, setEditing] = React.useState<string | null>(null);
  const mode = recoverable ? kind : "CORRECTION";
  return (
    <>
      <p>
        Posted {money(p.grossPaise)} · Recovered {money(p.recoveredPaise)} · Net
        paid {money(p.netPaise)} ·{" "}
        {p.activeProof
          ? p.activeProof + " · Journal #" + p.activeEntry
          : "Voided"}
      </p>
      {recoverable > 0 && (
        <strong>Recoverable against this voucher {money(recoverable)}</strong>
      )}
      {receipts.map((r) => {
        // The outgoing proof can be replaced without changing this receipt.
        // Never carry an edit across revisions or a replaced incoming entry.
        const editKey = r.id + ":" + r.journalId + ":" + p.revision;
        const open = !p.pending && editing === editKey;
        return (
          <section key={r.id} aria-label={"Recovery receipt " + r.reference}>
            <p>
              Receipt {r.reference} · {money(r.amountPaise)} ·{" "}
              {r.proof ? r.proof + " · Journal #" + r.journalId : "Voided"}
            </p>
            {r.journalId && (
              <>
                <button
                  type="button"
                  className="light"
                  disabled={p.pending}
                  aria-expanded={open}
                  onClick={() => setEditing(open ? null : editKey)}
                >
                  Correct receipt {r.reference}
                </button>
                {p.pending && (
                  <small>Awaiting review of the current adjustment.</small>
                )}
              </>
            )}
            {r.journalId && open && (
              <div key={editKey}>
                <p>
                  Undo active bank matches first. Enter the correct amount
                  received and proof, or zero with blank proof to void this
                  receipt. The outgoing payment stays unchanged.
                </p>
                <form
                  onKeyDown={requireExplicitAction}
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    run(async () => {
                      await send("changeCommission", {
                        id: p.id,
                        version: p.revision,
                        body: {
                          kind: "RECEIPT",
                          recovery: r.id,
                          amountPaise: paise(String(f.get("amount"))),
                          reference: f.get("reference"),
                          reason: f.get("reason"),
                          proof: f.get("proof") || undefined,
                        },
                      });
                      setEditing(null);
                      await load();
                    });
                  }}
                >
                  <label>
                    Correction reference
                    <input name="reference" required />
                  </label>
                  <label>
                    Correct receipt rupees
                    <input
                      type="number"
                      name="amount"
                      min="0"
                      step="0.01"
                      required
                      defaultValue={r.amountPaise / 100}
                    />
                  </label>
                  <label>
                    Correct receipt proof
                    <input name="proof" defaultValue={r.proof} />
                  </label>
                  <label>
                    Reason for receipt correction
                    <input name="reason" minLength={3} required />
                  </label>
                  <button>Submit receipt correction</button>
                </form>
              </div>
            )}
          </section>
        );
      })}
      {p.activeEntry && !p.pending && (
        <details>
          <summary>Adjust voucher {p.reference}</summary>
          <p>
            Record a recovery only after funds arrive. Correct a posting only if
            it differs from the actual transfer. Unmatch the bank entry first
            for corrections. A zero replacement voids the posting. A correction
            must preserve funds already recovered.
          </p>
          <form
            onKeyDown={requireExplicitAction}
            key={p.revision + ":" + mode}
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              run(async () => {
                const amountPaise = paise(String(f.get("amount")));
                const proof = String(f.get("proof") ?? "").trim();
                if (!!amountPaise !== !!proof)
                  throw Error("Enter proof for a positive amount. Clear proof for a void.");
                await send("changeCommission", {
                  id: p.id,
                  version: p.revision,
                  body: {
                    reference: f.get("reference"),
                    reason: f.get("reason"),
                    kind: mode,
                    amountPaise,
                    proof: proof || undefined,
                  },
                });
                await load();
              });
            }}
          >
            <label>
              Adjustment type
              <select value={mode} onChange={(e) => setKind(e.target.value)}>
                <option value="CORRECTION">
                  Correct posted value or proof
                </option>
                {recoverable > 0 && (
                  <option value="RECOVERY">Record funds received</option>
                )}
              </select>
            </label>
            <label>
              Adjustment reference
              <input name="reference" required />
            </label>
            <label>
              {mode === "RECOVERY" ? "Received rupees" : "Correct total rupees"}
              <input
                name="amount"
                type="number"
                min={mode === "RECOVERY" ? 0.01 : p.recoveredPaise / 100}
                max={mode === "RECOVERY" ? recoverable / 100 : undefined}
                step="0.01"
                required
              />
            </label>
            <label>
              Adjustment bank proof
              <input
                name="proof"
                required={mode === "RECOVERY"}
                placeholder="Blank only for void"
              />
            </label>
            <label>
              Adjustment evidence
              <input name="reason" required minLength={3} />
            </label>
            <button>Submit adjustment</button>
          </form>
        </details>
      )}
      {changes.map((c) => (
        <section className="box" key={c.id}>
          <strong>
            {c.reference} · {c.state} · {c.kind}
          </strong>
          <p>
            Journal #{c.original} ·{" "}
            {c.recovery
              ? "Previous receipt " +
                receipts.find((x) => x.id === c.recovery)?.reference
              : "Previous payout"}{" "}
            {money(c.previousPaise)} ·{" "}
            {c.kind === "RECOVERY" ? "Received" : "Replacement"}{" "}
            {money(c.amountPaise)} · {c.proof ?? "Void"}
          </p>
          <small>
            {c.maker} · {c.reason}
          </small>
          {c.reviewer ? (
            <p>
              {c.reviewer} · {c.decision} {c.entry && " · Journal #" + c.entry}{" "}
              {c.replacement && " · Replacement #" + c.replacement}
            </p>
          ) : (
            c.maker !== user && (
              <form
                onKeyDown={requireExplicitAction}
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                  if (decision !== "yes" && decision !== "no") return;
                  const reason = new FormData(e.currentTarget).get("reason");
                  const approve = decision === "yes";
                  run(async () => {
                    await send("decideCommissionChange", {
                      id: c.id,
                      version: c.version,
                      body: { approve, reason },
                    });
                    await load();
                  });
                }}
              >
                <label>
                  Check {c.reference}
                  <input name="reason" required minLength={3} />
                </label>
                <button value="yes">Approve {c.reference}</button>
                <button value="no" className="soft">
                  Decline {c.reference}
                </button>
              </form>
            )
          )}
        </section>
      ))}
    </>
  );
}
