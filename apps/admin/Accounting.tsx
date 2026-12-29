import { useFinanceCommand } from "./useFinanceCommand";
import { Payments, Balance } from "./Commission";
import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { money, paise, useTask } from "../../packages/ui/shared";

export function Accounting({ user }: { user: string }) {
  const { busy, alert, run } = useTask();
  const send = useFinanceCommand();
  const [data, set] = useState<any>({ items: [], schools: [], expenses: [] });
  const [fixed, setFixed] = useState(false);
  const [close, setClose] = useState(false);
  const load = async () => set(await call("accountingDesk"));
  return (
    <details
      className="box"
      onToggle={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.open) run(load);
      }}
    >
      <summary data-guide="accountingDesk">School commissions and period close</summary>
      <fieldset className="stack" disabled={busy}>
        {alert}
        <button className="light" onClick={() => run(load)}>
          Refresh accounting
        </button>
        <label>
          New request
          <select
            aria-label="New request"
            value={close ? "close" : "school"}
            onChange={(e) => setClose(e.target.value === "close")}
          >
            <option value="school">School commission</option>
            <option value="close">Period close</option>
          </select>
        </label>
        <form
          key={String(close)}
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const fields = new FormData(form);
            const value = (name: string) =>
              String(fields.get(name) ?? "").trim();
            run(async () => {
              const body = {
                reference: value("reference"),
                ends: value("ends"),
                reason: value("reason"),
              };
              const school = data.schools.find((s: any) => s.id === value("school"));
              const nameLength = [...(school?.name?.trim() ?? "")].length;
              if (!close && !value("payee") && (nameLength < 2 || nameLength > 100))
                throw Error("Enter a named payee of 2 to 100 characters for this school.");
              if (close) await send("requestPeriodClose", { body });
              else
                await send("proposeCommission", {
                  body: {
                    ...body,
                    school: value("school"),
                    payee: value("payee") || undefined,
                    predecessor: value("predecessor") || undefined,
                    additional: fields.getAll("additional"),
                    starts: value("starts"),
                    excluded: value("excluded")
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean),
                    ...(fixed
                      ? { fixedPaise: paise(value("rate")) }
                      : { bps: paise(value("rate")) }),
                    ...(value("cap") ? { capPaise: paise(value("cap")) } : {}),
                  },
                });
              form.reset();
              setFixed(false);
              await load();
            });
          }}
        >
          <label>
            Accounting reference
            <input name="reference" required />
          </label>
          {close ? (
            <small>
              Closes the journal through the selected past day in India.
              Approval is irreversible. Post corrections in the open period.
            </small>
          ) : (
            <>
              <small>
                Approve before the first eligible sale. Retail sales count at
                handover, less approved returns. Fixed fees apply once at the
                first eligible handover.
              </small>
              <label>
                School event
                <select name="school" required>
                  {data.schools.map((s: any) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.id})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Named payee
                <input
                  name="payee"
                  minLength={2}
                  maxLength={100}
                  placeholder="Defaults to school name"
                />
              </label>
              <label>
                Agreement to revise
                <select name="predecessor">
                  <option value="">New agreement</option>
                  {data.items
                    .filter(
                      (x: any) =>
                        x.school && x.state === "APPROVED" && !x.successor,
                    )
                    .map((x: any) => (
                      <option key={x.id} value={x.id}>
                        {x.reference} · {x.school} · {x.payee} · {x.starts} to{" "}
                        {x.ends}
                      </option>
                    ))}
                </select>
              </label>
              <small>
                For a revision keep the same events and end date. Enter the new
                start date and all replacement terms. Verify the payee before
                approval.
              </small>
              <details>
                <summary>Other events covered by this school agreement</summary>
                <small>
                  Leave the primary event unchecked. The fee and cap are shared.
                </small>
                {data.schools.map((s: any) => (
                  <label key={s.id}>
                    <input type="checkbox" name="additional" value={s.id} />{" "}
                    {s.name} ({s.id})
                  </label>
                ))}
              </details>
              <label>
                Effective from
                <input name="starts" type="date" required />
              </label>
              <label>
                Commission model
                <select
                  value={fixed ? "fixed" : "rate"}
                  onChange={(e) => setFixed(e.target.value === "fixed")}
                >
                  <option value="rate">Percentage of eligible sales</option>
                  <option value="fixed">Fixed fee per period</option>
                </select>
              </label>
              <label key={String(fixed)}>
                {fixed ? "Fixed fee INR" : "Commission percent"}
                <input
                  name="rate"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={fixed ? undefined : 100}
                  required
                />
              </label>
              <label>
                Optional cap INR
                <input name="cap" type="number" min="0.01" step="0.01" />
              </label>
              <label>
                Excluded SKUs, comma separated
                <input name="excluded" />
              </label>
            </>
          )}
          <label>
            Through date (IST)
            <input name="ends" type="date" required />
          </label>
          <label>
            Accounting evidence
            <input name="reason" required minLength={3} />
          </label>
          <button>
            {close ? "Request period close" : "Propose commission"}
          </button>
        </form>
        {data.expenses.length > 0 && (
          <details>
            <summary>Correct a locked expense</summary>
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const fields = new FormData(form);
                run(async () => {
                  await send("correctExpense", {
                    body: {
                      reference: fields.get("reference"),
                      reason: fields.get("reason"),
                      journalId: fields.get("journalId"),
                      replacementPaise: paise(String(fields.get("amount"))),
                    },
                  });
                  form.reset();
                  await load();
                });
              }}
            >
              <label>
                Original expense
                <select name="journalId" required defaultValue="">
                  <option value="">Select a locked expense</option>
                  {data.expenses.map((j: any) => (
                    <option key={j.id} value={j.id}>
                      {j.date} · {j.loc} · {j.source} · {money(j.amountPaise)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Corrected total INR
                <input
                  name="amount"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                />
              </label>
              <label>
                Correction reference
                <input name="reference" required />
              </label>
              <label>
                Correction evidence
                <input name="reason" required minLength={3} />
              </label>
              <button>Request expense correction</button>
            </form>
          </details>
        )}
        <Payments
          rows={data.payments ?? []}
          recoveries={data.recoveries ?? []}
          changes={data.changes ?? []}
          agreements={data.items}
          user={user}
          load={load}
          run={run}
        />
        <h3>Agreements and accounting decisions</h3>
        {data.items.map((x: any) => (
          <article className="box stack" key={x.id}>
            <strong>
              {x.reference} · {x.state}
            </strong>
            {x.journalId ? (
              <span>
                Correct expense {x.journalId} · {x.loc} · {x.source} · {x.ends}{" "}
                · {money(x.originalPaise)} to {money(x.replacementPaise)} in the
                current period
              </span>
            ) : x.school ? (
              <>
                <span>
                  School {[x.school, ...x.additional].join(", ")} · {x.starts}{" "}
                  to {x.ends} ·{" "}
                  {x.bps ? x.bps / 100 + "%" : money(x.fixedPaise) + " fixed"}
                </span>
                <small>
                  Payee {x.payee ?? "unverified legacy agreement"} ·{" "}
                  {x.previousReference &&
                    "Revises " + x.previousReference + " · "}
                  {x.successor &&
                    "Replaced by " +
                      x.successor +
                      " after " +
                      x.effectiveEnd +
                      " · "}
                  Cap {x.capPaise ? money(x.capPaise) : "none"} · Excluded SKUs{" "}
                  {x.excluded.join(", ") || "none"}
                </small>
                <span>
                  Eligible net {money(x.eligiblePaise)} · Returns{" "}
                  {money(x.returnedPaise)} · Commission{" "}
                  {money(x.commissionPaise)}
                </span>
                {x.state === "APPROVED" && (
                  <Balance x={x} run={run} load={load} />
                )}
              </>
            ) : (
              <>
                <span>
                  Close through {x.ends} IST · {x.entries} entries ·{" "}
                  {x.totalPaise} paise posted
                </span>
                {x.version === 1 && (
                  <small>
                    Approval permanently locks all earlier journal dates.
                  </small>
                )}
              </>
            )}
            <small>
              {x.maker} · {x.reason}
            </small>
            {x.reviewer && (
              <small>
                {x.reviewer} · {x.decision}
              </small>
            )}
            {x.version === 1 && user !== x.maker && (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                  if (decision !== "yes" && decision !== "no") return;
                  const reason = new FormData(e.currentTarget).get("reason");
                  const approve = decision === "yes";
                  run(async () => {
                    await send("reviewAccounting", {
                      id: x.id,
                      version: x.version,
                      body: { reason, approve },
                    });
                    await load();
                  });
                }}
              >
                <label>
                  Accounting decision evidence
                  <input name="reason" required minLength={3}
                    onKeyDown={e => {
                      // Enter in the note must never activate the default approval button.
                      if (e.key === "Enter" && !e.nativeEvent.isComposing) e.preventDefault();
                    }}
                  />
                </label>
                <button value="yes">
                  {x.journalId
                    ? "Approve correction"
                    : x.school
                      ? "Approve commission"
                      : "Lock period permanently"}
                </button>
                <button className="light" value="no">
                  Decline accounting request
                </button>
              </form>
            )}
          </article>
        ))}
      </fieldset>
    </details>
  );
}

