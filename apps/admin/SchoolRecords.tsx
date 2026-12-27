import {schoolPrint} from "./schoolPrint";
import React, { useMemo, useState } from "react";
import type { WorkflowPlan } from "../../packages/contracts/workflow";
import type {
  Plan,
  Shipment,
  Waiting,
} from "../../packages/contracts/fulfilment";
import { stamp } from "../../packages/ui/shared";
const QRCode = require("./qr/index.js");

export const classNameFor = (p: WorkflowPlan, lang="en") =>
  [
    schoolPrint(lang)("Class")+" " + p.classLabel,
    p.section,
    p.languages,
    p.year,
    p.kind,
    "v" + p.version,
  ]
    .filter(Boolean)
    .join(" · ");
export const contents = (p: WorkflowPlan) =>
  p.items
    .map(
      (i) =>
        i.quantity +
        " × " +
        i.title +
        (i.edition ? " (" + i.edition + ")" : "") +
        " [" +
        i.skuId +
        "]",
    )
    .join(" · ");
export const deliveryStatus = (s: Shipment, now: number) =>
  s.received
    ? "Received"
    : Date.parse(s.expectedAt) < now
      ? "Overdue"
      : "In transit";
export const sealStatus = (s: Shipment) =>
  !s.sealRequired
    ? "Legacy transfer"
    : s.received
      ? s.seal
        ? "Matched"
        : "Review required"
      : s.verified
        ? "Checked at dispatch"
        : "Review required";
export const bagStatus = (b: Waiting) =>
  b.reserved
    ? "Reserved"
    : b.check === "INVESTIGATE"
      ? "Investigate"
      : b.check === "PENDING"
        ? "Check pending"
        : b.check === "PASSED"
          ? "Dispatch checked"
          : "At station";
