import { requireExplicitAction, resetVerification } from "./explicitAction";
import React, { useState, useEffect } from "react";
import { call } from "../../packages/api-client";
import { Lines, useTask, stamp, money } from "../../packages/ui/shared";
import { FamilyRelease } from "./FamilyRelease";

export function PaidPickups() {
  const { run, busy, alert } = useTask();
  const [items, setItems] = useState<any[]>();
  const [shown, show] = useState<any>();
  const [cancelled, done] = useState<any>();
  const refresh = async () => setItems((await call("myPickups")).items);
  useEffect(() => {
    run(refresh);
  }, []);
  return (
    <fieldset disabled={busy} className="stack" onKeyDown={requireExplicitAction}>
      <div className="row">
        <h2>My paid pickups</h2>
        <button
          className="light"
          onClick={() => {
            show(null);
            done(null);
            run(refresh);
          }}
        >
          Refresh
        </button>
      </div>
      <p>
        Only replace a lost or missing code after checking the customer’s
        original receipt. This invalidates the previous code.
      </p>
      <p>
        An administrator must review each refund. Keep the goods on hold until approval and refund only the uncollected balance from your current drawer, including earlier shifts at this location. Copies already handed over stay with
        the customer.
      </p>
      {alert}
      {cancelled && (
        <div role="status" className="note">
          Invoice {cancelled.invoiceNumber} cancelled. Refund{" "}
          {money(cancelled.refundPaise)} from the drawer.
        </div>
      )}
      {!busy && items?.length === 0 && <p>No pending pickups on your till.</p>}
      {items?.map((i) => (
        <div className="box stack" key={JSON.stringify([i.id, i.version, i.refundRequest, i.refundStatus])}>
          <strong>
            Invoice {i.invoiceNumber} · Prepaid balance{" "}
            {money(i.remainingPaise)}
          </strong>
          <small>
            {stamp(i.created)} · {i.id}
            <br />
            {i.priority} · Review {stamp(i.dueAt)}
          </small>
          {i.outstandingLines?.map((x: any, k: number) => (
            <span key={k}>
              {x.units} × {x.skuId} · {x.location} · {x.ready} ready ·{" "}
              {x.waiting} waiting
            </span>
          ))}
          {shown?.id === i.id && (
            <div role="status" className="note no-print">
              New customer code <strong>{shown.proof}</strong>
            </div>
          )}
          {!i.refundStatus && <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = e.currentTarget;
              const reason = new FormData(f).get("reason");
              run(async () => {
                show(null);
                done(null);
                const r = await call("replacePickup", {
                  id: i.id,
                  version: i.version,
                  body: { reason },
                });
                f.reset();
                show(r);
                await refresh();
              });
            }}
          >
            <label>
              Reason for replacement
              <input name="reason" minLength={3} maxLength={300} required />
            </label>
            <button>Replace pickup code</button>
          </form>}
          {i.refundStatus==="REVIEW" ? <strong>Refund under review · Pickup paused</strong> : i.refundStatus==="APPROVED" ? (
            <form className="stack" onSubmit={e=>{e.preventDefault();run(async()=>{
              const result=await call("cancelPickup",{id:i.id,version:i.version,key:i.refundRequest,body:{requestId:i.refundRequest,countConfirmed:true}});
              // An interrupted list refresh must not offer the posted refund again.
              setItems(old => old?.filter(row => row.id !== i.id));
              done(result);show(null);await refresh();
            })}}>
              <p>Approved · {i.refundReason}</p>
              <label><input required type="checkbox"/>I verified the receipt and counted unissued copies. I have unpacked any reserved bags into loose stock.</label>
              <button>Cancel pickup and refund</button>
            </form>
          ) : <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = e.currentTarget;
              const reason = new FormData(f).get("cancelReason");
              run(async () => {
                show(null);
                done(null);
                await call("requestCancellation", {
                  id: i.id,
                  version: i.version,
                  body: { reason },
                });
                f.reset();
                done(null);
                await refresh();
              });
            }}
          >
            <label>
              Reason for cancellation
              <input
                name="cancelReason"
                minLength={3}
                maxLength={300}
                required
              />
            </label>
            <button>Request refund review</button>
          </form>}
        </div>
      ))}
    </fieldset>
  );
}
export function Handover({ familyAllowed }: { familyAllowed: boolean }) {
  const { run, busy, alert, setError } = useTask();
  const [code, enter] = useState(""),
    [ticket, display] = useState<any>(),
    [completion, setCompletion] = useState("");
  function clearPickup() {
    enter("");
    display(null);
    setError("");
    setCompletion("");
  }
  return (
    <fieldset disabled={busy} className="stack">
      <h2>Paid counter handover</h2>
      <p>
        {familyAllowed
          ? "Check a 10-character family code or a 16-character counter code. Review the items before release."
          : "Enter the 16-character counter code. For family orders, ask the school packer."}
      </p>
      <form
        className="box stack"
        onSubmit={(e) => {
          e.preventDefault();
          display(null);
          setCompletion("");
          run(async () => {
            const proof = code.trim().toLowerCase();
            if (/^[a-f0-9]{10}$/.test(proof)) {
              if (!familyAllowed) throw Error("Ask the school packer to check this family code.");
              const order = await call("inspectFamilyPickup", { body: { proof } });
              display({ ...order, family: true });
            } else if (/^[a-f0-9]{16}$/.test(proof)) {
              display(await call("inspectPickup", { body: { proof } }));
            } else {
              throw Error("Check the code length and use only digits and letters A to F.");
            }
          });
        }}
      >
        <label>
          Scan or enter customer code
          <input
            autoComplete="off"
            spellCheck={false}
            required
            value={code}
            onChange={(e) => {
              enter(e.target.value);
              display(null);
              setCompletion("");
              setError("");
            }}
          />
        </label>
        <button>Check pickup</button>
      </form>
      {alert}
      {completion && <p className="note" role="status">{completion}</p>}
      {ticket?.family ? (
        <section className="box stack" key={ticket.id + ":" + ticket.version}>
          <h3>Family order · {money(ticket.totalPaise)}</h3>
          <small>{ticket.id}</small>
          <p>Paid and packed. No payment due.</p>
          <FamilyRelease
            groups={ticket.groups}
            scannedCode={code.trim().toLowerCase()}
            warn={setError}
            release={(body) => run(async () => {
              try {
                const result = await call("handover", {
                  id: ticket.id, version: ticket.version, body,
                });
                setCompletion(
                  "Invoice #" + result.invoiceNumber + " · " +
                  (result.state === "CLOSED"
                    ? "All items collected. Do not issue again."
                    : "Partial handover recorded. Ask the family for a new code for the remaining items."),
                );
              } finally {
                display(null);
                enter("");
              }
            })}
          />
          <button className="light" onClick={clearPickup}>Clear pickup</button>
        </section>
      ) : ticket && (
        <section className="box stack" key={ticket.id}>
          <h3>
            Invoice {ticket.invoiceNumber} · Paid {money(ticket.totalPaise)}
          </h3>
          {ticket.waiting?.map((x: any, k: number) => (
            <p className="note" key={k}>
              {x.skuId} · {x.quantity} waiting for stock
            </p>
          ))}
          {ticket.state === "CANCELLED" ? (
            <div className="note" role="status">
              <b>Pickup cancelled</b>
              <p>
                {stamp(ticket.cancelledAt)} · {ticket.cancelledBy} · Refunded{" "}
                {money(ticket.refundPaise ?? 0)}. No books can be handed over
                against this code.
              </p>
            </div>
          ) : ticket.state === "WAITING" ? (
            <p role="status">
              Nothing ready to hand over. Keep this code and check again when
              stock arrives.
            </p>
          ) : ticket.state === "PART_RELEASED" ? (
            <div className="note" role="status">
              <b>
                {ticket.alreadyIssued
                  ? "Already collected this part"
                  : "Partial handover recorded"}
              </b>
              <p>
                {stamp(ticket.issuedAt)} · {ticket.issuedBy} · Released{" "}
                {money(ticket.releasePaise)}. Do not issue these copies again.
              </p>
              {ticket.proof ? (
                <>
                  <p>
                    Prepaid balance {money(ticket.remainingPaise)}. Give this
                    next code privately to the customer.
                  </p>
                  <strong className="no-print" data-testid="next-code">{ticket.proof}</strong>
                </>
              ) : (
                <p>
                  Use the latest customer code to check remaining items. The
                  original cashier can replace a lost code.
                </p>
              )}
            </div>
          ) : ticket.state === "ISSUED" ? (
            <div role="status" className="note">
              <b>
                {ticket.alreadyIssued
                  ? "Already handed over"
                  : "Handover recorded"}
              </b>
              <p>
                {stamp(ticket.issuedAt)} · {ticket.issuedBy}. Do not issue
                again.
              </p>
            </div>
          ) : (
            <p>
              No payment due. Prepaid balance {money(ticket.remainingPaise)}.
              Check quantities before giving out books.
            </p>
          )}
          {!["RESERVED", "CANCELLED"].includes(ticket.state) &&
            ticket.groups.map((g: any, k: number) => (
              <div key={k}>
                <b>{g.bagId ? "Bag " + g.bagId : "Loose items"}</b>
                <Lines
                  items={g.items.filter(
                    (i: any) => i.disposition === "HAND_OVER",
                  )}
                />
              </div>
            ))}
          {ticket.state === "RESERVED" && (
            <form
              className="stack"
              onChange={resetVerification}
              onKeyDown={requireExplicitAction}
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                const lines = ticket.groups
                  .flatMap((g: any, k: number) =>
                    g.items
                      .filter((i: any) => i.disposition === "HAND_OVER")
                      .map((i: any) => ({
                        line: i.pickupLine,
                        quantity: g.bagId
                          ? data.has("bag" + k)
                            ? i.quantity
                            : 0
                          : Number(data.get("line" + i.pickupLine)),
                      })),
                  )
                  .filter((x: any) => x.quantity > 0);
                run(async () => {
                  const modern = ticket.groups.some((g: any) =>
                    g.items.some((i: any) => i.pickupLine),
                  );
                  if (modern && !lines.length)
                    throw Error("Select at least one copy.");
                  try {
                    const result = await call("issuePickup", {
                      id: ticket.id,
                      version: ticket.version,
                      body: {
                        proof: code.trim().toLowerCase(),
                        confirmed: true,
                        ...(modern ? { lines } : {}),
                      },
                    });
                    display(result);
                    enter("");
                  } catch (e) {
                    display(null);
                    throw e;
                  }
                });
              }}
            >
              {ticket.groups.map((g: any, k: number) => {
                const included = g.items.filter(
                  (i: any) => i.disposition === "HAND_OVER",
                );
                if (!included.length) return null;
                if (!included[0].pickupLine)
                  return (
                    <div key={k}>
                      <p>Earlier invoice · Full pickup only</p>
                      <Lines items={included} />
                    </div>
                  );
                return g.bagId ? (
                  <div key={k}>
                    <label className="actions">
                      <input type="checkbox" name={"bag" + k} defaultChecked />
                      Release bag {g.bagId} together
                    </label>
                    <Lines items={included} />
                  </div>
                ) : (
                  <div key={k}>
                    <b>Loose items · Enter 0 to keep a line reserved</b>
                    {included.map((i: any) => (
                      <label key={i.pickupLine}>
                        Release {i.skuId} · {i.title} · {i.quantity} reserved
                        <input
                          required
                          type="number"
                          step={1}
                          min={0}
                          max={i.quantity}
                          name={"line" + i.pickupLine}
                          defaultValue={i.quantity}
                        />
                      </label>
                    ))}
                  </div>
                );
              })}
              <label className="actions">
                <input type="checkbox" required />I checked the customer code
                and selected quantities
              </label>
              <button>Confirm handover</button>
              <small>
                If the connection drops, check the code again before giving out
                stock.
              </small>
            </form>
          )}
          <button
            className="light"
            onClick={clearPickup}
          >
            Clear pickup
          </button>
        </section>
      )}
    </fieldset>
  );
}

