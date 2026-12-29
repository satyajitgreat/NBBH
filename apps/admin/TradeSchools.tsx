import { requireExplicitAction } from "./explicitAction";
import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { money, useTask, stamp } from "../../packages/ui/shared";

export function TradeSchools({
  events,
  user,
  refresh,
}: {
  events: any[];
  user: string;
  refresh: () => Promise<void>;
}) {
  const [data, set] = useState<any>(),
    { run, busy, alert } = useTask();
  const codes = new Map<string, string>();
  for (const e of events) if (e.code) codes.set(e.code, e.name);
  const load = async () => set(await call("tradeSchools"));
  function proposal(account: any, invoice?: any) {
    const current = invoice ? invoice.event : account.code;
    const targets = events.filter(
      (e) => e.code === account.code && e.id !== current,
    );
    if (invoice && !account.code) return <p>Link the account first.</p>;
    return (
      <details>
        <summary>
          {invoice
            ? "Assign invoice " + invoice.reference
            : "Link account " + account.id}
        </summary>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            const el = e.currentTarget,
              f = new FormData(el);
            const value = String(f.get("target")),
              unlink = value === "!",
              event =
                invoice && !unlink
                  ? targets.find((t) => t.id === value)
                  : undefined;
            run(async () => {
              await call("proposeTradeLink", {
                body: {
                  debtor: account.id,
                  invoice: invoice?.id,
                  accountVersion: account.version,
                  revision: (invoice ?? account).version,
                  event: event?.id,
                  eventVersion: event?.version,
                  schoolCode: unlink
                    ? undefined
                    : invoice
                      ? account.code
                      : value,
                  unlink,
                  reference: f.get("reference"),
                  reason: f.get("reason"),
                },
              });
              el.reset();
              await load();
            });
          }}
        >
          <label>
            {invoice ? "School event and year" : "Verified school"}
            <select name="target" required defaultValue="">
              <option value="">Select destination</option>
              {invoice
                ? targets.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.id} · {e.name} · {e.year}–{e.year + 1}
                    </option>
                  ))
                : Array.from(codes)
                    .filter(([c]) => c !== current)
                    .map(([c, n]) => (
                      <option value={c} key={c}>
                        {c} · {n}
                      </option>
                    ))}
              {current && <option value="!">Remove link</option>}
            </select>
          </label>
          <label>
            Assignment reference
            <input required name="reference" />
          </label>
          <label>
            Assignment evidence
            <input name="reason" minLength={3} required />
          </label>
          <button>
            Request {invoice ? "invoice assignment" : "account link"}
          </button>
        </form>
      </details>
    );
  }
  return (
    <details
      className="box"
      onToggle={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.open) run(load);
      }}
    >
      <summary>Trade accounts and school supplies</summary>
      <fieldset className="stack" disabled={busy}>
        {alert}
        <p>
          Approve a school code for the account, then assign each confirmed
          invoice to its event. Only assigned invoices enter school results.
          Balances below are current across all dates.
        </p>
        <button className="soft" onClick={() => run(load)}>
          Refresh trade links
        </button>
        {!codes.size && <p>Approve a school and academic year link first.</p>}
        {data?.accounts.map((a: any) => (
          <article key={a.id} className="box">
            <h3>
              {a.id} ·{" "}
              {a.code ? a.code + " · " + codes.get(a.code) : "Unlinked account"}
            </h3>
            {proposal(a)}
            {data.invoices
              .filter((i: any) => i.debtor === a.id)
              .map((i: any) => (
                <section className="box" key={i.id}>
                  <strong>
                    {i.reference} · {i.channel} ·{" "}
                    {i.event
                      ? "Event " + i.event + " · " + i.assignment
                      : "Unassigned"}
                  </strong>
                  <p>
                    {stamp(i.at)} · Billed {money(i.invoicePaise)} · Cost{" "}
                    {money(i.costPaise)} · Outstanding{" "}
                    {money(i.outstandingPaise)}
                  </p>
                  <p>Delivery evidence {i.proof}</p>
                  {i.channel === "ROUTED" && (
                    <p>
                      Authority {i.authority} · Collected{" "}
                      {money(i.collectedPaise)} · Remitted{" "}
                      {money(i.remittedPaise)} · Set-off {money(i.offsetPaise)} · In custody{" "}
                      {money(i.custodyPaise)}
                    </p>
                  )}
                  {proposal(a, i)}
                </section>
              ))}
          </article>
        ))}
        <h3>Trade link decisions</h3>
        {data?.history.map((h: any) => {
          const invoice = data.invoices.find((i: any) => i.id === h.invoice),
            target = events.find((x) => x.id === h.event),
            stale = h.event && target && target.version > h.eventVersion;
          return (
            <article key={h.id} className="box">
              <strong>
                {h.reference} · {h.state}
              </strong>
              <p>
                {h.debtor} ·{" "}
                {invoice
                  ? invoice.channel +
                    " " +
                    invoice.reference +
                    " · " +
                    money(invoice.invoicePaise)
                  : "Account"}{" "}
                · {h.code ?? "Remove link"}{" "}
                {h.event && " · Event " + h.event + " · " + (h.eventYear ?? "Year unavailable")}
              </p>
              <p>
                {h.maker} · {h.reason}
              </p>
              {h.reviewer ? (
                <p>
                  {h.reviewer} · {h.decision}
                </p>
              ) : (
                h.maker !== user && (
                  <form
                    onKeyDown={requireExplicitAction}
                    className="row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                      if (action !== "yes" && action !== "no") return;
                      const approve = action === "yes";
                      const reason = new FormData(e.currentTarget).get("reason");
                      run(async () => {
                        await call("reviewTradeLink", {
                          id: h.id,
                          version: h.version,
                          body: { reason, approve },
                        });
                        await load();
                        await refresh();
                      });
                    }}
                  >
                    <label>
                      Check trade link {h.reference}
                      <input name="reason" minLength={3} required />
                    </label>
                    {stale && <p>School link changed. Decline this request and submit a new assignment.</p>}
                    <button value="yes" disabled={!!stale}>Approve {h.reference}</button>
                    <button value="no" className="soft">
                      Decline {h.reference}
                    </button>
                  </form>
                )
              )}
            </article>
          );
        })}
      </fieldset>
    </details>
  );
}