export function BagQR({ id,label }: { id: string;label?:string }) {
  const { size, path } = useMemo(() => {
    const qr = new QRCode(-1, 0);
    qr.addData(id);
    qr.make();
    const size = qr.getModuleCount();
    let path = "";
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        if (qr.isDark(y, x)) path += "M" + x + " " + y + "h1v1h-1z";
    return { size, path };
  }, [id]);
  return (
    <svg
      aria-label={label || "Bag " + id}
      role="img"
      width="128"
      height="128"
      viewBox={[-4, -4, size + 8, size + 8].join(" ")}
      shapeRendering="crispEdges"
    >
      <rect x="-4" y="-4" width={size + 8} height={size + 8} fill="white" />
      <path d={path} fill="black" />
    </svg>
  );
}
export function csvCell(input: unknown) {
  const raw = String(input ?? "");
  // Spreadsheet software may treat even a quoted cell as a formula.
  const value = /^[\s\u0000-\u001F]*[=+@-]/.test(raw) ? "'" + raw : raw;
  return '"' + value.replaceAll('"', '""') + '"';
}
export function exportRegister(
  plans: Plan[],
  shipments: Shipment[],
  waiting: Waiting[],
  receiving: boolean,
  now: number,
  lang="en",
) {
  const tr=schoolPrint(lang);
  const byId = new Map(plans.map((p) => [p.id, p]));
  const common = (id: string) => {
    const p = byId.get(id)!;
    return [
      p.school,
      p.schoolId,
      p.year,
      p.classLabel,
      p.section,
      p.languages,
      p.kind,
      p.version,
      p.id,
      contents(p),
    ];
  };
  const rows: unknown[][] = [
    [
      "School",
      "School site",
      "Academic year",
      "Class",
      "Section",
      "Languages",
      "Booklist type",
      "Version",
      "Booklist ID",
      "Contents",
      "Bag ID",
      "Status",
      "Packed IST",
      "Batch passed IST",
      "Origin",
      "Destination",
      "Dispatch",
      "Sent IST",
      "Due IST",
      "Sender",
      "Seal status",
      "Matched seal on arrival",
      "Receipt",
      "Receiver",
      "Received IST",
    ].map(tr),
  ];
  for (const b of waiting)
    rows.push([
      ...common(b.recipeId),
      b.id,
      tr(bagStatus(b)),
      stamp(b.packed ?? ""),
      stamp(b.reviewed ?? ""),
      b.site,
      b.destination,
      ...Array(9).fill(""),
    ]);
  for (const s of shipments)
    rows.push([
      ...common(s.recipeId),
      s.bagId,
      tr(deliveryStatus(s, now)),
      stamp(s.packed ?? ""),
      stamp(s.reviewed ?? ""),
      s.origin,
      s.destination,
      s.reference,
      stamp(s.sent),
      stamp(s.expectedAt),
      s.sender,
      tr(sealStatus(s)),
      s.seal,
      s.receipt,
      s.receiver,
      stamp(s.received ?? ""),
    ]);
  const csv =
    rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  const url = URL.createObjectURL(
    new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download =
    "NBBH-" +
    (receiving ? "school-receiving" : "dispatch") +
    "-" +
    new Date(now).toISOString().slice(0, 10) +
    ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function Label({
  plan,
  id,
  reference: ref,
  showQR = true,
  lang="en",
}: {
  plan: Plan;
  id: string;
  reference?: string;
  showQR?: boolean;
  lang?:string;
}) {
  return (
    <div className="sf-label" lang={lang}>
      {showQR && <BagQR id={id} />}
      <div>
        <strong>{plan.school}</strong>
        <p>{classNameFor(plan,lang)}</p>
        <small>{contents(plan)}</small>
        {ref && <p>{schoolPrint(lang)("Dispatch")} {ref}</p>}
        <code>{id}</code>
      </div>
    </div>
  );
}
export function ClassRecords({
  lang="en",
  plan,
  rows,
  waiting,
  receiving,
  now,
}: {
  plan: Plan;
  lang?:string;
  rows: Shipment[];
  waiting: Waiting[];
  receiving: boolean;
  now: number;
}) {
  const tr=schoolPrint(lang);
  const [ref, select] = useState(""),
    [printing, print] = useState<"labels" | "register" | null>(null);
  const labels = [
    ...waiting.map((b) => ({
      value: "pack-" + b.id,
      id: b.id,
      ref: "",
      status: bagStatus(b),
    })),
    ...rows.map((s) => ({
      value: s.id,
      id: s.bagId,
      ref: s.reference,
      status: deliveryStatus(s, now),
    })),
  ];
  const item = labels.find((x) => x.value === ref) ?? labels[0];
  const t = rows.find((s) => s.id === item?.value),
    b = !t ? waiting.find((x) => x.id === item?.id) : undefined;
  const received = rows.filter((s) => s.received);
  const printRows = receiving ? received : rows;
  React.useEffect(() => {
    if (!printing) return;
    const reset = () => print(null);
    window.addEventListener("afterprint", reset);
    const frame = requestAnimationFrame(() => {
      window.print();
      reset();
    });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("afterprint", reset);
    };
  }, [printing]);
  if (!item) return null;
  return (
    <section className="sf-panel stack">
      <div className="row">
        <h3 className="grow">
          {receiving ? "Delivery records" : "Labels and manifest"}
        </h3>
        <button
          className="light"
          onClick={() => exportRegister([plan], rows, waiting, receiving, now,lang)}
        >
          Class CSV
        </button>
        {!receiving && waiting.length > 0 && (
          <button className="light" onClick={() => print("labels")}>
            Print class labels
          </button>
        )}
        {!!printRows.length && (
          <button className="light" onClick={() => print("register")}>
            {receiving ? "Print class receipts" : "Print manifest"}
          </button>
        )}
      </div>
      <label>
        Bag record
        <select value={item.value} onChange={(e) => select(e.target.value)}>
          {labels.map((x) => (
            <option key={x.value} value={x.value}>
              {x.ref || x.id} · {x.status}
            </option>
          ))}
        </select>
      </label>
      <div className="sf-pair">
        <Label
          lang={lang}
          id={item.id}
          plan={plan}
          reference={item.ref}
          showQR={!receiving}
        />
        <div className="sf-track">
          {(t?.packed || b?.packed) && (
            <p>Packed · {stamp(t?.packed ?? b?.packed ?? "")}</p>
          )}
          {(t?.reviewed || b?.reviewed) && (
            <p>Batch passed · {stamp(t?.reviewed ?? b?.reviewed ?? "")}</p>
          )}
          {t ? (
            <>
              <b>
                {t.origin} → {t.destination} · {item.status}
              </b>
              <p>
                Sent by {t.sender} · {stamp(t.sent)}
              </p>
              <p>
                Seal · {sealStatus(t)} {t.seal}
              </p>
              {t.received ? (
                <p>
                  Receipt {t.receipt} · {t.receiver} · {stamp(t.received)}
                </p>
              ) : (
                <p>Expected {stamp(t.expectedAt)}</p>
              )}
            </>
          ) : (
            <b>{item.status}</b>
          )}
        </div>
      </div>
      {printing && (
        <div className="sf-print" lang={lang}>
          {printing === "labels" ? (
            <div className="sf-labels">
              {waiting.map((x) => (
                <Label lang={lang} key={x.id} plan={plan} id={x.id} />
              ))}
            </div>
          ) : (
            <>
              <h2>
                NBBH · {tr(receiving ? "School receipts" : "Dispatch manifest")}
              </h2>
              <h3>
                {plan.school} · {classNameFor(plan,lang)}
              </h3>
              <p>{contents(plan)}</p>
              <p>
                {printRows.length} {tr("transfers")} · {received.length} {tr("Received")} ·
                {tr("Printed")} {stamp(new Date().toISOString())}
              </p>
              <table>
                <thead>
                  <tr>
                    <th>{tr("Dispatch / Bag")}</th>
                    <th>{tr("Route / Sent")}</th>
                    <th>{tr("Arrival seal")}</th>
                    <th>{tr("Receipt / Receiver")}</th>
                  </tr>
                </thead>
                <tbody>
                  {printRows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        {r.reference}
                        <br />
                        {r.bagId}
                      </td>
                      <td>
                        {r.origin} → {r.destination}
                        <br />
                        {stamp(r.sent)}
                      </td>
                      <td>{r.seal || tr(sealStatus(r))}</td>
                      <td>
                        {r.received ? (
                          <>
                            {r.receipt} · {r.receiver}
                            <br />
                            {stamp(r.received)}
                          </>
                        ) : (
                          tr(deliveryStatus(r, now))
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}
    </section>
  );
}
