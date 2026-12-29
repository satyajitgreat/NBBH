import { requireExplicitAction } from "./explicitAction";
import { useFinanceCommand } from "./useFinanceCommand";
import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { money, paise, useTask } from "../../packages/ui/shared";

type Reload = () => Promise<void>;
function Decision({
  row,
  user,
  bank,
  legacy,
  reload,
}: {
  row: any;
  user: string;
  bank: boolean;
  legacy?: boolean;
  reload: Reload;
}) {
  const { run, busy, alert } = useTask();
  const send = useFinanceCommand();
  const title = legacy
    ? "historical costs"
    : bank
      ? "bank mapping"
      : "publisher terms";
  return (
    <>
      <small>
        {row.maker} · {row.reason}
      </small>
      {row.reviewer && (
        <small>
          {row.reviewer} · {row.decision}
        </small>
      )}
      {row.version === 1 && row.maker !== user && (
        <form
          onKeyDown={requireExplicitAction}
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
            if (decision !== "yes" && decision !== "no") return;
            const reason = new FormData(e.currentTarget).get("reason");
            const approve = decision === "yes";
            run(async () => {
              await send(
                legacy
                  ? "reviewLegacyCost"
                  : bank
                    ? "reviewBankMap"
                    : "reviewPublisherTerm",
                {
                  id: row.id,
                  version: row.version,
                  body: { approve, reason },
                },
              );
              await reload();
            });
          }}
        >
          {alert}
          <label>
            Evidence for {title}
            <input required minLength={3} name="reason" />
          </label>
          <button disabled={busy} value="yes">
            Approve {title}
          </button>
          <button disabled={busy} className="light" value="no">
            Decline {title}
          </button>
        </form>
      )}
    </>
  );
}

