import {PrintLink} from "./PrintLanguage";
import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { money, useTask } from "../../packages/ui/shared";
const pct = (x: number | null) => (x == null ? "Undefined" : x + "%");
function PostingReview({ entries, lines }: { entries: any[]; lines: any[] }) {
  const [channel, choose] = useState(""),
    [status, filter] = useState("");
  const postings = entries.filter((x) => ["SALES", "COGS"].includes(x.kind));
  const sources = new Map<string, number>();
  for (const l of lines) {
    const key = JSON.stringify([l.loc, l.source]);
    sources.set(key, (sources.get(key) ?? 0) + l.units * l.unitPaise);
  }
  const booked = new Map<string, number>();
  for (const x of postings.filter((x) => x.kind === "COGS")) {
    const key = JSON.stringify([x.loc, x.source]);
    booked.set(key, (booked.get(key) ?? 0) + x.amount);
  }
  const reviewed = postings.map((x) => {
    const cost = sources.get(JSON.stringify([x.loc, x.source]));
    const issue =
      !x.channel || !x.invoice
        ? "Missing invoice or channel"
        : x.kind === "COGS" && cost === undefined
          ? "Missing cost detail"
          : x.kind === "COGS" &&
              cost !== booked.get(JSON.stringify([x.loc, x.source]))
            ? "Cost detail differs"
            : !x.complete
              ? "Incomplete source evidence"
              : null;
    return { ...x, issue };
  });
  const flagged = reviewed.filter((x) => x.issue).length;
  const shown = reviewed.filter(
    (x) =>
      (!channel || (x.channel ?? "Unlinked") === channel) &&
      (!status || Boolean(x.issue) === (status === "review")),
  );
  return (
    <details className="box">
      <summary>Sales and cost review · {flagged} flagged</summary>
      <p>
        These filters affect only this list. Totals and Excel keep the full
        report scope. Cost checks compare each cost posting with the signed
        invoice lines for its event and source. A sale without a cost posting
        needs separate verification.
      </p>
      <label>
        Posting channel
        <select value={channel} onChange={(e) => choose(e.target.value)}>
          <option value="">All channels</option>
          {[...new Set<string>(reviewed.map((x) => x.channel ?? "Unlinked"))]
            .sort()
            .map((c) => (
              <option key={c}>{c}</option>
            ))}
        </select>
      </label>
      <label>
        Posting evidence
        <select value={status} onChange={(e) => filter(e.target.value)}>
          <option value="">All evidence</option>
          <option value="review">Needs review</option>
          <option value="linked">No flags</option>
        </select>
      </label>
      <p role="status">
        {shown.length} of {reviewed.length} postings shown
      </p>
      {shown.map((x, i) => (
        <p key={i}>
          {x.loc} · {x.day} · #{x.journal} · {x.channel ?? "Unlinked"} ·{" "}
          {x.invoice ?? "No invoice"} · {x.kind} {money(x.amount)} · {x.source}{" "}
          {x.issue && <strong> · {x.issue}</strong>}
        </p>
      ))}
    </details>
  );
}
export function Profit({ directory }: { directory: any[] }) {
  const schools: string[] = directory.map((x) => x.id);
  const codes = [
    ...new Set<string>(directory.filter((x) => x.code).map((x) => x.code)),
  ].sort();
  const years = [
    ...new Set<number>(directory.filter((x) => x.year).map((x) => x.year)),
  ].sort();
  const { run, busy, alert } = useTask(),
    [result, set] = useState<any>();
  return (
    <details className="box">
      <summary>School profitability by period</summary>
      <fieldset disabled={busy} className="stack">
        <form
          className="row"
          onChange={() => set(undefined)}
          onSubmit={(e) => {
            e.preventDefault();
            const query: Record<string, string> = {};
            new FormData(e.currentTarget).forEach((v, k) => {
              if (v)
                query[k] =
                  k === "asOf"
                    ? String(v) +
                      (String(v).length === 16 ? ":00" : "") +
                      "+05:30"
                    : String(v);
            });
            run(async () =>
              set({ query, ...(await call("schoolProfit", { query })) }),
            );
          }}
        >
          <label>
            Reporting school
            <select name="schoolCode">
              <option value="">All schools</option>
              {codes.map((c) => (
                <option key={c} value={c}>
                  {c} · {directory.find((x) => x.code === c).name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Academic year
            <select name="year">
              <option value="">All academic years</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}–{y + 1}
                </option>
              ))}
            </select>
          </label>
          <label>
            Profitability event
            <select name="location">
              <option value="">All events</option>
              {schools.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Report channel
            <select name="channel">
              <option value="">All channels</option>
              <option value="RETAIL">Retail and pickup</option>
              <option value="SCHOOL">Direct school credit</option>
              <option value="ROUTED">Routed supplies</option>
              <option value="COMMON">Common expenses and fees</option>
            </select>
          </label>
          <label>
            Cost completeness
            <select name="completeness">
              <option value="">All cost evidence</option>
              <option value="COMPLETE">Supported</option>
              <option value="REVIEW">Needs review</option>
            </select>
          </label>
          <label>
            From date IST
            <input type="date" name="start" />
          </label>
          <label>
            Through date IST
            <input type="date" name="end" />
          </label>
          <label>
            As of IST (optional)
            <input type="datetime-local" name="asOf" step="1" />
          </label>
          <button>Show profitability</button>
        </form>
        {alert}
        {result && (
          <>
            <p>
              {result.query.asOf && (
                <strong>
                  As of {result.query.asOf.replace("T", " ").split("+")[0]} IST
                  ·{" "}
                </strong>
              )}
              Provisional through journal #{result.watermark}. Unassigned common expenses in this filter across events {money(result.unassignedPaise)}. Review
              missing expenses and unlinked costs. Fixed fees are charged at
              first eligible handover.
            </p>
            <p>
              {result.excluded} postings excluded by report filters. Common
              expenses and fees stay separate in single-channel reports. Cost
              evidence is checked through the cutoff. Estimates need review.
            </p>
            <PrintLink
              className="button"
              href={
                "/api/v1/reports/school-profit.xlsx?" +
                new URLSearchParams(result.query)
              }
            >
              Download profitability workbook
            </PrintLink>
            {!!result.unlinked.length && (
              <p>
                Events without school links remain in event totals only ·{" "}
                {result.unlinked.join(", ")}
              </p>
            )}
            {result.years.length > 0 && (
              <section>
                <h3>Academic year comparison</h3>
                <p>
                  Academic years follow reviewed event links. Date filters
                  narrow the postings inside each event.
                </p>
                {result.years.map((x: any) => (
                  <article key={x.code + x.year} className="box">
                    <strong>
                      {x.name} · {x.code} · {x.year}–{x.year + 1}
                    </strong>
                    <p>
                      Events {x.events.join(", ")} · Sales {money(x.sales)} ·
                      Cost {money(x.cost)} · Gross profit {money(x.gross)}
                    </p>
                    <p>
                      Commission {money(x.commission)} · Direct{" "}
                      {money(x.direct)} · Estimated {money(x.estimated)} · Fees{" "}
                      {money(x.fees)}
                    </p>
                    <p>
                      Contribution {money(x.contribution)} · Margin{" "}
                      {pct(x.margin)} · Shared {money(x.shared)} · After
                      overhead {money(x.afterShared)} · Operating margin{" "}
                      {pct(x.operatingMargin)}
                    </p>
                  </article>
                ))}
              </section>
            )}
            {!!result.variances.length && (
              <section>
                <h3>Supplier cost adjustments</h3>
                <p>
                  These sale and return lines show their basis at the cutoff.
                  Period totals use the dated changes below. Suspended links use
                  booked cost.
                </p>
                {result.variances.map((x: any, i: number) => (
                  <p key={i}>
                    {x.loc} · Invoice {x.invoice} · {x.sku} × {x.qty} ·{" "}
                    {x.publisher} · {x.purchase} · {x.reference} ·{" "}
                    {money(x.landed)} over {x.available} retained units ·{" "}
                    {x.used} linked ·{" "}
                    {x.delta === null
                      ? "Suspended"
                      : "Cost change " + money(x.delta)}
                  </p>
                ))}
              </section>
            )}
            {result.entries.some((x: any) => x.kind === "BASIS") && (
              <details>
                <summary>Dated supplier changes</summary>
                {result.entries
                  .filter((x: any) => x.kind === "BASIS")
                  .map((x: any, i: number) => (
                    <p key={i}>
                      {x.day} · {x.loc} · Invoice {x.invoice} · {x.allocation} ·{" "}
                      {x.category} · {money(x.amount)}
                    </p>
                  ))}
              </details>
            )}
            <PostingReview entries={result.entries} lines={result.lines} />
            {result.items.map((r: any, i: number) => {
              const total = i === result.items.length - 1;
              const rows = (xs: any[]) =>
                xs.filter((x) => total || x.loc === r.loc);
              const entries = rows(result.entries),
                costs = rows(result.lines),
                fees = rows(result.fees);
              const channels = [
                ...new Set(
                  entries
                    .filter((x) => ["SALES", "COGS", "BASIS"].includes(x.kind))
                    .map((x) => x.channel ?? "Unlinked"),
                ),
              ];
              return (
                <article key={i} className="box">
                  <h3>
                    {total ? "Combined results" : "Event " + r.loc} ·{" "}
                    {money(r.contribution)} contribution
                  </h3>
                  <p>
                    Net sales {money(r.sales)} · Cost of sales {money(r.cost)} ·
                    Gross profit {money(r.gross)}
                  </p>
                  <p>
                    Commission {money(r.commission)} · Fees {money(r.fees)} ·
                    Direct {money(r.direct)} · Estimates {money(r.estimated)}
                  </p>
                  <strong>
                    Contribution margin {pct(r.margin)} · Shared costs{" "}
                    {money(r.shared)} · After overhead {money(r.afterShared)} ·
                    Operating margin {pct(r.operatingMargin)}
                  </strong>
                  {channels.map((channel) => {
                    const sum = (k: string) =>
                      entries
                        .filter(
                          (x) =>
                            (x.channel ?? "Unlinked") === channel &&
                            x.kind === k,
                        )
                        .reduce((n, x) => n + x.amount, 0);
                    return (
                      <p key={channel}>
                        {channel} · Sales {money(sum("SALES"))} · Booked cost{" "}
                        {money(sum("COGS"))} · Supplier change{" "}
                        {money(sum("BASIS"))}
                      </p>
                    );
                  })}
                  {!total && (
                    <>
                      <details>
                        <summary>
                          Journal and expense entries ({entries.length})
                        </summary>
                        {entries.map((j, i) => (
                          <p key={i}>
                            {j.day} · #{j.journal} · {j.kind} {money(j.amount)}{" "}
                            · {j.source}{" "}
                            {j.invoice && " · Invoice " + j.invoice}{" "}
                            {j.category} {j.allocation}
                          </p>
                        ))}
                      </details>
                      <details>
                        <summary>Invoice costs ({costs.length})</summary>
                        {costs.map((l, i) => (
                          <p key={i}>
                            {l.day} · Invoice {l.invoice} · {l.sku} {l.edition}{" "}
                            · {l.units} × {money(l.unitPaise)} · {l.basis} ·{" "}
                            {l.source}
                          </p>
                        ))}
                      </details>
                      <details>
                        <summary>Commission detail ({fees.length})</summary>
                        {fees.map((f, i) => (
                          <p key={i}>
                            {f.day} · Invoice {f.invoice} · {f.sku} ·{" "}
                            {f.agreement} · Eligible {money(f.eligible)} ·{" "}
                            {f.fixed ? "Fixed" : "Percentage"} adjustment{" "}
                            {money(f.delta)}
                          </p>
                        ))}
                      </details>
                    </>
                  )}
                </article>
              );
            })}
          </>
        )}
      </fieldset>
    </details>
  );
}
