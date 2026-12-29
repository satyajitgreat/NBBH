import { requireExplicitAction, resetVerification } from "./explicitAction";
import { PrintLanguage } from "./PrintLanguage";
import React, { useState } from "react";
import { call as readReport } from "../../packages/api-client/browser";
import { useDeskPosting } from "./useDeskPosting";
import { stamp, money } from "../../packages/ui/shared";
export function SubmitRequest({
  plan,
  send,
}: {
  plan: any;
  send: (fields: FormData) => void;
}) {
  const h = plan.history[0];
  if (!h || plan.pending || !plan.neededBy || (!h.purchase && !h.transfer))
    return (
      <p>
        To request supply, set a future deadline and refresh a draft with
        outstanding demand.
      </p>
    );
  return (
    <fieldset className="stack">
      <legend>Request supply · draft {h.revision}</legend>
      <form onKeyDown={requireExplicitAction}
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          send(new FormData(e.currentTarget));
        }}
      >
        <label>
          Supply source
          <select name="kind">
            {h.transfer > 0 && (
              <option value="TRANSFER">
                Warehouse transfer · {h.transfer}
              </option>
            )}
            {h.purchase > 0 && (
              <option value="PURCHASE">Supplier purchase · {h.purchase}</option>
            )}
          </select>
        </label>
        <label>
          Expected arrival (IST)
          <input type="datetime-local" required name="arrival" />
        </label>
        <label>
          Request reason
          <input required name="reason" minLength={3} maxLength={300} />
        </label>
        <button>Submit requisition</button>
      </form>
    </fieldset>
  );
}
export function Requisitions({
  user,
  source,
  reload,
}: {
  user: string;
  source: boolean;
  reload: () => Promise<void>;
}) {
  const [lang, setLang] = useState("en");
  const [items, set] = useState<any[]>();
  const [current, ready] = useState(false);
  const [confirmation, report] = useState("");
  const { run, busy, feedback, submit, refresh, locked, pending } =
    useDeskPosting("requisition");
  const rejected = async () => ready(false);
  const load = async () => {
    ready(false);
    set((await readReport("requisitions")).items);
    ready(true);
    await reload();
  };
  return (
    <fieldset className="stack" disabled={busy}>
      <legend>
        {source ? "Approved warehouse dispatches" : "Requisitions"}
      </legend>
      <button className="soft" disabled={pending} onClick={() => refresh(load)}>
        Refresh requisitions
      </button>
      {feedback}
      {confirmation && (
        <p role="status" className="status">
          {confirmation}
        </p>
      )}
      {items && !current && !busy && !locked && (
        <p>Refresh requisitions before taking another action.</p>
      )}
      <div hidden={!current || locked}>
        {items?.length === 0 && <p>No requests.</p>}
        {items?.map((x) => {
          const open = x.state === "APPROVED" || x.state === "SUBMITTED";
          const status =
            x.state !== "CONVERTED"
              ? x.state
              : x.received === x.quantity
                ? "FULFILLED"
                : x.received
                  ? "PARTIALLY RECEIVED"
                  : "AWAITING RECEIPT";
          return (
            <div className="box stack" key={x.id}>
              <h3>
                {x.number} · {x.skuId} · {status}
              </h3>
              {!source && (
                <div className="row">
                  <PrintLanguage value={lang} onChange={setLang} />
                  {(["requisitionPdf", "requisitionExcel"] as const).map(
                    (op) => (
                      <button
                        key={op}
                        className="light"
                        onClick={() =>
                          run(async () => {
                            const blob = await readReport(op, {
                              id: x.id,
                              query: { lang },
                            });
                            const a = document.createElement("a");
                            a.href = URL.createObjectURL(blob);
                            a.download =
                              x.number +
                              (op === "requisitionPdf" ? ".pdf" : ".xlsx");
                            a.click();
                            setTimeout(
                              () => URL.revokeObjectURL(a.href),
                              30000,
                            );
                          })
                        }
                      >
                        {op === "requisitionPdf"
                          ? "Requisition PDF"
                          : "Requisition Excel"}
                      </button>
                    ),
                  )}
                </div>
              )}
              <p>
                {x.kind} · {x.quantity} units to {x.destination} · Expected{" "}
                {stamp(x.expectedAt)} · Needed {stamp(x.neededBy)}
              </p>
              <p>
                Draft {x.draft} revision {x.revision} · Requested by {x.maker}
              </p>
              {!source && <small>Request ID {x.id}</small>}
              {x.publisher && (
                <p>
                  Publisher {x.publisher} · {money(x.unitCostPaise)} each ·
                  Total {money(x.unitCostPaise * x.quantity)}
                </p>
              )}
              {x.document && (
                <p>
                  Document {x.document} · {x.received} received ·{" "}
                  {x.state === "CANCELLED" ? 0 : x.quantity - x.received}{" "}
                  remaining
                </p>
              )}
              {x.late && (open || x.document) && <b>Arrival overdue</b>}
              {x.events?.map((e: any, i: number) => (
                <small key={i}>
                  {e.state} · {stamp(e.posted)} · {e.actor} · {e.reason}
                </small>
              ))}
              {open && x.stale && (
                <p role="alert">
                  Review changes before proceeding. Requested {x.quantity},
                  current draft {x.currentQuantity ?? "unset"}. Check deadline
                  and terms.
                </p>
              )}
              {!source && open && (
                <form onKeyDown={requireExplicitAction}
                  key={x.version}
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    const decision = (
                      e.nativeEvent as SubmitEvent
                    ).submitter?.getAttribute("value");
                    if (!decision) return;
                    submit(() => {
                      report("");
                      return {
                        op: "reviewRequisition",
                        id: x.id,
                        version: x.version,
                        body: { decision, reason: f.get("reason") },
                        saved: () => report(x.number + " · " + decision),
                        rejected,
                        read: load,
                      };
                    });
                  }}
                >
                  <label>
                    Decision reason
                    <input
                      name="reason"
                      required
                      minLength={3}
                      maxLength={300}
                    />
                  </label>
                  {x.state === "SUBMITTED" && x.maker !== user && (
                    <>
                      {!x.stale && (
                        <button value="APPROVED">Approve requisition</button>
                      )}
                      <button className="light" value="REJECTED">
                        Reject requisition
                      </button>
                    </>
                  )}
                  <button
                    className="light"
                    value={x.stale ? "SUPERSEDED" : "CANCELLED"}
                  >
                    {x.stale ? "Mark superseded" : "Cancel request"}
                  </button>
                </form>
              )}
              {x.state === "APPROVED" &&
                !x.stale &&
                (source || (x.kind === "PURCHASE" && x.actor === user)) && (
                  <button
                    onClick={() =>
                      submit(() => {
                        if (
                          !confirm(
                            source
                              ? "Confirm physical dispatch and move the approved quantity into transit?"
                              : "Create and sign the purchase order at the approved quantity and cost?",
                          )
                        )
                          return;
                        report("");
                        return {
                          op: "convertRequisition",
                          id: x.id,
                          version: x.version,
                          body: { confirmed: true },
                          saved: (result) =>
                            report(
                              (source
                                ? "Dispatch recorded"
                                : "Purchase order signed") +
                                " · " +
                                result.reference +
                                " · Document " +
                                result.document,
                            ),
                          rejected,
                          read: load,
                        };
                      })
                    }
                  >
                    {source
                      ? "Dispatch approved transfer"
                      : "Create approved purchase order"}
                  </button>
                )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