export function BankMapping({
  user,
  desk,
  reload,
}: {
  user: string;
  desk: any;
  reload: Reload;
}) {
  const { run, alert, busy } = useTask();
  const send = useFinanceCommand();
  const pending = new Set(
    desk.mappings
      .filter((r: any) => r.version === 1)
      .flatMap((r: any) => r.journalIds),
  );
  const available = desk.unmatched.filter(
    (x: any) => !x.account && !pending.has(x.journalId),
  );
  return (
    <details>
      <summary>Bank account mapping · {available.length} unassigned</summary>
      <small>
        Use the merchant evidence to link each journal to its account alias and
        rail before matching. Use a reviewed correction to change an unused mapping. Never enter
        account numbers or credentials.
      </small>
      {alert}
      {available.length > 0 && (
        <form
          onKeyDown={requireExplicitAction}
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget,
              f = new FormData(form);
            run(async () => {
              const journalIds = f.getAll("journal");
              if (!journalIds.length || journalIds.length > 100)
                throw Error("Select 1 to 100 journal entries.");
              await send("mapBankEntries", {
                body: {
                  account: f.get("account"),
                  rail: f.get("rail"),
                  reason: f.get("reason"),
                  journalIds,
                },
              });
              form.reset();
              await reload();
            });
          }}
        >
          <label>
            Mapping account alias
            <input
              name="account"
              required
              pattern="[A-Za-z][A-Za-z0-9_\-]{1,31}"
            />
          </label>
          <label>
            Payment rail
            <select name="rail" aria-label="Payment rail">
              <option>BANK</option>
              <option>UPI</option>
            </select>
          </label>
          {available.map((j: any) => (
            <label key={j.journalId}>
              <input type="checkbox" name="journal" value={j.journalId} />{" "}
              Assign {j.reference} · {j.date} · {j.direction}{" "}
              {money(j.amountPaise)} · Journal {j.journalId}
            </label>
          ))}
          <label>
            Mapping evidence
            <input name="reason" required minLength={3} />
          </label>
          <button disabled={busy}>Submit bank mapping</button>
        </form>
      )}
      {desk.mappings.map((row: any) => (
        <article className="box stack" key={row.id}>
          <strong>
            {row.account} · {row.rail} · {row.state}
          </strong>
          {row.journalIds.map((id: string) => {
            const j = desk.unmatched.find((x: any) => x.journalId === id);
            return (
              <span key={id}>
                Journal {id}{" "}
                {j &&
                  " · " +
                    j.reference +
                    " · " +
                    j.date +
                    " · " +
                    j.direction +
                    " " +
                    money(j.amountPaise)}
              </span>
            );
          })}
          <Decision row={row} user={user} bank reload={reload} />
        </article>
      ))}
    </details>
  );
}
export function Costing({ user }: { user: string }) {
  const { busy, run, alert } = useTask();
  const send = useFinanceCommand();
  const [desk, set] = useState<any>({
    items: [],
    history: [],
    unallocated: [],
    allocations: [],
    exceptions: [],
    purchases: [],
  });
  const [fixed, mode] = useState(false);
  const load = async () => set(await call("costDesk"));
  return (
    <details
      className="box"
      onToggle={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.open) run(load);
      }}
    >
      <summary data-guide="costDesk">Publisher terms and cost history</summary>
      <fieldset className="stack" disabled={busy}>
        <button className="light" onClick={() => run(load)}>
          Refresh costs
        </button>
        {alert}
        <small>
          New orders use approved terms on the order date. Edition takes
          priority over title, then publisher defaults. Without a match, the
          standard product cost applies.
        </small>
        <form
          onKeyDown={requireExplicitAction}
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget,
              f = new FormData(form);
            const value = (key: string) => String(f.get(key) ?? "").trim();
            run(async () => {
              await send("proposePublisherTerm", {
                body: {
                  reference: value("reference"),
                  publisher: value("publisher"),
                  sku: value("sku") || undefined,
                  alternate: f.has("alternate"),
                  edition: value("edition") || undefined,
                  minimum: Number(value("minimum")),
                  maximum: Number(value("maximum")),
                  starts: value("starts"),
                  ends: value("ends"),
                  reason: value("reason"),
                  ...(fixed
                    ? { fixedPaise: paise(value("rate")) }
                    : { discountBps: paise(value("rate")) }),
                },
              });
              form.reset();
              mode(false);
              await load();
            });
          }}
        >
          <label>
            Terms reference
            <input name="reference" required />
          </label>
          <label>
            Publisher ID
            <input name="publisher" required />
          </label>
          <label>
            Title SKU (optional)
            <input name="sku" />
          </label>
          <label>
            <input name="alternate" type="checkbox" />
            Authorize an alternate supplier for this SKU and term only
          </label>
          <label>
            Edition for this SKU
            <input name="edition" />
          </label>
          <label>
            First order date
            <input type="date" name="starts" required />
          </label>
          <label>
            Last order date
            <input type="date" name="ends" required />
          </label>
          <label>
            Minimum units
            <input
              type="number"
              name="minimum"
              defaultValue={1}
              min={1}
              max={100000}
              required
            />
          </label>
          <label>
            Maximum units
            <input
              type="number"
              name="maximum"
              defaultValue={100000}
              min={1}
              max={100000}
              required
            />
          </label>
          <label>
            Price basis
            <select
              aria-label="Price basis"
              value={fixed ? "fixed" : "discount"}
              onChange={(e) => mode(e.target.value === "fixed")}
            >
              <option value="discount">MRP discount</option>
              <option value="fixed">Fixed net cost</option>
            </select>
          </label>
          <label key={String(fixed)}>
            {fixed ? "Net cost INR" : "Publisher discount percent"}
            <input
              type="number"
              required
              name="rate"
              min={fixed ? 0.01 : 0}
              max={fixed ? undefined : 99.99}
              step="0.01"
            />
          </label>
          <label>
            Supplier terms evidence
            <input name="reason" required minLength={3} />
          </label>
          <button>Propose publisher terms</button>
        </form>
        {desk.items.map((row: any) => (
          <article className="box stack" key={row.id}>
            <strong>
              {row.reference} · {row.state}
            </strong>
            <span>
              {row.alternate && "Alternate supplier · "}
              {row.publisher} · {row.sku || "All titles"} ·{" "}
              {row.edition || "All editions"}
            </span>
            <span>
              {row.starts} to {row.ends} · {row.minimum}–{row.maximum} units ·{" "}
              {row.fixedPaise
                ? money(row.fixedPaise)
                : row.discountBps / 100 + "% off MRP"}
            </span>
            <Decision row={row} user={user} bank={false} reload={load} />
          </article>
        ))}
        <details>
          <summary>
            Recover historical costs · {desk.unallocated.length} invoices
          </summary>
          <small>
            Use original documented costs. Match the posted total where
            available. For an unposted sale supply a positive cost for every
            SKU, then request a separate journal correction in Economics after
            approval.
          </small>
          {!!desk.exceptions.length && (
            <section>
              <h3>Delivery evidence exceptions</h3>
              <p>
                Compare handed-over units, stock movements and recorded costs.
                Only verified outstanding quantities are available below.
                Investigate missing records before correcting the journal.
              </p>
              {desk.exceptions.map((x: any) => (
                <p key={JSON.stringify([x.invoice, x.source, x.sku])}>
                  {x.loc} · Invoice {x.invoice} · {x.source} · {x.sku} ·
                  Delivered {x.expected} · Moved {x.moved} · Costed {x.recorded}
                </p>
              ))}
            </section>
          )}
          {desk.unallocated.map((x: any) => (
            <form
              onKeyDown={requireExplicitAction}
              key={JSON.stringify([x.invoice, x.source, x.partial, x.missing, x.totalPaise, x.lines])}
              className="box stack"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                run(async () => {
                  await send("allocateLegacyCost", {
                    body: {
                      reference: f.get("reference"),
                      reason: f.get("reason"),
                      invoice: x.invoice,
                      source: x.source,
                      lines: x.lines.map((l: any, i: number) => ({
                        sku: l.sku,
                        cost: paise(String(f.get("unit" + i))),
                      })),
                    },
                  });
                  await load();
                });
              }}
            >
              <strong>
                Invoice {x.bill} · {x.loc} ·{" "}
                {x.totalPaise ? money(x.totalPaise) : "No cost posted"}
              </strong>
              <p>
                Delivery {x.source} ·{" "}
                {x.partial
                  ? "Partial evidence · " +
                    x.missing +
                    " units unsupported. Record only the verified portion. Journal repair stays blocked."
                  : "All delivery units supported"}
              </p>
              {x.lines.map((l: any, i: number) => (
                <label key={l.sku}>
                  {l.sku} · {l.units} units · Unit cost INR
                  <input
                    name={"unit" + i}
                    type="number"
                    min={x.partial || !x.totalPaise ? "0.01" : "0"}
                    step="0.01"
                    required
                  />
                </label>
              ))}
              <label>
                Archive reference
                <input required name="reference" />
              </label>
              <label>
                Cost evidence
                <input required minLength={3} name="reason" />
              </label>
              <button>Submit cost allocation</button>
            </form>
          ))}
          {desk.allocations.map((x: any) => (
            <article className="box stack" key={x.id}>
              <strong>
                {x.reference} · Invoice {x.bill} · {x.state} · {x.source}
              </strong>
              {x.lines.map((l: any) => (
                <span key={l.sku}>
                  {l.sku} · {l.units} × {money(l.cost)}
                </span>
              ))}
              <Decision row={x} user={user} bank={false} legacy reload={load} />
            </article>
          ))}
        </details>
        <details>
          <summary>Purchase cost comparison</summary>
          {desk.purchases.map((p: any) => (
            <article className="box stack" key={JSON.stringify([p.reference, p.sku])}>
              <strong>
                {p.reference} · {p.sku} {p.edition} · {p.term || "Standard"}
              </strong>
              <span>
                MRP {money(p.listPaise)} · Original rate {money(p.quotedPaise)}{" "}
                · Agreed {money(p.agreedPaise)} · Standard{" "}
                {money(p.standardPaise)}
              </span>
              <span>
                {p.received} received · Variance{" "}
                {money((p.agreedPaise - p.standardPaise) * p.received)}
              </span>
            </article>
          ))}
        </details>
        <details>
          <summary>Sold and returned costs</summary>
          <small>
            Latest 500 allocations. Download the main Excel workbook for full
            history.
          </small>
          {desk.history.map((x: any) => (
            <article key={x.id} className="box stack">
              <strong>
                Invoice {x.invoice} · {x.loc} · {x.sku} {x.edition}
              </strong>
              <span>
                {x.units} × {money(x.unitPaise)} ·{" "}
                {money(x.units * x.unitPaise)} · {x.basis}
              </span>
              <small style={{ overflowWrap: "anywhere" }}>
                Allocation {x.id} · {x.source}{" "}
                {x.original && " · Reverses " + x.original}
              </small>
            </article>
          ))}
        </details>
      </fieldset>
    </details>
  );
}
