import React, { useEffect, useRef, useState } from "react";
import { call } from "../../packages/api-client";
import { money, stamp } from "../../packages/ui/shared";
import {
  prepareReplay,
  receiptCells,
  type Recording,
} from "../../packages/training";
import type { TrainingReport } from "../../packages/contracts/training";
import { Workflow, type WorkflowProps } from "./Workflow";
import { downloadFile, downloadTrainingReceipts } from "./WorkflowRecords";

type Page = "replay" | "receipts" | "report";

export function EasternCarrier(props: WorkflowProps) {
  const [data, setData] = useState<Recording>();
  const [error, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const [page, show] = useState<Page>("replay");
  const [initial, seek] = useState<number>();
  const top = useRef<HTMLElement>(null);
  useEffect(() => {
    let current = true;
    fail(false);
    call("trainingReplay")
      .then(prepareReplay)
      .then((result) => {
        if (current) setData(result);
      })
      .catch(() => {
        if (current) fail(true);
      });
    return () => {
      current = false;
    };
  }, [attempt]);

  const back = (
    <button className="light" onClick={() => props.navigate("Live workflow")}>
      Back to live
    </button>
  );
  if (error)
    return (
      <div className="stack">
        <p role="alert" className="error">
          Could not load and verify the Eastern Carrier training records.
        </p>
        <div className="actions">
          <button onClick={() => retry(attempt + 1)}>Try again</button>
          {back}
        </div>
      </div>
    );
  if (!data)
    return <p role="status">Checking the training receipts and booklists…</p>;
  const { report, workflow, receipts } = data;
  function open(target: Page, index?: number) {
    seek(index);
    show(target);
    top.current?.focus({ preventScroll: true });
    top.current?.scrollIntoView({ block: "start" });
  }
  return (
    <section
      className="wf stack wf-training"
      ref={top}
      tabIndex={-1}
      aria-label="Eastern Carrier training"
    >
      <div className="row">
        <div>
          <span className="tag">
            V9.34 · Read-only training · {report.reference}
          </span>
          <h2>Eastern Carrier · {receipts.length} sets</h2>
          <small>
            Recorded {stamp(workflow.events[0].at)} · Simulated scans,
            deliveries and bank entries
          </small>
        </div>
        {back}
      </div>
      <div className="wf-views" role="group" aria-label="Training records">
        <button aria-pressed={page === "replay"} onClick={() => open("replay")}>
          Interactive replay · {workflow.events.length}
        </button>
        <button
          aria-pressed={page === "receipts"}
          onClick={() => open("receipts")}
        >
          Acknowledgements · {receipts.length}
        </button>
        <button aria-pressed={page === "report"} onClick={() => open("report")}>
          Final reconciliation
        </button>
      </div>
      {page === "replay" && (
        <Workflow {...props} recording={data} initial={initial} />
      )}
      {page === "receipts" && (
        <Acknowledgements data={data} inspect={(i) => open("replay", i)} />
      )}
      {page === "report" && <Reconciliation data={data} />}
    </section>
  );
}

function Acknowledgements({
  data,
  inspect,
}: {
  data: Recording;
  inspect: (i: number) => void;
}) {
  const [school, choose] = useState("");
  const [cls, select] = useState("");
  const [search, setSearch] = useState("");
  const query = search.toLowerCase().trim();
  const { totals } = data.report;
  const rows = data.receipts.filter(
    (r) =>
      (!school || r.group.school === school) &&
      (!cls || r.group.cls === cls) &&
      (!query || receiptCells(r).join(" ").toLowerCase().includes(query)),
  );
  return (
    <>
      <div className="wf-filters wf-receipt-filters">
        <label>
          School
          <select value={school} onChange={(e) => choose(e.target.value)}>
            <option value="">All schools</option>
            {[...new Set(totals.map((g) => g.school))].map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          Class
          <select value={cls} onChange={(e) => select(e.target.value)}>
            <option value="">All classes</option>
            {[...new Set(totals.map((g) => g.cls))].map((n) => (
              <option key={n} value={n}>
                Class {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          Find a receipt
          <input
            type="search"
            placeholder="Receipt, bag, seal, dispatch or book"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      <div className="row">
        <div>
          <h2 aria-live="polite">
            {rows.length} of {data.receipts.length} acknowledgements
          </h2>
          <small>
            Open a receipt number to replay the handover. The export follows
            these filters.
          </small>
        </div>
        <div className="actions">
          {(school || cls || search) && (
            <button
              className="soft"
              onClick={() => {
                choose("");
                select("");
                setSearch("");
              }}
            >
              Clear filters
            </button>
          )}
          <button
            disabled={!rows.length}
            onClick={() => downloadTrainingReceipts(rows)}
          >
            Download receipts CSV
          </button>
        </div>
      </div>
      {!rows.length && <p className="box">No receipts match these filters.</p>}
      <div className="wf-receipts">
        {rows.map(({ index, receipt: e, dispatch, group: g }) => (
          <article className="box" key={e.id}>
            <div className="row">
              <button className="soft" onClick={() => inspect(index)}>
                {e.receipt}
              </button>
              <span className="tag">{g.bin}</span>
            </div>
            <h3>
              {g.school} · Class {g.cls} · {g.lang}
            </h3>
            <p>{g.books.join(" + ")} · Booklist verified</p>
            <p>
              <strong>Seal matched</strong> · {e.seal}
            </p>
            <small>Bag · {e.bagId}</small>
            <small>
              {e.reference} → {e.destination} · {stamp(dispatch.at)}
            </small>
            <small>
              Received by {e.actor} · {stamp(e.at)}
            </small>
          </article>
        ))}
      </div>
    </>
  );
}

function reportFile(report: TrainingReport) {
  downloadFile(
    new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
    "NBBH-training-" + report.reference + "-reconciliation.json",
  );
}
function Reconciliation({ data }: { data: Recording }) {
  const { report, workflow } = data;
  const { controls: c, bank: b, totals, units } = report;
  const p = c.physical;
  const passed =
    c.ok &&
    c.bank_reconciled &&
    p.dockClear &&
    p.returnsClear &&
    p.consistentCounts &&
    p.handoverComplete &&
    b.state === "MATCHED" &&
    b.invoice === report.invoice &&
    b.amountPaise === b.entryPaise &&
    c.inventory_ledger === c.inventory_value &&
    c.purchase_payable === "0" &&
    c.supplier_bank_difference_paise === "0";
  const titles = new Map(
    workflow.plans.flatMap((plan) =>
      plan.items.map((i) => [i.skuId, i.title] as const),
    ),
  );
  return (
    <>
      <div className="row">
        <div>
          <h2>
            {passed ? "Reconciliation passed" : "Reconciliation needs review"}
          </h2>
          <small>
            Training run · Verified {stamp(report.verifiedOn)} · Source revision{" "}
            {report.release.slice(0, 7)}
          </small>
        </div>
        <button onClick={() => reportFile(report)}>Download report JSON</button>
      </div>
      <section className="wf-checks" aria-label="Final delivery checks">
        <div className="wf-equation">
          <span>{p.attempts} dispatches</span>
          <span>− {p.rejections} rejected</span>
          <span>− {p.inTransit} in transit</span>
          <span>= {p.acknowledged} acknowledged</span>
        </div>
        <p>
          {p.verified} matched seals · {p.cartons} cartons checked ·{" "}
          {String(c.returned_before_receipt)} handed back before intake ·{" "}
          {p.missing} missing · {p.quarantined} quarantined
        </p>
      </section>
      <div className="wf-schools">
        <section className="box">
          <h2>School deliveries</h2>
          {totals.map((g) => (
            <div key={g.bin} className="line">
              <div className="row">
                <b>
                  {g.school} · Class {g.cls}
                </b>
                <strong>
                  {g.received} / {g.target} sets
                </strong>
              </div>
              <small>
                {g.bin} · {g.physicalBooks} books · {g.matched} seals matched
              </small>
            </div>
          ))}
        </section>
        <section className="box">
          <h2>
            {units.reduce((sum, item) => sum + item.units, 0)} books accounted
            for
          </h2>
          {units.map((item) => (
            <div key={item.sku} className="line row">
              <span>{titles.get(item.sku)}</span>
              <b>
                {item.units} copies · {item.held} held
              </b>
            </div>
          ))}
        </section>
      </div>
      <section className="box stack">
        <div className="row">
          <h2>
            {b.publisher} · {report.invoice}
          </h2>
          <strong className="status">Simulated bank entry · {b.state}</strong>
        </div>
        <p>
          {b.statement} · {b.reference} · Reviewed {stamp(b.reviewed)}
        </p>
        <div className="wf-money">
          {[
            ["Inventory value", c.inventory_value],
            ["Stock ledger", c.inventory_ledger],
            ["Statement debit", b.amountPaise],
            ["Payment entry", b.entryPaise],
            ["Bank difference", c.supplier_bank_difference_paise],
            ["Outstanding payable", c.purchase_payable],
          ].map(([label, value]) => (
            <div key={label}>
              <small>{label}</small>
              <h3>{money(Number(value))}</h3>
            </div>
          ))}
        </div>
        <small>
          The JSON includes all recorded inventory, delivery and accounts
          checks. No money moved.
        </small>
      </section>
    </>
  );
}
