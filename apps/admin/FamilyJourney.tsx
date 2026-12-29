import {schoolPrint} from "./schoolPrint";
import {PrintLanguage} from "./PrintLanguage";
import React, { useEffect, useState } from "react";
import { call } from "../../packages/api-client";
import type {
  FamilyEvent,
  FamilyRegister,
  FamilyReport,
} from "../../packages/contracts/family-report";
import { money, stamp, explain } from "../../packages/ui/shared";
import { ReceiptLink } from "./ReceiptPreview";

const labels: Record<string, [string, string, string]> = {
  guestDispute: ["Family", "Pickup paused", "Payment or collection needs an independent check."],
  resumeGuestOrder: ["Reviewer", "Pickup resumed", "The reviewer resolved the dispute."],
  guestRefund: ["Family", "Refund requested", "Collection is paused during review."],
  decideGuestRefund: ["Reviewer", "Refund decision", "The reviewer recorded a decision. This step does not pay cash."],
  payGuestRefund: ["Cashier", "Refund paid", "The cashier returned the advance for uncollected copies."],
  draft: [
    "Family",
    "Booklist",
    "Choose the school, class and language. Check the school year and editions.",
  ],
  estimate: [
    "Family",
    "Quote",
    "Check quantities, remove books already owned and choose optional items. Nothing is due online.",
  ],
  submit: [
    "Family",
    "Submitted",
    "The family accepted this quote. The school can now review it.",
  ],
  claim: [
    "Reviewer",
    "Claimed",
    "The reviewer claimed the order to check the list and available stock.",
  ],
  revise: [
    "Reviewer",
    "Revised",
    "The family must accept the revised quote before approval.",
  ],
  confirmGuestChange: [
    "Family",
    "Change confirmed",
    "The family confirmed the revised selection. The updated quote still needs acceptance.",
  ],
  amend: [
    "Family",
    "Amended",
    "The reservation was released. A new quote needs consent and approval.",
  ],
  approve: [
    "Reviewer",
    "Approved",
    "The selected copies are reserved until the payment deadline. They remain on hand.",
  ],
  reject: ["Reviewer", "Rejected", "The school declined this order."],
  withdraw: ["Family", "Withdrawn", "The family cancelled this order."],
  expired: [
    "System",
    "Expired",
    "The payment window ended and the hold was released.",
  ],
  tender: [
    "Family",
    "Cash due",
    "The family chose to pay at school. The cashier must confirm receipt.",
  ],
  openShift: [
    "Cashier",
    "Shift opened",
    "The school drawer opened with its starting float.",
  ],
  cash: [
    "Cashier",
    "Paid",
    "The cashier returned change and posted the net cash as an advance.",
  ],
  pack: [
    "Packing desk",
    "Packed",
    "The packer confirmed the items for pickup.",
  ],
  proof: [
    "Family",
    "Pickup code",
    "The family generated a single-use code. The code is never shown in replay.",
  ],
  handover: [
    "Packing desk",
    "Collected",
    "The packer verified the code and released the selected copies. Another pickup needs a new code.",
  ],
  closeShift: [
    "Cashier",
    "Counted",
    "The cashier submitted the drawer count for independent review.",
  ],
  signShift: ["Accounts", "Signed", "A separate reviewer signed the shift."],
  reopenShift: ["Accounts", "Reopened", "A bank correction reopened the shift for review. The original count is locked."],
  report: [
    "Accounts",
    "Report",
    "Review the order, inventory movements and drawer checks below.",
  ],
};
type Order = FamilyReport["order"];
const describe = (o: Order) =>
  ["Class " + o.grade, o.section, ...o.languages, o.year]
    .filter(Boolean)
    .join(" · ");
