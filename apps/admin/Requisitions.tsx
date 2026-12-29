import { requireExplicitAction } from "./explicitAction";
import {PrintLanguage} from "./PrintLanguage";
import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { useTask, stamp, money } from "../../packages/ui/shared";
export function SubmitRequest({ plan }: { plan: any }) {
  const { run, alert, busy } = useTask();
  const [saved, set] = useState(false);
  const h = plan.history[0];
  if (!h || plan.pending || !plan.neededBy || (!h.purchase && !h.transfer))
    return (
      <p>
        To request supply, set a future deadline and refresh a draft with
        outstanding demand.
      </p>
    );
  return (
    <fieldset disabled={busy} className="stack">
      <legend>Request supply · draft {h.revision}</legend>
      {alert}
      {saved ? (
        <p role="status">
          Request submitted. Refresh requisitions to see the review.
        </p>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget),
              kind = f.get("kind");
            run(async () => {
              await call("submitRequisition", {
                id: plan.id,
                version: h.revision,
                body: {
                  kind,
                  quantity: kind === "PURCHASE" ? h.purchase : h.transfer,
                  planVersion: plan.version,
                  expectedAt: new Date(
                    f.get("arrival") + "+05:30",
                  ).toISOString(),
                  reason: f.get("reason"),
                },
              });
              set(true);
            });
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
                <option value="PURCHASE">
                  Supplier purchase · {h.purchase}
                </option>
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
      )}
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
  const [lang,setLang]=useState("en");
  const [items, set] = useState<any[]>();
  const { run, busy, alert } = useTask();
  const refresh = async () => {
    set((await call("requisitions")).items);
    await reload();
  };
  return (
    <fieldset className="stack" disabled={busy}>
      <legend>
        {source ? "Approved warehouse dispatches" : "Requisitions"}
      </legend>
      <button className="soft" onClick={() => run(refresh)}>
        Refresh requisitions
      </button>
      {alert}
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
          <div className="box stack" key={JSON.stringify([x.id,x.version,x.stale,x.currentQuantity])}>
            <h3>
              {x.number} · {x.skuId} · {status}
            </h3>
            {!source && (
              <div className="row">
                <PrintLanguage value={lang} onChange={setLang}/>
                {(["requisitionPdf", "requisitionExcel"] as const).map((op) => (
                  <button
                    key={op}
                    className="light"
                    onClick={() =>
                      run(async () => {
                        const blob = await call(op, { id: x.id, query:{lang} });
                        const a = document.createElement("a");
                        a.href = URL.createObjectURL(blob);
                        a.download =
                          x.number +
                          (op === "requisitionPdf" ? ".pdf" : ".xlsx");
                        a.click();
                        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
                      })
                    }
                  >
                    {op === "requisitionPdf"
                      ? "Requisition PDF"
                      : "Requisition Excel"}
                  </button>
                ))}
              </div>
            )}
            <p>
              {x.kind} · {x.quantity} units to {x.destination} · Expected{" "}
              {stamp(x.expectedAt)} · Needed {stamp(x.neededBy)}
            </p>
            <p>
              Draft {x.draft} revision {x.revision} · Requested by {x.maker}
            </p>
            {x.publisher && (
              <p>
                Publisher {x.publisher} · {money(x.unitCostPaise)} each · Total{" "}
                {money(x.unitCostPaise * x.quantity)}
              </p>
            )}
            {x.document && (
              <p>
                Document {x.document} · {x.received} received ·{" "}
                {x.state==="CANCELLED"?0:x.quantity - x.received} remaining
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
                current draft {x.currentQuantity ?? "unset"}. Check deadline and
                terms.
              </p>
            )}
            {!source && open && (
              <form
                className="stack"
                onKeyDown={requireExplicitAction}
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const decision = (
                    e.nativeEvent as SubmitEvent
                  ).submitter?.getAttribute("value");
                  if (!decision) return;
                  run(async () => {
                    await call("reviewRequisition", {
                      id: x.id,
                      version: x.version,
                      body: { decision, reason: f.get("reason") },
                    });
                    await refresh();
                  });
                }}
              >
                <label>
                  Decision reason
                  <input name="reason" required minLength={3} maxLength={300} />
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
                    run(async () => {
                      if (
                        !confirm(
                          source
                            ? "Confirm physical dispatch and move the approved quantity into transit?"
                            : "Create and sign the purchase order at the approved quantity and cost?",
                        )
                      )
                        return;
                      await call("convertRequisition", {
                        id: x.id,
                        version: x.version,
                        body: { confirmed: true },
                      });
                      await refresh();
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
    </fieldset>
  );
}
