import { requireExplicitAction } from "./explicitAction";
import { SchoolLinks } from "./SchoolLinks";
import React, { useState, useEffect } from "react";
import { call } from "../../packages/api-client";
import { useFinanceCommand } from "./useFinanceCommand";
type Review = "reviewCostBill" | "reviewCostPlan";
import { money, paise, stamp, useTask } from "../../packages/ui/shared";
const margin = (x: number | null) => (x == null ? "Undefined" : x + "%");
export function Attribution({
  user,
  refresh,
  results,
}: {
  user: string;
  refresh: () => Promise<void>;
  results?: any[];
}) {
  const [d, set] = useState<any>(),
    [source, select] = useState(""),
    [basis, choose] = useState("MANUAL"),
    [lines, edit] = useState<any[]>([]);
  const { run, busy, alert } = useTask();
  const send = useFinanceCommand();
  async function sync() {
    set(await call("attributionDesk"));
  }
  useEffect(() => {
    if (results) void run(sync);
  }, [results]);
  // An open form must never inherit the version of a newer assignment.
  const sourceKey = (x: any) => JSON.stringify([x.id, x.version, x.amountPaise]);
  const row = d?.sources.find((x: any) => sourceKey(x) === source);
  const name = (id: string) => {
    const p = d.purchases.find((g: any) => g.id === id);
    return p ? p.reference + " / " + p.sku : id;
  };
  const update = (index: number, value: any) =>
    edit(lines.map((x, i) => (index === i ? value : x)));
  const submit = (
    op: Review | "addCostBill" | "proposeCostPlan",
    form: HTMLFormElement,
    target?: any,
    approve?: boolean,
  ) =>
    run(async () => {
      const body: any = Object.fromEntries(new FormData(form));
      if (op === "addCostBill") body.amountPaise = paise(body.amountPaise);
      if (approve !== undefined) body.approve = approve;
      if (op === "proposeCostPlan") {
        body.basis = basis;
        body.lines = lines.map((x) => ({
          kind: x.kind,
          target: x.target,
          ...(basis === "MANUAL" ? { amountPaise: paise(x.amount) } : {}),
          ...(x.estimate ? { estimate: x.estimate } : {}),
        }));
      }
      await send(op, { id: target?.id, version: target?.version, body });
      form.reset();
      edit([]);
      select("");
      choose("MANUAL");
      await refresh();
    });
  const review = (p: any, op: Review) => (
    <div key={p.id} className="box">
      <b>
        {p.reference} · {p.state} · {money(p.amountPaise)}
      </b>
      <p>
        {p.maker} · {p.reason}
      </p>
      {p.lines ? (
        <>
          <p>
            Journal {p.journalId} ·{" "}
            {d.sources.find((x: any) => x.id === p.journalId)?.reference} ·
            Revision {p.revision} · {p.category} · {p.basis} ·{" "}
            {stamp(p.created)}
          </p>
          {p.lines.map((l: any, i: number) => (
            <p key={i}>
              {l.kind} · {name(l.target)} · {money(l.amountPaise)}{" "}
              {l.estimate && "replaces estimate #" + l.estimate}{" "}
              {l.units != null && (
                <span>
                  {" "}
                  · {l.units} units at {money(l.goodsPaise)} total
                </span>
              )}{" "}
              {l.changed && <strong>Basis changed. Check charges.</strong>}
            </p>
          ))}
          <p>
            Unassigned{" "}
            {money(
              p.amountPaise -
                p.lines.reduce((s: number, x: any) => s + x.amountPaise, 0),
            )}
          </p>
        </>
      ) : (
        <p>
          {p.payee} · Proof {p.proof}
        </p>
      )}
      {p.reviewer ? (
        <p>
          {p.reviewer} · {p.decision}
        </p>
      ) : p.maker === user ? (
        <p>Awaiting independent review</p>
      ) : (
        <form
          onKeyDown={requireExplicitAction}
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
            if (action !== "yes" && action !== "no") return;
            submit(op, e.currentTarget, p, action === "yes");
          }}
        >
          <label>
            Decision on {p.reference}
            <input name="reason" required />
          </label>
          <button value="yes" type="submit">
            Approve {p.reference}
          </button>
          <button value="no" className="soft">
            Decline {p.reference}
          </button>
        </form>
      )}
    </div>
  );
  return (
    <fieldset disabled={busy} className="stack">
      {alert}
      {d && (
        <>
          <SchoolLinks user={user} refresh={refresh} />
          <section className="box">
            <h3>School contribution</h3>
            <p>
              All recorded periods · Provisional · Journal through #
              {d.watermark}. Unassigned expenses{" "}
              <strong>{money(d.unallocatedPaise)}</strong>. Missing bills and
              unrecorded costs can change these margins.
            </p>
            {!results?.length && <p>No school activity recorded.</p>}
            {results?.map((r) => (
              <details key={r.loc}>
                <summary>
                  School {r.loc} · Contribution {money(r.contribution)} · Margin{" "}
                  {margin(r.margin)}
                </summary>
                <p>
                  Net sales {money(r.sales)} less booked cost {money(r.cost)}{" "}
                  gives gross profit {money(r.grossPaise)}.
                </p>
                <p>
                  Commission {money(r.commission)} · Fees {money(r.feesPaise)} ·
                  Outstanding estimates {money(r.estimatedPaise)} · Actual
                  direct {money(r.actualPaise)}
                </p>
                <p>
                  Shared costs {money(r.overheadPaise)} · After shared costs{" "}
                  {money(r.afterOverheadPaise)} · Margin{" "}
                  {margin(r.afterOverheadMargin)}
                </p>
                {d.estimates
                  .filter((x: any) => x.loc === r.loc)
                  .map((x: any) => (
                    <p key={x.id}>
                      Estimate #{x.id} · {x.source} · {money(x.amountPaise)}{" "}
                      {x.assigned ? "replaced" : "included"}
                    </p>
                  ))}
                {d.sources
                  .filter((x: any) => !x.plan && x.loc === r.loc)
                  .map((x: any) => (
                    <p key={x.id}>
                      Direct · {x.reference} · {money(x.amountPaise)}
                    </p>
                  ))}
                {d.plans
                  .filter((x: any) => x.state === "ACTIVE")
                  .map((x: any) =>
                    x.lines
                      .filter((l: any) => l.target === r.loc)
                      .map((l: any) => (
                        <p key={x.id + l.kind}>
                          {x.reference} · {x.category} · {l.kind} ·{" "}
                          {money(l.amountPaise)}
                        </p>
                      )),
                  )}
              </details>
            ))}
          </section>
          <details className="box">
            <summary>
              Landed goods and supplier credits ({d.purchases.length})
            </summary>
            <p>
              Management costs only. Charges leave posted inventory and
              historical sales costs unchanged. Each unit amount is rounded
              down, with spare paise shown separately.
            </p>
            {d.purchases.map((p: any) => {
              const unit =
                p.units > 0 ? Math.floor(p.landedPaise / p.units) : null;
              return (
                <article key={p.id}>
                  <h4>
                    {name(p.id)} · {p.publisher} · {p.destination} ·{" "}
                    {p.matched ? "Matched" : "Provisional"}
                  </h4>
                  <p>
                    {p.received} received × {money(p.ratePaise)} less credits{" "}
                    {money(p.creditsPaise)} plus charges {money(p.chargesPaise)}{" "}
                    = {money(p.landedPaise)}
                  </p>
                  <p>
                    {unit === null
                      ? "No retained units. Review residual balance."
                      : p.units +
                        " retained × " +
                        money(unit) +
                        " + " +
                        money(p.landedPaise - p.units * unit) +
                        " residual"}
                  </p>
                  {d.credits
                    .filter((c: any) => c.purchase === p.id)
                    .map((c: any) => (
                      <p key={c.source}>
                        {c.reference} · {stamp(c.verified)} · {c.units} units ·{" "}
                        {money(c.amountPaise)} credit against{" "}
                        {money(c.inventoryPaise)} inventory · {c.source}
                      </p>
                    ))}
                </article>
              );
            })}
          </details>
          <section className="box">
            <h3>Actual expenses</h3>
            <p>
              Enter an unpaid expense bill once. Approval accrues the expense.
              Paid till vouchers are available automatically.
            </p>
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                submit("addCostBill", e.currentTarget);
              }}
            >
              <label>
                Bill reference
                <input name="reference" required />
              </label>
              <label>
                Payee
                <input name="payee" required />
              </label>
              <label>
                Evidence ID
                <input name="proof" required />
              </label>
              <label>
                Bill rupees
                <input name="amountPaise" inputMode="decimal" required />
              </label>
              <label>
                Bill reason
                <input name="reason" required />
              </label>
              <button>Submit bill</button>
            </form>
            {d.bills.map((b: any) => review(b, "reviewCostBill"))}
          </section>
          <section className="box">
            <h3>Assign an expense</h3>
            <label>
              Expense source
              <select
                value={row ? source : ""}
                onChange={(e) => {
                  select(e.target.value);
                  choose("MANUAL");
                  edit([]);
                }}
              >
                <option value="">Choose a posted bill or payout</option>
                {d.sources.map((x: any) => (
                  <option key={x.id} value={sourceKey(x)}>
                    {x.reference} · {x.payee} · {money(x.remainingPaise)}{" "}
                    remaining
                  </option>
                ))}
              </select>
            </label>
            {source && !row && <p role="alert">Expense source changed. Select it again and review its current assignment.</p>}
            {row && (
              <form
                className="stack"
                key={source}
                onSubmit={(e) => {
                  e.preventDefault();
                  submit("proposeCostPlan", e.currentTarget, row);
                }}
              >
                <p>
                  #{row.id} · {row.loc} · {row.proof} · {money(row.amountPaise)}{" "}
                  total · {money(row.assignedPaise)} assigned. Approval replaces
                  the entire previous assignment. A manual revision with no rows
                  releases it.
                </p>
                <div className="row">
                  <label>
                    Plan reference
                    <input name="reference" required />
                  </label>
                  <label>
                    Category
                    <select name="category">
                      {[
                        "FREIGHT",
                        "HANDLING",
                        "WAGES",
                        "DELIVERY",
                        "PACKING",
                        "OTHER",
                      ].map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Split by
                    <select
                      value={basis}
                      onChange={(e) => {
                        choose(e.target.value);
                        edit([]);
                      }}
                    >
                      <option value="MANUAL">Manual amounts</option>
                      <option value="UNITS">Retained units</option>
                      <option value="VALUE">Net goods value</option>
                    </select>
                  </label>
                  <label>
                    Assignment reason
                    <input name="reason" required />
                  </label>
                </div>
                {lines.map((x, i) => (
                  <div className="row" key={i}>
                    <label>
                      Use
                      <select
                        disabled={basis !== "MANUAL"}
                        value={x.kind}
                        onChange={(e) => update(i, { kind: e.target.value })}
                      >
                        <option value="DIRECT">Direct school expense</option>
                        <option value="SHARED">Shared overhead</option>
                        <option value="LANDED">Landed charge</option>
                      </select>
                    </label>
                    <label>
                      Destination
                      <select
                        value={x.target ?? ""}
                        required
                        onChange={(e) =>
                          update(i, {
                            ...x,
                            target: e.target.value,
                            estimate: "",
                          })
                        }
                      >
                        <option value="">Choose destination</option>
                        {x.kind === "LANDED"
                          ? d.purchases
                              .filter((g: any) => g.units > 0)
                              .map((g: any) => (
                                <option key={g.id} value={g.id}>
                                  {name(g.id)} · {g.units} units ·{" "}
                                  {money(g.goodsPaise)}
                                </option>
                              ))
                          : d.schools.map((s: string) => (
                              <option key={s}>{s}</option>
                            ))}
                      </select>
                    </label>
                    {x.kind === "DIRECT" && (
                      <label>
                        Replace estimate
                        <select
                          value={x.estimate ?? ""}
                          onChange={(e) =>
                            update(i, { ...x, estimate: e.target.value })
                          }
                        >
                          <option value="">Keep estimates</option>
                          {d.estimates
                            .filter((v: any) => v.loc === x.target)
                            .map((v: any) => (
                              <option key={v.id} value={v.id}>
                                #{v.id} · {v.source} · {money(v.amountPaise)}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                    {basis === "MANUAL" && (
                      <label>
                        Share rupees
                        <input
                          required
                          inputMode="decimal"
                          value={x.amount ?? ""}
                          onChange={(e) =>
                            update(i, { ...x, amount: e.target.value })
                          }
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      className="soft"
                      onClick={() => edit(lines.filter((_, j) => i !== j))}
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <div className="row">
                  <button
                    type="button"
                    className="soft"
                    onClick={() =>
                      edit([
                        ...lines,
                        { kind: basis === "MANUAL" ? "DIRECT" : "LANDED" },
                      ])
                    }
                  >
                    Add destination
                  </button>
                  <button
                    disabled={
                      !lines.length && (!row.plan || basis !== "MANUAL")
                    }
                  >
                    {lines.length ? "Submit assignment" : "Request release"}
                  </button>
                </div>
              </form>
            )}
          </section>
          <h3>Assignment review and history</h3>
          {d.plans.map((p: any) => review(p, "reviewCostPlan"))}
        </>
      )}
    </fieldset>
  );
}