export function PickupWatch() {
  const { run, busy, alert } = useTask();
  const [items, set] = useState<any[]>();
  const refresh = async () => set((await call("pickupWatch")).items);
  useEffect(() => {
    run(refresh);
  }, []);
  return (
    <fieldset disabled={busy} className="stack">
      <div className="row">
        <h2>Pickup review</h2>
        <button className="light" onClick={() => run(refresh)}>
          Refresh
        </button>
      </div>
      <p>
        Oldest deadlines first. Refresh to check current status. Review notes
        leave the payment and pickup code unchanged.
      </p>
      {alert}
      {items && (
        <strong>
          {items.filter((i) => i.priority === "ESCALATED").length} escalated ·{" "}
          {items.filter((i) => i.priority === "DUE").length} due ·{" "}
          {items.length} pending
        </strong>
      )}
      {items?.map((i) => (
        <form
          className="box stack"
          key={i.id + "-" + i.version + "-" + i.pickupVersion}
          onSubmit={(e) => {
            e.preventDefault();
            const reason = new FormData(e.currentTarget).get("reason");
            run(async () => {
              await call("reviewPickup", {
                id: i.id,
                version: i.version,
                body: { reason, pickupVersion: i.pickupVersion },
              });
              await refresh();
            });
          }}
        >
          <strong>
            {i.priority} · Invoice {i.invoiceNumber} · {i.locationId} ·{" "}
            {money(i.remainingPaise)}
          </strong>
          <small>
            Paid {stamp(i.created)} · Review {stamp(i.dueAt)} · Escalation{" "}
            {stamp(i.escalateAt)}
          </small>
          {i.outstandingLines.map((l: any, k: number) => (
            <span key={k}>
              {l.skuId} · {l.ready} ready · {l.waiting} waiting
            </span>
          ))}
          {i.refundStatus && <div className="note">
            <p>Paid on shift {i.paymentShift} · Refund drawer {i.refundShift ?? i.paymentShift}</p>
            <strong>Refund {i.refundStatus} · {i.refundReason}</strong>
            {i.originalCardPaise>0 && <p>Original card payment {money(i.originalCardPaise)} · {i.exceptionReference?"Cash exception "+i.exceptionReference:"Independent cash exception required"}</p>}
            {(i.refundStatus==="REVIEW" || (i.originalCardPaise>0 && !i.exceptionReference)) && <div className="actions">
              {(i.refundStatus==="REVIEW"?[true,false]:[true]).map(approve=><button type="button" key={String(approve)} onClick={()=>{
                const reason=window.prompt("Record why you "+(approve?"approve":"decline")+" this refund");
                if(!reason)return;
                let cardException:{reference:string;reason:string;noCardRefund:true}|undefined;
                if(approve && i.originalCardPaise>0){
                  if(!window.confirm("Have you independently verified no terminal refund or chargeback exists and a cash exception is authorized?"))return;
                  const reference=window.prompt("Independent cash exception reference")?.trim();
                  const grounds=window.prompt("Why is cash necessary for this card payment?")?.trim();
                  if(!reference||!grounds)return;
                  cardException={reference,reason:grounds,noCardRefund:true};
                }
                run(async()=>{await call("decideCancellation",{id:i.refundRequest,version:i.pickupVersion,body:{approve,reason,cardException}});await refresh()});
              }}>{approve?"Approve refund":"Decline refund"}</button>)}
            </div>}
          </div>}
          {i.reviewedAt && (
            <p className="note">
              {i.reviewer} · {stamp(i.reviewedAt)} · {i.note}
            </p>
          )}
          <label>
            Follow-up note
            <textarea name="reason" required minLength={3} maxLength={300} />
          </label>
          <small>Keep customer details and codes out of notes.</small>
          <button>Record review</button>
        </form>
      ))}
    </fieldset>
  );
}
