import { requireExplicitAction } from "./explicitAction";
import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { money, useTask } from "../../packages/ui/shared";
export function SaleCosts({
  user,
  refresh,
}: {
  user: string;
  refresh: () => Promise<void>;
}) {
  const [data, set] = useState<any>(),
    [line, choose] = useState("");
  const { run, busy, alert } = useTask();
  const load = async () => {
    const latest = await call("saleCosts");
    set(latest);
    setSplit(false);
    choose("");
  };
  const sale = data?.lines.find((x: any) => x.id === line);
  const [split, setSplit] = useState(false);
  function form(x: any, link: boolean) {
    const multiple = split && link;
    const options = link
      ? data.purchases.filter((p: any) => p.sku === x.sku)
      : [];
    const available = (p: any) =>
      p.units -
      p.used +
      (x.parts.find((a: any) => a.purchase === p.id)?.units ?? 0);
    return (
      <form
        key={x.id ?? x.source}
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const el = e.currentTarget,
            f = new FormData(el),
            purchase = f.get("purchase");
          run(async () => {
            await call("requestSaleCost", {
              body: {
                source: x.source,
                line: x.id,
                purchase: purchase === "unlink" ? undefined : purchase || undefined,
                parts: multiple
                  ? options
                      .map((p: any) => ({
                        purchase: p.id,
                        units: Number(f.get(p.id)),
                      }))
                      .filter((p: any) => p.units > 0)
                  : undefined,
                reference: f.get("reference"),
                reason: f.get("reason"),
              },
            });
            el.reset();
            await load();
          });
        }}
      >
        {link && x.parts.length > 0 && (
          <p>
            Current allocation ·{" "}
            {x.parts.map((a: any) => a.reference + " × " + a.units).join(" · ")}
          </p>
        )}
        {link && x.units > 1 && (
          <label>
            <input
              type="checkbox"
              checked={split}
              onChange={(e) => setSplit(e.target.checked)}
            />
            Split across purchases
          </label>
        )}
        {multiple && (
          <section>
            <p>
              Allocate all {x.units} units across at least two purchases.
              Returns use the order shown.
            </p>
            {options.map((p: any) => (
              <label key={p.id}>
                {p.reference} · {p.publisher} · {available(p)} available · {money(p.landed)}{" "}
                landed
                <input
                  name={p.id}
                  type="number"
                  min="0"
                  max={Math.max(0, available(p))}
                  disabled={p.landed < 0}
                  defaultValue={
                    x.parts.find((a: any) => a.purchase === p.id)?.units ?? 0
                  }
                />
              </label>
            ))}
          </section>
        )}
        {link && !multiple && (
          <label>
            Matched supplier line
            <select name="purchase" required defaultValue="">
              <option value="">Select a purchase</option>
              {x.purchase && <option value="unlink">Remove current link</option>}
              {data.purchases
                .filter(
                  (p: any) =>
                    p.sku === x.sku &&
                    (x.parts.length > 1 || p.id !== x.purchase),
                )
                .map((p: any) => (
                  <option
                    key={p.id}
                    value={p.id}
                    disabled={available(p) < x.units || p.landed < 0}
                  >
                    {p.reference} · {p.publisher} · {available(p)} available of {p.units} ·{" "}
                    {money(p.landed)} landed
                  </option>
                ))}
            </select>
          </label>
        )}
        <label>
          Cost request reference
          <input name="reference" required maxLength={100} />
        </label>
        <label>
          Evidence and reason
          <input name="reason" minLength={3} required />
        </label>
        <button>
          {link ? "Request supplier link change" : "Request journal correction"}
        </button>
      </form>
    );
  }
  return (
    <details className="box">
      <summary>Supplier links and missing costs</summary>
      <fieldset className="stack" disabled={busy}>
        <button onClick={() => run(load)}>Refresh sale costs</button>
        {alert}
        {data && (
          <>
            <h3>Cost posting differences</h3>
            <p>
              Check the original invoice, returns and SKU costs. Approval posts
              the difference against inventory in the current open period. For
              missing SKU detail use legacy cost allocation first.
            </p>
            {!data.gaps.length && <p>No differences against recorded lines.</p>}
            {data.gaps.map((g: any) => (
              <article key={g.source}>
                <strong>
                  {g.loc} · Invoice {g.invoice} · {g.source}
                </strong>
                <p>
                  Booked {money(g.booked)} · Supported {money(g.expected)} ·
                  Change {money(g.expected - g.booked)}
                </p>
                {form(g, false)}
              </article>
            ))}
            <h3>Supplier cost attribution</h3>
            <p>
              Verify the batch and delivery documents. A link uses the entire
              sale line. Management costs follow approved freight and credits.
              Original stock postings stay unchanged.
            </p>
            {data.purchases
              .filter(
                (p: any) => p.used > 0 && (p.units < p.used || p.landed < 0),
              )
              .map((p: any) => (
                <strong key={p.id}>
                  Suspended · {p.reference} · {p.sku} · Review {p.used} linked
                  against {p.units} retained
                </strong>
              ))}
            <label>
              Sale cost line
              <select
                value={line}
                onChange={(e) => {
                  setSplit(false);
                  choose(e.target.value);
                }}
              >
                <option value="">Select an invoice line</option>
                {data.lines.map((x: any) => (
                  <option key={x.id} value={x.id}>
                    {x.loc} · Invoice {x.invoice} · {x.sku} × {x.units} ·{" "}
                    {money(x.booked)} · #{x.id} · {x.purchase ? x.reference : "Unlinked"}
                  </option>
                ))}
              </select>
            </label>
            {sale && form(sale, true)}
            <h3>Cost decisions</h3>
            {data.requests.map((x: any) => (
              <article className="box" key={x.id}>
                <strong>
                  {x.reference} · {x.action} · {x.state}
                </strong>
                <p>
                  {x.summary} · {x.source}
                </p>
                <p>
                  {x.maker} · {x.reason}{" "}
                  {x.reviewer && " · " + x.reviewer + " · " + x.decision}{" "}
                  {x.posting && " · Journal #" + x.posting}
                </p>
                {x.state === "PENDING" && user !== x.maker && (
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
                        await call("reviewSaleCost", {
                          id: x.id,
                          version: x.version,
                          body: { reason, approve },
                        });
                        await refresh();
                        await load();
                      });
                    }}
                  >
                    <label>
                      Check cost {x.reference}
                      <input name="reason" minLength={3} required />
                    </label>
                    <button value="yes">Approve {x.reference}</button>
                    <button value="no" className="soft">
                      Decline {x.reference}
                    </button>
                  </form>
                )}
              </article>
            ))}
          </>
        )}
      </fieldset>
    </details>
  );
}