function next(o: Order) {
  if (o.paused) return "Pickup paused for review";
  switch (o.state) {
    case "REFUNDED":
      return "Remaining copies refunded";
    case "SUBMITTED":
      return "Reviewer to claim";
    case "IN_REVIEW":
      return "Reviewer to approve or revise";
    case "REVISION_REQUIRED":
      return "Family to review changes";
    case "APPROVED":
      return o.cashDue ? "Cashier to collect" : "Family to select cash";
    case "FUNDED":
      return o.packed ? "Packer to verify code" : "Ready to pack";
    case "PART_RELEASED":
      return "More copies to collect";
    case "CLOSED":
      return o.hasRefund ? "Collected and refunded" : "Collected";
    default:
      return o.state;
  }
}

function downloadReport(blob: Blob, name: string) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function Metric({ label, value,lang }: {lang:string; label: string; value: number | null }) {
  return (
    <div className="familyMetric">
      <span>{schoolPrint(lang)(label)}</span>
      <strong>{value === null ? schoolPrint(lang)("Pending") : money(value)}</strong>
    </div>
  );
}

function Report({
  data: x,
  training,
  navigate,
}: {
  data: FamilyReport;
  training: boolean;
  navigate: (name: string) => void;
}) {
  const { drawer, receipt, invoice, ledger } = x;
  const [printLang,setPrintLang]=useState("en");
  const tr=schoolPrint(printLang);
  // A native link keeps the save action on the user's click. Only the
  // locally generated report needs a temporary object URL.
  const pdf =
    !training && receipt && invoice
      ? "/api/v1/receipts/" + encodeURIComponent(receipt.id) + "/pdf"
      : null;
  return (
    <section lang={printLang} className="stack familyFinal" aria-label="Final reconciliation">
      <div className="row">
        <h3>{tr(training ? "Training reconciliation" : "Order reconciliation")}</h3>
        <b className={"familyVerdict " + x.result}>{tr(x.result)}</b>
      </div>
      <div className="familySplit">
        <div className="box stack">
          <h3>{tr("Receipt and invoice")}</h3>
          {receipt ? (
            <>
              <Metric lang={printLang} label="Cash tendered" value={receipt.tender} />
              <Metric lang={printLang} label="Change returned" value={receipt.change} />
              <Metric lang={printLang} label="Net receipt" value={receipt.amount} />
            </>
          ) : (
            <p>{tr("No cash receipt recorded.")}</p>
          )}
          {invoice && (
            <Metric lang={printLang}
              label={tr("Invoice")+" #" + invoice.number}
              value={invoice.total}
            />
          )}
          <Metric lang={printLang} label="Cash journal" value={ledger.cash} />
          {ledger.refunded != null && <Metric lang={printLang} label="Cash refunds" value={ledger.refunded} />}
          <Metric lang={printLang} label="Sales recognised" value={ledger.sales} />
          <Metric lang={printLang} label="Outstanding advance" value={ledger.advances} />
          <Metric lang={printLang} label="Inventory cost released" value={ledger.cost} />
          {!training && receipt && <small>{tr("Receipt")} {receipt.id}</small>}
        </div>
        <div className="box stack">
          <h3>{tr("School drawer")}</h3>
          {drawer ? (
            <>
              <b>{tr(drawer.status)}</b>
              <small>{training ? tr("Sample shift") : drawer.id}</small>
              <Metric lang={printLang} label="Opening cash" value={drawer.opening} />
              <Metric lang={printLang} label="Expected" value={drawer.expected} />
              <Metric lang={printLang} label="Counted" value={drawer.counted} />
              <Metric lang={printLang} label="Variance" value={drawer.variance} />
              <small>
                {tr("These amounts cover the whole shift, including other transactions.")}
              </small>
              {!training && drawer.status !== "SIGNED" && (
                <button
                  className="light"
                  onClick={() => navigate("Cash custody")}
                >
                  Open cash custody
                </button>
              )}
            </>
          ) : (
            <p>{tr("No linked cashier shift yet.")}</p>
          )}
        </div>
      </div>
      {!!x.returns?.length && <section className="box stack">
        <h3>{tr("Returns after collection")}</h3>
        <p>{tr("These requests concern goods already collected. Check Finance for settlement. The original pickup totals above stay unchanged.")}</p>
        {x.adjusted && <div>
          <Metric lang={printLang} label="Merchandise credits posted" value={x.adjusted.merchandiseCredits}/>
          <Metric lang={printLang} label="Replacement sales" value={x.adjusted.replacementSales}/>
          <Metric lang={printLang} label="Net sales after returns" value={x.adjusted.netSales}/>
          <Metric lang={printLang} label="Net cash posted including advances" value={x.adjusted.netCash}/>
        </div>}
        {x.returns.map(r=><article className="stack" key={r.id}>
          <strong>{r.quantity} × {r.sku} · {tr(r.state)}</strong>
          <small>{tr("Invoice")} #{r.originalNumber} · {tr("Request")} {r.id}</small>
          <b>{tr("Reconciliation")} · {tr(r.reconciliation)}</b>
          <Metric lang={printLang} label="Return value" value={r.returnPaise}/>
          {r.replacement && <p>{tr("Replacement")} {r.replacement}{r.replacementNumber && " · "+tr("Invoice")+" #"+r.replacementNumber}</p>}
          {r.posted && <Metric lang={printLang} label={r.cashPaise < 0 ? "Cash outflow posted" : "Additional cash received"} value={Math.abs(r.cashPaise)}/>}
          {r.pendingInspection != null && <p>{tr("Awaiting inspection")} · {r.pendingInspection}</p>}
        </article>)}
      </section>}
      <div className="box stack">
        <h3>{tr("Order checks")}</h3>
        {x.checks.map((c) => (
          <div key={c.label} className="familyMetric">
            <span>{tr(c.label)}</span>
            <b className={"familyVerdict " + c.status}>{tr(c.status)}</b>
          </div>
        ))}
        <small>
          {tr("Bank settlement and other orders are outside this report.")}
        </small>
      </div>
      <div className="actions familyTools">
        <PrintLanguage value={printLang} onChange={setPrintLang}/>
        {pdf && invoice && (
          <>
            <a
              className="button"
              href={pdf + "?download=1"+(printLang==="en"?"":"&lang="+printLang)}
              download={"receipt-" + invoice.number + ".pdf"}
            >
              Download receipt PDF
            </a>
            <ReceiptLink className="button light" href={pdf+(printLang==="en"?"":"?lang="+printLang)} selectableLanguage={false}>
              Open receipt PDF
            </ReceiptLink>
          </>
        )}
        <button
          className="light"
          onClick={() =>
            downloadReport(
              new Blob(
                [
                  JSON.stringify(
                    {
                      mode: training ? "Training" : "ERP",
                      currency: "INR paise",
                      ...x,
                    },
                    null,
                    2,
                  ),
                ],
                { type: "application/json" },
              ),
              training
                ? "lakeview-training.json"
                : "order-" + x.order.id + ".json",
            )
          }
        >
          Download report
        </button>
        <button className="light" onClick={() => window.print()}>
          Print report
        </button>
      </div>
    </section>
  );
}