export function Settlement({
  row,
  entries,
  reload,
}: {
  row: any;
  entries: any[];
  reload: () => Promise<void>;
}) {
  const { busy, alert, run } = useTask();
  const send = useFinanceCommand();
  const [chosen, set] = useState<Record<string, number>>({});
  const ids = Object.keys(chosen);
  const [values, change] = useState<Record<string, string>>({});
  const [fee, setFee] = useState("");
  const feePaise =
    fee === ""
      ? 0
      : /^\d+(\.\d{1,2})?$/.test(fee)
        ? Math.round(Number(fee) * 100)
        : NaN;
  const available = entries.filter(
    (j) =>
      j.direction === row.direction &&
      !j.reversalOf &&
      j.account === row.account &&
      j.rail === row.rail,
  );
  if (ids.some(id => !available.some(j => j.journalId === id && j.amountPaise === chosen[id]))) {
    return <div role="alert">
      A selected journal changed. Check the remaining amounts before matching.
      <button type="button" disabled={busy} onClick={() => { set({}); change({}); setFee(""); }}>
        Reset settlement selection
      </button>
    </div>;
  }
  if (!available.length) return null;
  const selected = available.filter((j) => ids.includes(j.journalId));
  const portion = (j: any) => {
    const raw = values[j.journalId];
    return raw === undefined
      ? j.amountPaise
      : /^\d+(\.\d{1,2})?$/.test(raw)
        ? Math.round(Number(raw) * 100)
        : NaN;
  };
  const split = selected.some((j) => portion(j) !== j.grossPaise);
  const remaining =
    row.amountPaise +
    (row.direction === "IN" ? feePaise : -feePaise) -
    selected.reduce((sum, j) => sum + portion(j), 0);
  const valid = remaining === 0 && feePaise >= 0 && feePaise <= 1e12 &&
    selected.every(j => portion(j) > 0 && portion(j) <= j.amountPaise) &&
    selected.length >= (split || feePaise > 0 ? 1 : 2) && selected.length <= 100;
  return (
    <details>
      <summary>Match journal entries and fees</summary>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid || busy) return;
          const reason = new FormData(e.currentTarget).get("reason");
          run(async () => {
            await send(split ? "splitBankMatch" : "matchSettlement", {
              id: row.id,
              version: row.version,
              body: {
                reason,
                feePaise,
                ...(split
                  ? {
                      portions: selected.map((j) => ({
                        journalId: j.journalId,
                        amountPaise: portion(j),
                      })),
                    }
                  : { journalIds: selected.map((j) => j.journalId) }),
              },
            });
            await reload();
          });
        }}
      >
        {alert}
        <small>
          Check each reference against the settlement advice for {row.account}.
          Use only entries for this account and payment method.
        </small>
        {available.map((j) => (
          <label key={j.journalId}>
            <input
              type="checkbox"
              checked={ids.includes(j.journalId)}
              onChange={(e) => {
                const next = { ...chosen };
                if (e.target.checked) next[j.journalId] = j.amountPaise;
                else {
                  delete next[j.journalId];
                  const amounts = { ...values };
                  delete amounts[j.journalId];
                  change(amounts);
                }
                set(next);
              }}
            />{" "}
            {j.reference} · {j.date} · Journal {j.journalId} ·{" "}
            {money(j.amountPaise)}
          </label>
        ))}
        {selected.map((j) => (
          <label key={j.journalId}>
            Apply from journal {j.journalId} (INR)
            <input
              type="number"
              min="0.01"
              step="0.01"
              required
              max={j.amountPaise / 100}
              value={values[j.journalId] ?? (j.amountPaise / 100).toFixed(2)}
              onChange={(e) =>
                change({ ...values, [j.journalId]: e.target.value })
              }
            />
            <small>Left after match {money(j.amountPaise - portion(j))}</small>
          </label>
        ))}
        <label>
          Bank fee INR
          <input
            type="number"
            min="0"
            max="10000000000"
            step="0.01"
            placeholder="0.00"
            value={fee}
            onChange={(e) => setFee(e.target.value)}
          />
        </label>
        <small>
          {row.direction === "IN"
            ? "The fee reduces the deposit."
            : "The fee increases the withdrawal."}{" "}
          Verification posts the fee to BankFees once.
        </small>
        <strong>
          {selected.length} selected · Difference {money(remaining)}
        </strong>
        <label>
          Settlement evidence
          <input required minLength={3} name="reason" />
        </label>
        <button
          disabled={busy || !valid}
        >
          {split ? "Verify split settlement" : "Verify grouped settlement"}
        </button>
      </form>
    </details>
  );
}
