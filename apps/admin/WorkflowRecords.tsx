import {schoolPrint} from "./schoolPrint";
import React from "react";
import type {
  Workflow,
  WorkflowPlan,
  WorkflowEvent as Event,
} from "../../packages/contracts/workflow";
import { recipeOf, stageOf, stages, type Lane } from "../../packages/workflow";
import { stamp } from "../../packages/ui/shared";
import {
  receiptCells,
  receiptColumns,
  type TrainingReceipt,
} from "../../packages/training";
import { BagQR, classNameFor, csvCell } from "./SchoolRecords";

export function indexRecords(data: Workflow) {
  const plans = new Map(data.plans.map((p) => [p.id, p]));
  const bins = new Map(data.bins.map((b) => [b.id, b]));
  return { plans, bins };
}
type Index = ReturnType<typeof indexRecords>;
const join = (...parts: (string | null | undefined)[]) =>
  parts.filter(Boolean).join(" · ");
function describe(e: Event, index: Index) {
  const plan = index.plans.get(recipeOf(e) ?? "");
  const bin = "binId" in e && e.binId ? index.bins.get(e.binId) : undefined;
  const route =
    "destination" in e && e.destination
      ? e.site + " → " + e.destination
      : e.site;
  const sku =
    "skuId" in e ? plan?.items.find((i) => i.skuId === e.skuId) : null;
  const part = "skuId" in e ? e.quantity + " × " + (sku?.title || e.skuId) : "";
  const receipt = "reference" in e ? e.reference : null;
  const cargo =
    "lr" in e && e.lr
      ? join(
          e.carrier,
          e.lr,
          e.po,
          "ordinal" in e && e.ordinal ? "Carton " + e.ordinal : null,
        )
      : "";
  const context = join(
    plan?.school,
    plan && classNameFor(plan),
    bin?.label,
    route,
  );
  const title = () => {
    switch (e.kind) {
      case "LOAD":
        return (
          e.cartons + " carton" + (e.cartons === 1 ? "" : "s") + " registered"
        );
      case "ETA":
        return "Carrier arrival revised · " + stamp(e.eta);
      case "CARTON":
        return (
          e.lines.reduce((n, x) => n + x.quantity, 0) + " books checked in"
        );
      case "DOCK_CHECK":
        return e.quantity + " sent for independent review";
      case "DOCK_REVIEW":
        if (!e.approved)
          return "Review declined · " + e.quantity + " still set aside";
        return (
          e.quantity +
          (e.action === "RECOUNT"
            ? " received after recount"
            : e.action === "CARRIER_RETURN"
              ? " handed back to carrier"
              : " returned to publisher before receipt")
        );
      case "PLACE":
      case "PICK":
        return part + " → " + bin?.label;
      case "RELEASE":
        return part + " released from " + bin?.label;
      case "SHELF":
        return part + " moved to shelf stock";
      case "SEND":
        return part + " sent to packing";
      case "ACK":
        return part + " acknowledged at station";
      case "PACK":
        return "Set packed";
      case "UNPACK":
        return "Bag unpacked";
      case "REPACK":
        return "Original bag replaced";
      case "BATCH":
        return (
          "Batch of " +
          e.quantity +
          " · " +
          (e.passed ? "Sample passed" : "Investigation required")
        );
      case "INSPECT":
        return e.passed ? "Dispatch check passed" : "Dispatch check failed";
      case "DISPATCH":
        return e.replacement
          ? "Replacement dispatched"
          : e.site === plan?.schoolId
            ? "Set dispatched"
            : "Onward transfer sent";
      case "REJECT":
        return (
          "School rejected · " + e.issue.toLowerCase().replaceAll("_", " ")
        );
      case "RETURN":
        return "Warehouse return confirmed";
      case "DENIED":
        return {
          BAG: "Wrong bag blocked",
          SEAL: "Wrong seal blocked",
          DUPLICATE: "Duplicate receipt blocked",
          UNKNOWN: "Receipt attempt declined",
        }[e.cause];
      case "RECEIVE":
        return e.seal
          ? "Acknowledged · Seal matched"
          : "Acknowledged · No matched seal on record";
    }
  };
  const details = join(
    cargo,
    receipt,
    "bagId" in e ? e.bagId : null,
    e.kind === "CARTON"
      ? join(
          e.lines.map((i) => i.quantity + " × " + i.skuId).join(", "),
          ...e.exceptions.map(
            (x) => x.quantity + " for review · " + x.description,
          ),
        )
      : null,
    e.kind === "RECEIVE"
      ? join(
          e.replacement
            ? "Replacement"
            : e.site !== plan?.schoolId
              ? "Onward transfer"
              : null,
          e.receipt,
          e.seal,
        )
      : null,
    e.kind === "DOCK_CHECK" || e.kind === "DOCK_REVIEW"
      ? join(
          "Report " + e.lineNo,
          e.action.toLowerCase().replaceAll("_", " "),
          e.edition,
          e.kind === "DOCK_REVIEW" ? e.receipt : null,
        )
      : null,
    e.kind === "DISPATCH"
      ? join(
          e.verified ? "Seal checked" : "No verified dispatch seal",
          "Due " + stamp(e.expectedAt),
        )
      : null,
    e.kind === "DENIED" ? "No new receipt was created" : null,
    e.kind === "PICK" ? "From loose stock" : null,
  );
  return { title: title(), context, details, plan };
}
export function describeRecords(events: Event[], index: Index) {
  return events.map((e, i) => ({ e, i, ...describe(e, index) }));
}
type RecordLine = ReturnType<typeof describeRecords>[number];
export function Focus({ row, caption }: { row: RecordLine; caption?: string }) {
  const { e, context, title, details } = row;
  const attention =
    e.kind === "DENIED" ||
    e.kind === "REJECT" ||
    e.kind === "DOCK_CHECK" ||
    (e.kind === "DOCK_REVIEW" && !e.approved) ||
    ("passed" in e && !e.passed) ||
    (e.kind === "CARTON" && e.exceptions.length > 0) ||
    (e.kind === "RECEIVE" && !e.seal);
  return (
    <section className={"wf-focus" + (attention ? " wf-review" : "")}>
      <div className="grow">
        <span className="tag">
          {stages[stageOf(e)]} · {stamp(e.at)}
        </span>
        <h2>{caption || title}</h2>
        {caption && <p>Latest event · {title}</p>}
        <p>{context}</p>
        <p className="wf-ref">{join(details, e.actor)}</p>
      </div>
      {"bagId" in e && <BagQR id={e.bagId} />}
    </section>
  );
}
function Line({ lane, active }: { lane: Lane; active: boolean }) {
  const p = lane.plan;
  return (
    <div className={"wf-lane" + (active ? " wf-active" : "")}>
      <h3>{classNameFor(p)}</h3>
      {!lane.bins.length && (
        <small>
          {p.items.map((i) => i.quantity + " × " + i.title).join(" · ")}
        </small>
      )}
      {lane.bins.map((bin) => (
        <div key={bin.id} className="wf-bin">
          <b>
            {bin.site} / {bin.label}
          </b>{" "}
          · {bin.sorted} / {bin.target} sorted
          <div>
            {p.items.map((i) => {
              const n = bin.parts.get(i.skuId) ?? 0,
                need = i.quantity * bin.target;
              return (
                <p key={i.skuId}>
                  {i.title} {i.edition} · {n}/{need}{" "}
                  {n < need && <strong> · {need - n} needed</strong>}
                </p>
              );
            })}
          </div>
        </div>
      ))}
      <div className="wf-numbers">
        <span>{lane.packed} pack actions</span>
        {!!lane.retired && <span>{lane.retired} unpacked or repacked</span>}
        <span>{lane.school.attempts} school dispatches</span>
        {!!lane.school.rejections && (
          <span>{lane.school.rejections} rejected</span>
        )}
        <span>{lane.school.received} received</span>
        {!!lane.school.replacementsReceived && (
          <span>{lane.school.replacementsReceived} replacements included</span>
        )}
        <span>{lane.school.matched} seals matched</span>
        {lane.received > lane.school.received && (
          <span>{lane.received - lane.school.received} onward receipts</span>
        )}
      </div>
      {!!(lane.school.received + lane.school.inTransit) && (
        <progress
          aria-label={"Receipts for " + p.school + " " + classNameFor(p)}
          value={lane.school.received}
          max={lane.school.received + lane.school.inTransit}
        />
      )}
    </div>
  );
}
export function SchoolRegister({
  lanes,
  current,
}: {
  lanes: Lane[];
  current?: WorkflowPlan;
}) {
  const schools = new Map<string, Lane[]>();
  for (const l of lanes) {
    const id = l.plan.schoolId;
    if (!schools.has(id)) schools.set(id, []);
    schools.get(id)!.push(l);
  }
  return (
    <div className="wf-schools">
      {[...schools].map(([id, list]) => (
        <section key={id} className="wf-school">
          <div className="row">
            <h2>
              {list[0].plan.school} · {id}
            </h2>
            <b>
              {list.reduce((n, l) => n + l.school.received, 0)} received ·{" "}
              {list.reduce((n, l) => n + l.school.inTransit, 0)} in transit
            </b>
          </div>
          {list.map((l) => (
            <Line key={l.plan.id} lane={l} active={l.plan.id === current?.id} />
          ))}
        </section>
      ))}
    </div>
  );
}
export function exportReceipts(rows: RecordLine[], asOf: string,lang="en") {
  const tr=schoolPrint(lang);
  const cells: unknown[][] = [
    [
      "School",
      "School ID",
      "Class",
      "Section",
      "Languages",
      "Year",
      "Version",
      "Booklist ID",
      "Origin",
      "Destination",
      "Bag ID",
      "Dispatch",
      "Receipt",
      "Matched seal",
      "Receiver",
      "Received IST",
      "Transfer type",
    ].map(tr),
  ];
  for (const { e, plan: p } of rows) {
    if (e.kind !== "RECEIVE" || !p) continue;
    cells.push([
      p.school,
      p.schoolId,
      p.classLabel,
      p.section,
      p.languages,
      p.year,
      p.version,
      p.id,
      e.site,
      e.destination,
      e.bagId,
      e.reference,
      e.receipt,
      e.seal,
      e.actor,
      stamp(e.at),
      tr(e.replacement
        ? "Replacement"
        : e.site === p.schoolId
          ? "School"
          : "Onward"),
    ]);
  }
  downloadCSV(cells, "NBBH-receipts-" + asOf.slice(0, 10) + ".csv");
}
export function downloadTrainingReceipts(rows: TrainingReceipt[],lang="en") {
  downloadCSV(
    [receiptColumns.map(schoolPrint(lang)), ...rows.map(receiptCells)],
    "NBBH-training-" + rows.length + "-receipts.csv",
  );
}
function downloadCSV(cells: unknown[][], name: string) {
  const csv =
    cells.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  downloadFile(
    new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
    name,
  );
}
export function downloadFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function Log({
  rows,
  jump,
}: {
  rows: RecordLine[];
  jump: (pos: number) => void;
}) {
  const [q, set] = React.useState(""),
    [limit, more] = React.useState(30);
  const match = q.toLowerCase().trim();
  const found = rows.filter(({ title, context, details, e }) =>
    [title, context, details, e.actor, "skuId" in e ? e.skuId : ""]
      .join(" ")
      .toLowerCase()
      .includes(match),
  );
  return (
    <details className="box">
      <summary>Activity log · {rows.length} records</summary>
      <label>
        Find an event
        <input
          type="search"
          placeholder="Carrier, LR, PO, bin, SKU, bag, seal or receipt"
          value={q}
          onChange={(ev) => {
            set(ev.target.value);
            more(30);
          }}
        />
      </label>
      {!found.length && <p>No matching events through this point.</p>}
      {found
        .slice(-limit)
        .reverse()
        .map(({ e, i, title, context, details }) => (
          <div className="line row" key={e.id}>
            <div className="grow">
              <small>
                {stamp(e.at)} · {e.actor}
              </small>
              <p>
                <b>{title}</b> · {context}
              </p>
              <small>{details}</small>
            </div>
            <button className="soft" onClick={() => jump(i)}>
              View event
            </button>
          </div>
        ))}
      {found.length > limit && (
        <button className="light" onClick={() => more(limit + 50)}>
          More events
        </button>
      )}
    </details>
  );
}
