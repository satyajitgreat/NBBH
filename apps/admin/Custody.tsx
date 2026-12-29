import { Payouts, ShiftReview, DepositCorrection } from "./ShiftControl";
import React, { useState, useEffect } from "react";
import { requireExplicitAction } from "./explicitAction";
import { useFinanceCommand } from "./useFinanceCommand";
import { call } from "../../packages/api-client";
import { denominations, countTotal, type Piece } from "../../packages/cash";
import { money, paise, stamp, useTask } from "../../packages/ui/shared";

export function Count({
  pieces,
  set,
}: {
  pieces: Piece[];
  set: (v: Piece[]) => void;
}) {
  return (
    <fieldset>
      <legend>Physical cash by denomination</legend>
      <p>
        Count notes and coins of equal value together. Leave unused values
        blank.
      </p>
      <div className="row">
        {denominations.map((valuePaise) => (
          <label key={valuePaise}>
            {money(valuePaise)} pieces
            <input
              type="number"
              min="0"
              max="10000000"
              step="1"
              value={
                pieces.find((x) => x.valuePaise === valuePaise)?.quantity ?? ""
              }
              onChange={(e) => {
                const quantity = Number(e.target.value);
                set([
                  ...pieces.filter((x) => x.valuePaise !== valuePaise),
                  ...(quantity ? [{ valuePaise, quantity }] : []),
                ]);
              }}
            />
          </label>
        ))}
      </div>
      <strong>Counted cash {money(countTotal(pieces))}</strong>
      {!pieces.length && (
        <label>
          <input type="checkbox" required /> I counted an empty drawer
        </label>
      )}
    </fieldset>
  );
}
function Recount({ row, submit, busy }: any) {
  const [pieces, set] = useState<Piece[]>([]);
  return (
    <details>
      <summary>
        Recount shift closed {stamp(row.closed)} · count {row.version + 1}
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit("recountCash", row, {
            reason: new FormData(e.currentTarget).get("reason"),
            pieces,
          });
        }}
      >
        <Count pieces={pieces} set={set} />
        <label>
          Recount reason
          <input name="reason" minLength={3} required />
        </label>
        <button disabled={busy}>Record blind recount</button>
      </form>
    </details>
  );
}
export function Custody({ u }: { u: any }) {
  const [data, show] = useState<any>(),
    { run, alert, busy } = useTask(),
    admin = u.role === "ADMIN";
  const [variance, filter] = useState(false);
  const sync = async () => show(await call("cashDesk"));
  useEffect(() => {
    void run(sync);
  }, [u.userId, u.activeShiftId]);
  const send = useFinanceCommand();
  function submit(op: Parameters<typeof send>[0], row: any, body: any, form?: HTMLFormElement) {
    return run(async () => {
      await send(op, { body: typeof body === "function" ? body() : body, id: row?.id, version: row?.version });
      form?.reset();
      await sync();
    });
  }
  return (
    <section className="box" onKeyDown={requireExplicitAction}>
      <h2>Cash custody</h2>
      <button
        className="light"
        type="button"
        disabled={busy}
        onClick={() => run(sync)}
      >
        Refresh custody
      </button>
      {alert}
      {data && (
        <>
          <Payouts key={u.activeShiftId} u={u} rows={data.payouts} busy={busy} submit={submit} />
          {!admin && u.activeShiftId && (
            <form
              key={JSON.stringify([u.activeShiftId, data.tills.map((s: any) => s.id)])}
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget,
                  f = new FormData(form);
                void run(async () => {
                  await send("offerCash", {
                    body: {
                      shiftId: u.activeShiftId,
                      recipient: f.get("to") || null,
                      reference: f.get("reference"),
                      amountPaise: paise(String(f.get("amount"))),
                      reason: f.get("reason"),
                    },
                  });
                  form.reset();
                  await sync();
                });
              }}
            >
              <h3>Transfer or safe drop</h3>
              <p>
                The recipient must sign for physical cash. Pending amounts stay
                reserved until accepted or declined.
              </p>
              <label>
                Destination
                <select name="to">
                  <option value="">Safe · administrator receipt</option>
                  {data.tills.map((s: any) => (
                    <option key={s.id} value={s.id}>
                      {s.uid} · {s.id}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Handover reference
                <input name="reference" required />
              </label>
              <label>
                Cash amount (INR)
                <input
                  type="number"
                  name="amount"
                  min="0.01"
                  step="0.01"
                  required
                />
              </label>
              <label>
                Transfer reason
                <input name="reason" required minLength={3} />
              </label>
              <button disabled={busy}>Offer cash</button>
            </form>
          )}
          {admin && (
            <Deposits data={data} user={u.userId} submit={submit} busy={busy} />
          )}
          {data.moves.map((m: any) => (
            <article key={m.id}>
              <h3>
                #{m.number} · {m.reference} · {money(m.amountPaise)}
              </h3>
              <p>
                {m.loc} · {m.maker} → {m.receiver ?? "Safe"} ·{" "}
                {stamp(m.created)} · {m.reason}
              </p>
              {m.accepted === null ? (
                <>
                  <strong>Pending</strong>
                  {(m.maker === u.userId ||
                    m.receiver === u.userId ||
                    (admin && !m.recipient)) && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                        if (decision !== "receive" && decision !== "decline") return;
                        submit("signCash", m, {
                          accept: decision === "receive",
                          reason: new FormData(e.currentTarget).get("reason"),
                        });
                      }}
                    >
                      <label>
                        Handover evidence
                        <input name="reason" required minLength={3} />
                      </label>
                      {m.maker !== u.userId && (
                        <button value="receive" disabled={busy}>
                          Sign for cash
                        </button>
                      )}
                      <button value="decline" disabled={busy} className="light">
                        {m.maker === u.userId
                          ? "Withdraw offer"
                          : "Decline handover"}
                      </button>
                    </form>
                  )}
                </>
              ) : (
                <p>
                  {m.accepted ? "Received" : "Declined"} · {m.signer} ·{" "}
                  {m.evidence} · {stamp(m.signed)}
                </p>
              )}
            </article>
          ))}
          <h3>{admin ? "Closed drawers" : "Blind recounts"}</h3>
          {admin && (
            <label>
              <input
                type="checkbox"
                checked={variance}
                onChange={(e) => filter(e.target.checked)}
              />{" "}
              Only discrepancies, including recounts
            </label>
          )}
          {data.counts
            .filter(
              (s: any) =>
                !variance ||
                s.expected !== s.counted ||
                s.attempts.some((x: any) => x.total !== s.expected),
            )
            .map((s: any) =>
              admin ? (
                <details key={s.id}>
                  <summary>
                    {s.loc} · {s.uid} · {stamp(s.closed)} · {s.status} · First
                    count ·{" "}
                    {s.expected === s.counted
                      ? "Balanced"
                      : s.expected > s.counted
                        ? "Short"
                        : "Over"}{" "}
                    {money(Math.abs(s.expected - s.counted))}
                  </summary>
                  <p>
                    Expected {money(s.expected)} · First count{" "}
                    {money(s.counted)}
                  </p>
                  {s.attempts.map((c: any) => (
                    <p key={c.attempt}>
                      #{c.attempt} · {stamp(c.recorded)} · {c.actor} ·{" "}
                      {c.reason} · {money(c.total)} ·{" "}
                      {s.expected === c.total
                        ? "Balanced"
                        : s.expected > c.total
                          ? "Short " + money(s.expected - c.total)
                          : "Over " + money(c.total - s.expected)}{" "}
                      ·{" "}
                      {c.pieces
                        .map(
                          (p: Piece) =>
                            money(p.valuePaise) + " × " + p.quantity,
                        )
                        .join(", ")}
                    </p>
                  ))}
                  <ShiftReview
                    row={s}
                    user={u.userId}
                    busy={busy}
                    submit={submit}
                  />
                </details>
              ) : (
                <Recount busy={busy} key={s.id + s.version} row={s} submit={submit} />
              ),
            )}
        </>
      )}
    </section>
  );
}
function Deposits({ data, user, submit, busy }: any) {
  const available = data.moves.filter(
    (m: any) =>
      m.accepted &&
      !m.recipient &&
      !data.deposits.some(
        (d: any) =>
          d.approved !== false &&
          !data.corrections.some(
            (c: any) => c.deposit === d.id && c.approved,
          ) &&
          d.members.includes(m.id),
      ),
  );
  return (
    <section>
      <h3>Safe deposits</h3>
      {available.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const raw = String(f.get("amount"));
            if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
              e.currentTarget
                .querySelector<HTMLInputElement>('input[name="amount"]')
                ?.focus();
              return;
            }
            submit(
              "depositCash",
              null,
              {
                reference: f.get("reference"),
                reason: f.get("reason"),
                amountPaise: paise(raw),
                moveIds: f.getAll("drop"),
              },
              e.currentTarget,
            );
          }}
        >
          <fieldset>
            <legend>Undeposited drops · select one location per slip</legend>
            {available.map((m: any) => (
              <label key={m.id}>
                <input type="checkbox" name="drop" value={m.id} />#{m.number} ·{" "}
                {m.loc} · {m.reference} · {money(m.amountPaise)}
              </label>
            ))}
          </fieldset>
          <label>
            Deposit slip reference
            <input name="reference" required maxLength={80} />
          </label>
          <label>
            Slip amount (INR)
            <input
              name="amount"
              type="number"
              min="0.01"
              max="10000000000"
              step="0.01"
              required
            />
          </label>
          <label>
            Deposit evidence
            <input name="reason" required minLength={3} />
          </label>
          <button disabled={busy}>Submit deposit</button>
        </form>
      )}
      {data.deposits.map((d: any) => (
        <article key={d.id}>
          <strong>
            DEPOSIT-{d.reference} · {money(d.amountPaise)} ·{" "}
            {d.approved === null
              ? "Pending review"
              : data.corrections.some(
                    (c: any) => c.deposit === d.id && c.approved,
                  )
                ? "Reversed"
                : d.approved
                  ? "Approved"
                  : "Declined"}
          </strong>
          <p>
            {d.loc} · {d.maker} · {d.reason} · Drops{" "}
            {data.moves
              .filter((m: any) => d.members.includes(m.id))
              .map((m: any) => "#" + m.number + " " + m.reference)
              .join(", ")}
          </p>
          {d.approved && (
            <DepositCorrection
              d={d}
              rows={data.corrections.filter((c: any) => c.deposit === d.id)}
              submit={submit}
              user={user}
              busy={busy}
            />
          )}
          {d.approved !== null ? (
            <p>
              {d.reviewer} · {d.evidence}{" "}
              {d.journalId && "· Bank journal " + d.journalId}
            </p>
          ) : (
            d.maker !== user && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                  if (decision !== "approve" && decision !== "decline") return;
                  submit("reviewDeposit", d, {
                    approve: decision === "approve",
                    reason: new FormData(e.currentTarget).get("reason"),
                  });
                }}
              >
                <label>
                  Independent slip check
                  <input name="reason" required minLength={3} />
                </label>
                <button value="approve" disabled={busy}>
                  Approve deposit
                </button>
                <button value="decline" className="light" disabled={busy}>
                  Decline deposit
                </button>
              </form>
            )
          )}
        </article>
      ))}
    </section>
  );
}
