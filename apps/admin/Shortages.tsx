import {PrintLanguage} from "./PrintLanguage";
import {schoolPrint} from "./schoolPrint";
import React, { useState } from "react";
import {
  allocate,
  draftLimit,
  eligibleCopies,
  type Coverage,
} from "../../packages/sorting";
type Need = ReturnType<typeof allocate>["needs"][number];
type Request = {
  publisher: string;
  reference: string;
  expectedAt: string;
  lines: { skuId: string; quantity: number }[];
};
type Submit = (body: Request) => void;
function Draft({
  rows,
  coverage,
  submit,
}: {
  rows: Need[];
  coverage: Coverage[];
  submit: Submit;
}) {
  const [eta, setEta] = useState("");
  const [amounts, setAmounts] = useState<Record<string, number | undefined>>(
    {},
  );
  const choices = rows.map((row) => {
    const max = Math.min(
      100000,
      draftLimit(row),
      eligibleCopies(coverage, row.skuId, eta.slice(0, 10)),
    );
    return {
      skuId: row.skuId,
      max,
      quantity: Math.min(amounts[row.skuId] ?? max, max),
    };
  });
  const lines = choices
    .filter((x) => x.quantity > 0)
    .map(({ skuId, quantity }) => ({ skuId, quantity }));
  const count = lines.reduce((sum, x) => sum + x.quantity, 0);
  const publisher = rows[0].publisher;
  return (
    <details className="draftControls">
      <summary>Prepare a purchase draft for {publisher}</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!eta || !lines.length || lines.length > 100) return;
          const reference = String(
            new FormData(e.currentTarget).get("reference") ?? "",
          ).trim();
          submit({
            publisher,
            reference,
            expectedAt: new Date(eta + ":00+05:30").toISOString(),
            lines,
          });
        }}
      >
        <p>
          Only uncovered copies that can arrive by the packing date are
          eligible. A second administrator must approve the draft in Stock
          control. No message is sent to the publisher.
        </p>
        <label>
          Expected delivery · IST
          <input
            type="datetime-local"
            required
            value={eta}
            onChange={(e) => setEta(e.target.value)}
          />
        </label>
        <label>
          Purchase reference
          <input
            name="reference"
            required
            maxLength={100}
            pattern="[a-zA-Z0-9._\-]+"
            placeholder="PO-2026-001"
          />
        </label>
        {choices.map(({ skuId, quantity, max }) => (
          <label key={skuId}>
            {skuId} · up to {max} copies
            <input
              type="number"
              min={0}
              max={max}
              step={1}
              value={quantity || ""}
              placeholder="0"
              disabled={!max}
              onChange={(e) =>
                setAmounts({ ...amounts, [skuId]: Number(e.target.value) })
              }
            />
          </label>
        ))}
        <small>Enter zero to skip a title. Up to 100 titles per draft.</small>
        {eta && !count && (
          <p className="note">
            Check the delivery date and quantities. A late shipment cannot cover
            a packing deadline.
          </p>
        )}
        <button disabled={!count || !eta || lines.length > 100}>
          Save draft · {count} {count === 1 ? "copy" : "copies"}
        </button>
      </form>
    </details>
  );
}
export function Shortages({
  coverage,
  needs,
  location,
  today,
  submit,
}: {
  coverage: Coverage[];
  needs: Need[];
  location: string;
  today: string;
  submit?: Submit;
}) {
  const [lang,setLang]=useState("en");
  const tr=schoolPrint(lang);
  const [page, change] = useState<"class" | "publisher">("class");
  const [school, setSchool] = useState("");
  const [risk, setRisk] = useState(false);
  if (!coverage.length)
    return (
      <p>
        No active bins to plan. Assign a published book list in School bins.
      </p>
    );
  const schools = [...new Set(coverage.map((bin) => bin.school))].sort();
  const rows = coverage.filter(
    (bin) =>
      (!school || bin.school === school) && (!risk || bin.sets > bin.forecast),
  );
  const sets = rows.reduce((n, bin) => n + bin.sets, 0);
  const available = rows.reduce((n, bin) => n + bin.available, 0);
  const forecast = rows.reduce((n, bin) => n + bin.forecast, 0);
  const groups = new Map<string, Need[]>();
  const titles = new Map<string, string>();
  for (const bin of coverage)
    for (const line of bin.lines)
      titles.set(
        line.skuId,
        [line.title, line.edition].filter(Boolean).join(" · "),
      );
  for (const row of [...needs].sort((a, b) => b.gap - a.gap)) {
    if (!groups.has(row.publisher)) groups.set(row.publisher, []);
    groups.get(row.publisher)!.push(row);
  }
  return (
    <section lang={lang} className="shortages stack">
      <style>{`
      .shortages .meter {height:8px;background:#ffead3;border-radius:8px;display:flex;overflow:hidden}
      .shortages .meter span {background:#19705d}
      .shortages .meter span+span {background:#77b3c5}
      .shortages .line {break-inside:avoid}
      .shortages .attention {color:#924600}
      .shortages .metrics{grid-template-columns: repeat(auto-fit,minmax(min(145px,100%),1fr))}
      .shortages .draftControls {border-top:1px solid #d5e0da;padding-top:12px}
      @media print{
        body:has(.shortages) main>*:not(:has(.shortages)):not(.dock),
        .dock:has(.shortages)>*:not(.shortages),.shortages .noPrint,.shortages .draftControls,
        body:has(.shortages) header{display:none!important}
        .shortages .box{break-inside:auto}.shortages h3{break-after:avoid}
      }
    `}</style>
      <div className="row noPrint">
        <button
          aria-pressed={page === "class"}
          className={page === "class" ? "" : "soft"}
          onClick={() => change("class")}
        >
          By school and class
        </button>
        <button
          aria-pressed={page === "publisher"}
          className={page === "publisher" ? "" : "soft"}
          onClick={() => change("publisher")}
        >
          By publisher
        </button>
        <PrintLanguage value={lang} onChange={setLang}/>
        <button className="light" onClick={() => window.print()}>
          Print report
        </button>
      </div>
      <div>
        <h2>
          {page === "class" ? tr("Class coverage") : tr("Publisher requirements")}
        </h2>
        <small>
          {location} · {today} IST ·{" "}
          {page === "class" && school ? school : tr("All schools")}
          {page === "class" && risk ? " · "+tr("At risk only") : ""}
        </small>
      </div>
      {page === "class" ? (
        <>
          <div className="row noPrint">
            <label>
              School
              <select
                value={school}
                onChange={(e) => setSchool(e.target.value)}
              >
                <option value="">All schools</option>
                {schools.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="row">
              <input
                type="checkbox"
                checked={risk}
                onChange={(e) => setRisk(e.target.checked)}
              />
              Show only sets at risk
            </label>
          </div>
          <div className="metrics">
            <div>
              <b>{sets}</b>{tr("Target sets")}
            </div>
            <div>
              <b>{available}</b>{tr("Covered today")}
            </div>
            <div>
              <b>{forecast - available}</b>{tr("Rely on arrivals")}
            </div>
            <div className="attention">
              <b>{sets - forecast}</b>{tr("Sets at risk")}
            </div>
          </div>
          <small>
            {tr("Coverage uses copies already assigned or sent, then dock and shelf stock, then confirmed arrivals by the packing date. Each set counts once. Check Packing and dispatch for sealed sets.")}
          </small>
          {!rows.length && <p>{tr("No matching bins.")}</p>}
          {rows.map((bin) => (
            <article key={bin.id} className="box stack">
              <div className="row">
                <h3>
                  {bin.school} · {bin.label}
                </h3>
                <b className={bin.forecast < bin.sets ? "attention" : "status"}>
                  {bin.forecast < bin.sets
                    ? bin.sets - bin.forecast + " "+tr("at risk")
                    : tr("Covered")}
                </b>
              </div>
              <p>
                {bin.variant} · {tr("Pack by")} {bin.due}
              </p>
              {bin.due < today && bin.assigned < bin.sets && (
                <b className="attention">
                  {tr("Packing date passed. Follow up with the school.")}
                </b>
              )}
              <div aria-hidden="true" className="meter">
                <span
                  style={{ width: (100 * bin.available) / bin.sets + "%" }}
                />
                <span
                  style={{
                    width:
                      (100 * (bin.forecast - bin.available)) / bin.sets + "%",
                  }}
                />
              </div>
              <small>
                {tr("Target")} {bin.sets} · {bin.assigned} {tr("assigned")} · {bin.available}{" "}
                {tr("covered today")} · {bin.forecast} {tr("with arrivals")}
              </small>
              {bin.lines
                .filter((x) => x.gap || x.timely || x.loose || x.dock)
                .map((line) => (
                  <div className="line" key={line.skuId}>
                    <div className="row">
                      <b>
                        {titles.get(line.skuId)} · {line.skuId}
                      </b>
                      {line.gap > 0 && (
                        <strong className="attention">{line.gap} {tr("short")}</strong>
                      )}
                    </div>
                    <small>
                      {line.assigned} {tr("assigned of")} {line.quantity * bin.sets} ·{" "}
                      {line.dock} {tr("at dock")} · {line.loose} {tr("on shelf")} ·{" "}
                      {line.timely} {tr("due on time")}
                    </small>
                  </div>
                ))}
            </article>
          ))}
        </>
      ) : (
        <>
          <p>
            {tr("Buy for the entire receiving site. Check late or excess shipments and pending drafts with the buyer before requesting more copies.")}
          </p>
          {[...groups].map(([publisher, items]) => {
            const eligible = items.filter(
              (n) =>
                draftLimit(n) > 0 &&
                eligibleCopies(coverage, n.skuId, today) > 0,
            );
            return (
              <article key={publisher} className="box stack">
                <h3>{publisher || tr("Publisher missing")}</h3>
                {items.map((n) => (
                  <div key={n.skuId} className="line">
                    <div className="row">
                      <b>
                        {titles.get(n.skuId)} · {n.skuId}
                      </b>
                      <strong className={n.gap ? "attention" : "status"}>
                        {n.gap} {tr("uncovered")}
                      </strong>
                    </div>
                    <p>
                      {n.required} {tr("required")} · {n.dock} {tr("at dock")} · {n.loose} {tr("loose")}
                      · {n.timely} {tr("due on time")}
                    </p>
                    <small>
                      {n.review} {tr("other inbound")} · {n.pending} {tr("awaiting approval")}
                    </small>
                    {n.gap > 0 &&
                      coverage.map((bin) => {
                        const missing = bin.lines.find(
                          (x) => x.skuId === n.skuId,
                        )?.gap;
                        return missing ? (
                          <p key={bin.id}>
                            {bin.label} · {bin.school} · {bin.variant} ·{" "}
                            {missing} {tr("by")} {bin.due}
                          </p>
                        ) : null;
                      })}
                  </div>
                ))}
                {submit && publisher && eligible.length > 0 && (
                  <Draft
                    key={JSON.stringify(eligible)}
                    rows={eligible}
                    coverage={coverage}
                    submit={submit}
                  />
                )}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