function Journey({
  data: x,
  training = false,
  navigate,
}: {
  data: FamilyReport;
  training?: boolean;
  navigate: (name: string) => void;
}) {
  const [position, setPosition] = useState<number | null>(training ? 0 : null),
    [playing, play] = useState(false);
  const history: FamilyEvent[] = [...x.history, { at: x.asOf, op: "report" }];
  const last = history.length - 1,
    index = Math.min(position ?? last, last),
    step = history[index],
    final = index === last;
  const jump = (i: number) => {
    play(false);
    setPosition(i === last ? null : i);
  };
  useEffect(() => {
    if (!playing) return;
    if (final) {
      play(false);
      return;
    }
    const timer = setTimeout(() => setPosition(index + 1), 4500);
    return () => clearTimeout(timer);
  }, [playing, index, final]);
  const [who, title, text] = labels[step.op] ?? ["Staff", step.op, ""];
  const prior = history.slice(0, index + 1);
  const moves = prior.flatMap((e) => e.moves ?? []);
  const paid = prior.some((e) => e.op === "cash"),
    showBase = training && index === 0;
  const lines = x.items.filter((i) => !showBase || !i.optional);
  const total = lines.reduce((n, i) => n + i.pricePaise * i.quantity, 0);
  const released = step.moves
    ?.filter((m) => m.units < 0)
    .reduce((n, m) => n - m.units, 0);
  return (
    <div className="stack familyJourney">
      <div className="row">
        <div>
          <div className="familyKicker">
            {training
              ? "Training · Simulated cash"
              : "ERP order · " + x.order.state}
          </div>
          <h2>{x.school}</h2>
          <b>{describe(x.order)}</b>
        </div>
        <small>{training ? "School pickup · Read only" : x.order.id}</small>
      </div>
      {!training && (
        <p>
          {next(x.order)} · Updated {stamp(x.asOf)}
        </p>
      )}
      <div className="familyTools familyControls">
        <label>
          Replay stage
          <select value={index} onChange={(e) => jump(Number(e.target.value))}>
            {history.map((h, i) => (
              <option key={i} value={i}>
                {i + 1}. {labels[h.op]?.[1] ?? h.op}
              </option>
            ))}
          </select>
        </label>
        <div className="actions">
          <button
            onClick={() => {
              if (final) setPosition(0);
              play(!playing);
            }}
          >
            {playing ? "Pause" : final ? "Replay from start" : "Play"}
          </button>
          <button
            className="light"
            disabled={!index}
            onClick={() => jump(index - 1)}
          >
            Back
          </button>
          <button
            className="light"
            disabled={final}
            onClick={() => jump(index + 1)}
          >
            Next
          </button>
          <button className="light" onClick={() => jump(last)}>
            Final report
          </button>
        </div>
      </div>
      <progress
        className="familyTools"
        aria-label="Order replay progress"
        value={index + 1}
        max={history.length}
      />
      <div className="familyScene" aria-live="polite">
        <div className="familyKicker">
          Step {index + 1} of {history.length} · {who}
          {!training && " · " + stamp(step.at)}
        </div>
        <h3>{final ? x.result : title}</h3>
        <p>{text}</p>
        {showBase && (
          <strong>
            Required set {money(total)} · Two optional notebooks for{" "}
            {money(40000)}
          </strong>
        )}
        {step.amount != null && (
          <strong>Accepted total {money(step.amount)}</strong>
        )}
        {step.op === "openShift" && x.drawer && (
          <strong>Opening cash {money(x.drawer.opening)}</strong>
        )}
        {paid && x.receipt && !final && (
          <strong>
            Received {money(x.receipt.tender)} · Change{" "}
            {money(x.receipt.change)} · Net {money(x.receipt.amount)}
          </strong>
        )}
        {released != null && released > 0 && (
          <p>
            {released} {released === 1 ? "copy" : "copies"} handed over
            {step.op === "handover" && x.invoice
              ? " · Invoice #" + x.invoice.number
              : ""}
          </p>
        )}
        {step.op === "closeShift" && x.drawer?.counted != null && (
          <p>Latest count {money(x.drawer.counted)}</p>
        )}
      </div>
      <div className="box stack">
        <div className="row">
          <h3>{training ? "School booklist" : "Current order lines"}</h3>
          <strong>{money(total)}</strong>
        </div>
        {!training && !final && (
          <small>
            The list reflects the latest quote. Movements below are cumulative
            up to the selected step.
          </small>
        )}
        {lines.map((i) => {
          const own = moves.filter((m) => m.sku === i.skuId),
            held = final ? i.held : own.reduce((n, m) => n + m.held, 0),
            out = final ? i.out : own.reduce((n, m) => n - m.units, 0);
          return (
            <div key={i.skuId} className="familyLine">
              <div>
                <strong>
                  {i.quantity} × {i.title}
                </strong>
                <small>
                  {[
                    i.edition,
                    i.optional && "Optional",
                    money(i.pricePaise) + " each",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </div>
              <small>
                {held} held · {out} collected
                {final && !!i.refunded && <> · {i.refunded} refunded</>}
              </small>
              <b>{money(i.pricePaise * i.quantity)}</b>
            </div>
          );
        })}
      </div>
      {final && <Report data={x} training={training} navigate={navigate} />}
    </div>
  );
}

// Deliberately disconnected from the live order APIs. The training case has
// no usable account, proof, recovery secret or operational document identifier.
function lakeview(): FamilyReport {
  const items = [
    {
      skuId: "M",
      title: "Maths",
      edition: "School edition",
      quantity: 1,
      pricePaise: 50000,
    },
    {
      skuId: "G",
      title: "Geography",
      edition: "Illustrated edition",
      quantity: 1,
      pricePaise: 30000,
    },
    {
      skuId: "N",
      title: "Notebook",
      edition: "A4 ruled",
      quantity: 2,
      pricePaise: 20000,
      optional: true,
    },
  ].map((i) => ({ ...i, held: 0, out: i.quantity, released: true }));
  const at = (i: number) =>
    new Date(Date.UTC(2026, 11, 26, 18, 25 + i)).toISOString();
  const history = [
    "draft",
    "estimate",
    "submit",
    "claim",
    "approve",
    "tender",
    "openShift",
    "cash",
    "pack",
    "proof",
    "handover",
    "closeShift",
    "signShift",
  ].map((op, i) => ({
    op,
    at: at(i),
    ...(op === "submit" && { amount: 120000 }),
    ...(["approve", "handover"].includes(op) && {
      moves: items.map((l) => ({
        sku: l.skuId,
        held: op === "approve" ? l.quantity : -l.quantity,
        units: op === "approve" ? 0 : -l.quantity,
      })),
    }),
  }));
  return {
    school: "Lakeview School",
    schoolId: "TRAINING",
    asOf: at(13),
    order: {
      id: "SAMPLE",
      created: at(0),
      grade: "3",
      section: null,
      languages: ["Bengali"],
      year: "2027–28",
      total: 120000,
      state: "CLOSED",
      packed: true,
      cashDue: false,
    },
    history,
    items,
    receipt: { id: "SAMPLE", tender: 150000, change: 30000, amount: 120000 },
    invoice: { number: "1", total: 120000 },
    drawer: {
      id: "SAMPLE",
      opening: 30000,
      counted: 150000,
      expected: 150000,
      status: "SIGNED",
      variance: 0,
    },
    ledger: { cash: 120000, sales: 120000, advances: 0, cost: 89000 },
    checks: [
      "Accepted quote",
      "Receipt and change",
      "Invoice and editions",
      "Copies held and collected",
      "Cash, advances and sales",
      "Inventory cost",
      "Shift count and sign-off",
    ].map((label) => ({ label, status: "Match" as const })),
    result: "Reconciled",
  };
}
const example = lakeview();
export function FamilyReplay({ navigate }: { navigate: (n: string) => void }) {
  return (
    <section className="shopDesk stack">
      <h2>Family pickup replay</h2>
      <p>
        Practise a four-copy order from booklist to reconciliation. This example
        cannot post transactions, reserve books or release a pickup.
      </p>
      <Journey data={example} training navigate={navigate} />
    </section>
  );
}

export function FamilyOrders({
  school,
  navigate,
}: {
  school: string;
  navigate: (name: string) => void;
}) {
  const [filter, setFilter] = useState({
    q: "",
    grade: "",
    scope: "all",
    page: 1,
  });
  const [selection, select] = useState("");
  const [follow, watch] = useState(false);
  const [list, show] = useState<FamilyRegister>();
  const [data, report] = useState<FamilyReport>();
  const [error, fail] = useState(""),
    [revision, reload] = useState(0);
  const [refreshing, busy] = useState(false);
  useEffect(() => {
    if (!selection || !follow || refreshing || error) return;
    const timer = setInterval(() => {
      if (!document.hidden) reload((n) => n + 1);
    }, 10000);
    return () => clearInterval(timer);
  }, [selection, follow, refreshing, error]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      busy(true);
      try {
        const result = selection
          ? await call("familyReport", {
              id: school,
              query: { order: selection },
              signal,
            })
          : await call("familyRegister", {
              id: school,
              query: { ...filter, page: String(filter.page) },
              signal,
            });
        if (signal.aborted) return;
        if (selection) {
          report(result);
          if (["Cancelled", "Expired", "Reconciled"].includes(result.result))
            watch(false);
        } else show(result);
        fail("");
      } catch (e) {
        if (!signal.aborted) {
          fail(explain(e));
          watch(false);
          report(undefined);
          show(undefined);
        }
      } finally {
        if (!signal.aborted) busy(false);
      }
    }
    load();
    return () => controller.abort();
  }, [filter, school, selection, revision]);
  const change = (patch: Partial<typeof filter>) => {
    show(undefined);
    fail("");
    setFilter({ ...filter, page: 1, ...patch });
  };
  return (
    <section className="stack">
      <div className="row familyTools">
        <h3>Family orders</h3>
        <div className="actions">
          {selection &&
            data &&
            !["Cancelled", "Expired", "Reconciled"].includes(data.result) && (
              <button
                className="light"
                aria-pressed={follow}
                onClick={() => watch(!follow)}
              >
                {follow ? "Stop following" : "Follow order · 10s"}
              </button>
            )}
          {selection && (
            <button
              className="light"
              onClick={() => {
                select("");
                watch(false);
                report(undefined);
                show(undefined);
                fail("");
              }}
            >
              Back to orders
            </button>
          )}
          <button
            disabled={refreshing}
            className="light"
            onClick={() => reload((n) => n + 1)}
          >
            {selection ? "Refresh order" : "Refresh orders"}
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="error">
          Could not refresh. {error}
        </p>
      )}
      {refreshing && <small role="status">Checking ERP records…</small>}
      {selection ? (
        data &&
        data.order.id === selection && (
          <Journey key={data.order.id} data={data} navigate={navigate} />
        )
      ) : (
        <>
          <form
            className="familyFilters"
            key={school}
            onSubmit={(e) => {
              e.preventDefault();
              const fields = new FormData(e.currentTarget);
              change({
                q: String(fields.get("q")),
                grade: String(fields.get("grade")),
                scope: String(fields.get("scope")),
              });
            }}
          >
            <label>
              Order, receipt or language
              <input
                name="q"
                type="search"
                maxLength={100}
                defaultValue={filter.q}
              />
            </label>
            <label>
              Class filter
              <input name="grade" maxLength={40} defaultValue={filter.grade} />
            </label>
            <label>
              Order status
              <select name="scope" defaultValue={filter.scope}>
                <option value="all">All orders</option>
                <option value="open">Open</option>
                <option value="collected">Collected</option>
                <option value="refunded">Any refund</option>
                <option value="stopped">Cancelled or expired</option>
              </select>
            </label>
            <button>Find orders</button>
          </form>
          <small>
            Search a submitted order and replay its history. Reviewers, cashiers
            and packers continue work in Orders at their own desks.
          </small>
          {list && (
            <>
              {!list.rows.length && <p>No matching orders for this school.</p>}
              {list.rows.map((o) => (
                <div key={o.id} className="box familyLine">
                  <div>
                    <b>{describe(o)}</b>
                    <small>
                      {o.id} · {stamp(o.created)}
                    </small>
                  </div>
                  <div>
                    <strong>{money(o.total)}</strong>
                    <small>{next(o)}</small>
                  </div>
                  <button
                    className="light"
                    onClick={() => {
                      select(o.id);
                      fail("");
                    }}
                  >
                    View order
                  </button>
                </div>
              ))}
              {(list.more || list.page > 1) && (
                <div className="actions">
                  <button
                    disabled={list.page === 1}
                    onClick={() => change({ page: list.page - 1 })}
                  >
                    Previous orders
                  </button>
                  Page {list.page}
                  <button
                    disabled={!list.more}
                    onClick={() => change({ page: list.page + 1 })}
                  >
                    Next orders
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
