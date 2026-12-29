import { requireExplicitAction, resetVerification } from "./explicitAction";
import { StockQueue, stockParams, type StockView } from "./StockQueue";
import type { StockList } from "../../packages/contracts/stockQuery";
import {PrintLink} from "./PrintLanguage";
import {WorkOrders,Amendment} from "./WorkOrders";
import React, { useEffect, useState } from "react";
import {SealCounts} from "./SealCounts";
import {SampleOpenings} from "./SampleOpenings";
import {EditionChecks} from "./EditionChecks";
import {StockHistory} from "./StockHistory";
import {PublisherClaim, claimOpen} from "./PublisherClaim";
import type { Operation } from "../../packages/api-client";
import { call } from "../../packages/api-client/browser";
import { useDeskPosting, type SubmitPosting } from "./useDeskPosting";
import { money, stamp } from "../../packages/ui/shared";
type User = { userId: string; role: string; locations: string[] };
type RowProps = { row: any; submit: SubmitPosting; load: () => Promise<void> };
function Disposal({ row, submit, load }: RowProps) {
  return (
    <form onKeyDown={requireExplicitAction} onChange={resetVerification}
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const f = e.currentTarget, d = new FormData(f);
        const body = {
          reference: String(d.get("reference")), quantity: Number(d.get("quantity")),
          reason: String(d.get("reason")), certified: true,
        };
        submit(() => {
          if (!confirm("Record certified disposal of " + body.quantity + " copies of " + row.skuId + "? Another administrator must approve.")) return;
          return {op: "disposeClaim", id: row.id, version: row.version, body, saved: () => f.reset(), read: load};
        });
      }}
    >
      <label>Certificate reference<input name="reference" required maxLength={100}/></label>
      <label>Disposed copies<input name="quantity" type="number" min={1} max={row.outstanding} required/></label>
      <label>Reason<input name="reason" required minLength={3}/></label>
      <label><input type="checkbox" required/> I hold the signed publisher disposal certificate.</label>
      <button>Submit supplier disposal</button>
    </form>
  );
}
function ProposeCounterDiscount({ row, submit, load }: RowProps) {
  return (
    <form onKeyDown={requireExplicitAction}
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget, d = new FormData(form);
        const body = {
          locationId: row.locationId,
          kind: String(d.get("kind")),
          value: Number(d.get("value")),
          minimumPaise: Number(d.get("minimumPaise")),
          reason: String(d.get("reason")),
          previous: row.previous,
        };
        submit(() => ({op: "proposeCounterDiscount", body, saved: () => form.reset(), read: load}));
      }}
    >
      <label>
        Rule type
        <select name="kind" defaultValue="PERCENT">
          <option value="PERCENT">Percent of loose total</option>
          <option value="AMOUNT">Fixed amount off (paise)</option>
        </select>
      </label>
      <label>
        Discount value (basis points or paise)
        <input name="value" type="number" min={0} step={1} required />
      </label>
      <label>
        Minimum loose total in paise
        <input name="minimumPaise" type="number" min={0} step={1} defaultValue={0} required />
      </label>
      <label>
        Reason
        <input name="reason" required minLength={3} />
      </label>
      <button>Propose counter discount</button>
    </form>
  );
}
export function StockDesk({ user }: { user: User }) {
  const admin = user.role === "ADMIN",
    wh = user.role === "WAREHOUSE",
    loc = user.locations[0];
  const [split,selectSplit]=useState<Record<string,boolean>>({});
  const [draftRows,rows]=useState([0]);
  const [desk, set] = useState<any>(),
    [message, notice] = useState(""),
    [stale, setStale] = useState(false),
    { run, busy, feedback, submit: post, pending, locked, refresh } = useDeskPosting("stock");
  const submit: SubmitPosting = build => post(() => {
    notice("");
    return build();
  });
  const latest = React.useRef(0);
  const view = React.useRef<StockView>({});
  const load = () => fetchDesk(view.current);
  const fetchDesk = async (filters: StockView, listsOnly = false) => {
    const sequence = ++latest.current;
    // Keep the last complete desk if one section fails. Do not let a slow
    // refresh from a nested form overwrite a more recent stock change.
    const inventory = call("stockDesk", { query: stockParams(filters) });
    if (listsOnly) {
      const current = await inventory;
      if (sequence === latest.current) {
        view.current = filters;
        set((previous: any) => ({ ...previous, ...current }));
      }
      return;
    }
    // Keep drafts visible but block posting against an incomplete refresh.
    setStale(true);
    const [d, seals, samples, cases] = await Promise.all([
      inventory,
      call("sealCounts"),
      call("sampleDesk"),
      admin || wh ? call("inspectionCases") : undefined,
    ]);
    d.seals = seals.items;
    d.samples = samples.items;
    if (cases) {
      d.inspections = cases.items;
      d.intake = cases.pending;
    }
    if (admin) {
      const [changes, events, prices, discounts] = await Promise.all([
        call("supplierChanges"), call("serviceEvents"), call("setPrices"), call("counterDiscounts"),
      ]);
      d.changes = changes.items;
      d.events = events.items;
      d.prices = prices.items;
      d.discounts = discounts.items;
    }
    if (sequence === latest.current) {
      view.current = filters;
      set(d);
      setStale(false);
    }
  };
  function controls(list: StockList, key: "transfers" | "purchases" | "checks") {
    const applied = view.current[list];
    return <StockQueue key={JSON.stringify([list,applied])}
      list={list} applied={applied} {...desk.pages[key]} shown={desk[key].length}
      change={(next) => run(() => fetchDesk({...view.current,[list]:next},true))} />;
  }
  useEffect(() => {
    run(load);
  }, []);
  function action(
    op: Operation,
    label: string,
    row?: any,
    fields: string[] = [],
    extra: Record<string, unknown> = {},
  ) {
    return (
      <form onKeyDown={requireExplicitAction}
        key={JSON.stringify([op, row?.id, row?.version, extra])}
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget,
            body: any = { ...Object.fromEntries(new FormData(f)), ...extra };
          submit(() => {
            if(op==="purchase"){
              body.lines=draftRows.map(k=>{
                const skuId=body["sku"+k],quantity=Number(body["qty"+k]);
                delete body["sku"+k];delete body["qty"+k];
                const edition=body["edition"+k]?.trim();delete body["edition"+k];
                return {skuId,quantity,...(edition?{edition}:{})};
              });
            }
            if(op==="matchInvoice"||op==="splitInvoice"||op==="proposeCorrection"||op==="acceptGoods"){
              body.lines=row.lines.map((line:any,k:number)=>{
                const quantity=Number(body["qty"+k]||0),unitPaise=Number(body["cost"+k]);
                delete body["qty"+k];delete body["cost"+k];
                return {skuId:line.skuId,quantity,...(op!=="acceptGoods"?{unitPaise}:{})};
              }).filter((x:any)=>x.quantity>0);
              if(!body.lines.length)throw Error("Enter at least one quantity.");
              if(op==="splitInvoice"&&body.lines.some((x:any)=>!x.unitPaise))throw Error("Enter the billed rate for each included title.");
            }
            if(op==="reviewChange"&&!confirm(label+" · "+row.snapshot.reference+" · "+money(row.snapshot.creditPaise??row.snapshot.valuePaise)+"?"))return;
            if(op==="closePurchaseDraft"&&!confirm(label+" "+row.reference+"? This will release the pending quantity and keep the reason in the purchase history."))return;
            if(op==="resolveCount"&&!confirm(extra.action==="ADJUST"?
              "Post a stock and accounting adjustment of "+(row.recount-row.expected)+" units for "+row.skuId+"?":
              "Request a new blind count without changing stock?"))return;
            if(body.creditPaise!=null)body.creditPaise=Number(body.creditPaise);
            if(["decideInspection","dispatchReturn","verifyCredit","receiveRejected","rejectClaim"].includes(op)&&
              !confirm(label+" · "+(body.quantity??row.rejected??(op==="rejectClaim"?claimOpen(row):row.quantity))+" × "+row.skuId+" · "+row.reference+"?"))return;
            if (body.expectedAt)
              body.expectedAt = new Date(
                body.expectedAt + ":00+05:30",
              ).toISOString();
            if (body.rateBps != null) body.rateBps = Number(body.rateBps);
            if (body.quantity != null) body.quantity = Number(body.quantity);
            if (body.unitPaise != null) body.unitPaise = Number(body.unitPaise);
            return {
              op, id: row?.id, version: row?.version, body,
              read: () => {
                const list = op === "purchase" ? "purchase" : op === "dispatch" ? "transfer" : op === "countStart" ? "count" : undefined;
                return list ? fetchDesk({...view.current,[list]:undefined}) : load();
              },
              saved(result) {
                notice(label + " · " + (result.state ?? "Saved") +
                  (result.state === "STALE" ? " · Movement detected. Start a new count." : ""));
                f.reset();
                if (op === "purchase") rows([0]);
              },
              async rejected(code) {
                if (op === "signPurchase" || op === "closePurchaseDraft") {
                  if (["SHORTAGE_CHANGED","ARRIVAL_AFTER_PACK_DATE","DRAFT_CLOSED","REVIEW_ORDER","STALE_VERSION"].includes(code)) {
                    await load();
                    if (["SHORTAGE_CHANGED","ARRIVAL_AFTER_PACK_DATE"].includes(code))
                      throw Error("Demand or arrivals changed. Check Shortages and close the outdated draft before requesting a revised quantity.");
                    throw Error("The order changed or its arrival date has passed. Review the refreshed order before continuing.");
                  }
                } else if (code === "STALE_VERSION") await load();
              },
            };
          });
        }}
      >
        {fields.map((k) => (
          <label key={k}>
            {
              {
                skuId: "SKU",
                rateBps: "Discount in basis points (500 = 5%, 0 disables)",
                quantity:
                  op === "countReview"
                    ? "Independent recount"
                    : op === "countSubmit"
                      ? "Physical count"
                      : "Units",
                reference: op==="changeRate"?"Amendment reference":op==="rejectClaim"?"Publisher refusal reference":op==="receiveRejected"?"Return receipt reference":"Document reference",
                origin:"Stock source",
                creditPaise:"Verified credit in paise",
                purchaseReference:"Matched purchase order reference",
                destination: "Destination",
                publisher: "Publisher ID",
                expectedAt: "Expected arrival (IST)",
                invoiceDate: "Invoice date",
                unitPaise: op==="changeRate"?"New agreed unit rate in paise":"Unit cost in paise",
                reason: "Reason",
              }[k]
            }
            {k==="origin"?<select name={k} required defaultValue="">
              <option value="" disabled>Choose source</option>
              <option value="LOOSE">Loose saleable units</option>
              <option value="CUSTOMER_RETURN">Customer return awaiting inspection</option>
            </select>:k === "destination" ? (
              <select name={k} defaultValue="" required>
                <option value="" disabled>
                  Select location
                </option>
                {desk.destinations.map((l: string) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            ) : (
              <input
                name={k}
                type={
                  k === "expectedAt"
                    ? "datetime-local"
                    : k === "invoiceDate"
                      ? "date"
                      : ["quantity", "unitPaise", "rateBps","creditPaise"].includes(k)
                        ? "number"
                        : "text"
                }
                min={op.startsWith("count") || k === "rateBps" ? 0 : 1}
                max={k === "rateBps" ? 9999 : op==="receiveRejected"&&k==="quantity" ? row.outstanding : undefined}
                minLength={k === "reason" ? 3 : 1}
                required
              />
            )}
          </label>
        ))}
        {op==="purchase"&&<>
          {draftRows.map((k,i)=><div className="box stack" key={k}>
            <label>SKU {i+1}<input name={"sku"+k} required maxLength={100}/></label>
            <label>Edition {i+1} (optional)<input name={"edition"+k} maxLength={100}/></label>
            <label>Units {i+1}<input type="number" name={"qty"+k} min={1} max={100000} required/></label>
            {draftRows.length>1&&<button type="button" className="light" onClick={()=>rows(draftRows.filter(x=>x!==k))}>Remove line {i+1}</button>}
          </div>)}
          <button className="light" disabled={draftRows.length>=100} type="button"
            onClick={()=>rows([...draftRows,Math.max(...draftRows)+1])}>Add purchase line</button>
        </>}
        {(op==="matchInvoice"||op==="splitInvoice"||op==="proposeCorrection"||op==="acceptGoods")&&row.lines.map((line:any,k:number)=>
          !line.quantity?null:op==="splitInvoice"?line.invoiced<line.quantity&&<div className="box stack" key={line.skuId}>
            <label>{line.skuId} billed units · up to {line.quantity-line.invoiced}<input type="number" name={"qty"+k} min={0} max={line.quantity-line.invoiced} placeholder="0"/></label>
            <label>{line.skuId} billed rate in paise<input name={"cost"+k} type="number" min={1}/></label>
          </div>:op!=="acceptGoods"?<div className="box stack" key={line.skuId}>
            <label>{line.skuId} invoice units<input name={"qty"+k} type="number" min={1} max={100000} required/></label>
            <label>{line.skuId} invoice unit cost in paise<input name={"cost"+k} type="number" min={1} required/></label>
          </div>:line.remaining>0&&<label key={line.skuId}>{line.skuId} received now · up to {line.remaining}
            <input type="number" name={"qty"+k} min={0} max={line.remaining} placeholder="0"/>
          </label>)}
        <button>{label}</button>
      </form>
    );
  }
  return (
    <fieldset disabled={busy} className="stack">
      <div className="row">
        <h2>Stock control</h2>
        <button className="light" disabled={pending} onClick={() => refresh(load)}>
          Refresh
        </button>
      </div>
      {feedback}
      {message && <p role="status">{message}</p>}
      {stale && !busy && !pending && <p role="alert">Refresh stock control before continuing.</p>}
      {desk && (
        <fieldset disabled={locked || stale} className="stack">
          {admin&&<><StockHistory/><EditionChecks userId={user.userId}/></>}
          <small>
            Inventory updated {stamp(desk.asOf)} · Up to 200 per page, open records first
          </small>
          {admin && (
            <details className="box">
              <summary>Full-set discounts</summary>
              <p>
                Applies to complete sealed bags at checkout. A different
                administrator must approve each change. Each copy must keep
                at least one paise of refund value after rounding.
              </p>
              {desk.prices.map((r: any) => (
                <details key={r.id} className="box">
                  <summary>
                    {r.id} · {r.rateBps / 100}% active
                    {r.draftId ? " · Pending" : ""}
                  </summary>
                  {r.draftId ? (
                    <>
                      <p>
                        {r.creator} proposed {r.draftBps / 100}% · {r.reason}
                      </p>
                      {r.creator !== user.userId && (
                        <>
                          {action(
                            "decidePrice",
                            "Approve discount",
                            { id: r.draftId, version: 1 },
                            [],
                            { approve: true },
                          )}
                          {action(
                            "decidePrice",
                            "Reject change",
                            { id: r.draftId, version: 1 },
                            [],
                            { approve: false },
                          )}
                        </>
                      )}
                    </>
                  ) : (
                    action(
                      "proposePrice",
                      "Propose discount",
                      { id: r.id },
                      ["rateBps", "reason"],
                      { recipeId: r.id, previous: r.previous },
                    )
                  )}
                </details>
              ))}
            </details>
          )}
          {admin && desk.discounts && (
            <details className="box">
              <summary>Counter discount rules</summary>
              <p>
                Applies to loose items at checkout. A different administrator
                must approve each change. Zero disables the rule.
              </p>
              {desk.discounts.map((r: any) => (
                <details key={r.locationId} className="box">
                  <summary>
                    {r.locationId} ·{" "}
                    {r.value > 0
                      ? r.kind === "PERCENT"
                        ? r.value / 100 + "% active"
                        : money(r.value) + " off active"
                      : "No active rule"}
                    {r.draftId ? " · Pending" : ""}
                  </summary>
                  {r.draftId ? (
                    <>
                      <p>
                        {r.creator} proposed{" "}
                        {r.draftKind === "PERCENT"
                          ? r.draftValue / 100 + "%"
                          : money(r.draftValue)}{" "}
                        · minimum {money(r.draftMinimumPaise)} · {r.reason}
                      </p>
                      {r.creator !== user.userId && (
                        <>
                          {action(
                            "decideCounterDiscount",
                            "Approve counter discount",
                            { id: r.draftId, version: 1 },
                            [],
                            { approve: true },
                          )}
                          {action(
                            "decideCounterDiscount",
                            "Decline counter discount",
                            { id: r.draftId, version: 1 },
                            [],
                            { approve: false },
                          )}
                        </>
                      )}
                    </>
                  ) : (
                    <ProposeCounterDiscount row={r} submit={submit} load={load} />
                  )}
                </details>
              ))}
            </details>
          )}
          {wh && (
            <details className="box">
              <summary>Dispatch loose stock</summary>
              {action("dispatch", "Dispatch stock", null, [
                "reference",
                "skuId",
                "quantity",
                "destination",
                "expectedAt",
              ])}
            </details>
          )}
          {admin && (
            <details className="box">
              <summary>New purchase order</summary>
              <p>
                Draft only. A second ADMIN must approve the terms. No supplier
                message will be sent.
              </p>
              {action("purchase", "Save purchase draft", null, [
                "reference",
                "publisher",
                "destination",
                "expectedAt",
              ])}
            </details>
          )}
          {!admin && (
            <details className="box">
              <summary>Blind stock count</summary>
              <p>
                Count loose units including reserved copies. Exclude sealed bags
                and inspection stock.
              </p>
              {action("countStart", "Begin count", null, ["skuId"])}
            </details>
          )}
          <h3>Transfers</h3>
          {controls("transfer", "transfers")}
          {!desk.transfers.length && <p>No transfers.</p>}
          {desk.transfers.map((t: any) => (
            <section className="box stack" key={t.id + ":" + t.version}>
              <b>
                {t.reference} · {t.skuId} · {t.state}
              </b>
              <p>
                {t.origin} → {t.destination} · {t.received} of {t.quantity}{" "}
                received · {t.remaining} in transit
              </p>
              <small>Expected {stamp(t.expectedAt)}</small>
              {wh &&
                loc === t.destination &&
                t.remaining > 0 &&
                t.sender !== user.userId &&
                action("acknowledge", "Confirm physical receipt", t, [
                  "reference",
                  "quantity",
                ])}
            </section>
          ))}
          {admin&&<details className="box">
            <summary>Supplier adjustments · {desk.changes.filter((x:any)=>x.state==="PENDING").length} awaiting review</summary>
            <p>Check the original document before approving. A different administrator must decide within 24 hours. Decline expired or outdated proposals.</p>
            {desk.changes.map((c:any)=>{
              const s=c.snapshot;
              return <article key={c.id} className="line stack">
                <b>{s.kind} · {s.reference} · {c.state}</b>
                <span>{s.publisher} · {s.source} {s.purchase} {s.invoiceDate?.slice(0,10)} · {money(s.valuePaise)}</span>
                {s.lines.map((x:any)=><small key={x.skuId}>{x.skuId} · {x.quantity} × {money(x.unitPaise)}</small>)}
                {s.kind==="AMENDMENT"?<><strong>{s.cancel?"Cancel the entire supplier order":"Revise delivery and quantities"} · Original arrival {stamp(s.previousExpectedAt)} {s.expectedAt&&" → "+stamp(s.expectedAt)}</strong>
                  {s.lines.map((x:any)=><small key={x.skuId}>{x.skuId} · {x.previousQuantity} → {x.quantity} · {x.received} received</small>)}</>:
                  s.kind==="RATE"?<strong>Previous {money(s.lines[0].previousPaise)} per copy · {s.lines[0].received} already received · Apply to the entire line</strong>:
                  s.kind==="REJECTION"?<strong>Await physical return of {s.quantity} copies. Keep the payable unchanged.</strong>:
                  s.kind==="CREDIT"?<strong>Agreed {money(s.creditPaise)} · Difference {money(s.creditPaise-s.valuePaise)}</strong>:
                  s.kind==="DISPOSAL"?<strong>Record a damage loss of {money(s.valuePaise)} for {s.quantity} copies. The payable stays unchanged. · Certificate {s.reference}</strong>:
                  <strong>{s.matched?"Reverse payable and reopen billing":"Remove unmatched bill"} · Keep goods received</strong>}
                <small>{stamp(c.created)} · {c.proposer} · {s.reason}</small>
                {c.reviewer?<p>{c.reviewer} · {c.decision}</p>:c.proposer!==user.userId&&<>
                  {action("reviewChange","Approve adjustment",c,["reason"],{approve:true})}
                  {action("reviewChange","Decline adjustment",c,["reason"],{approve:false})}
                </>}
              </article>
            })}
          </details>}
          <h3>Purchase orders</h3>
          {controls("purchase", "purchases")}
          {!desk.purchases.length && <p>No orders.</p>}
          {desk.purchases.map((p: any) => (
            <section className="box stack" key={p.id + ":" + p.version}>
              <b>
                {p.reference} · {p.lines.length===1?p.skuId:p.lines.length+" lines"} · {p.state}
              </b>
              <p>
                {p.publisher} → {p.destination} · {p.approver
                  ? p.received+" of "+p.quantity+" received · "+p.remaining+" outstanding"
                  : p.quantity+" proposed · No order placed"}
              </p>
              {admin&&p.schoolDraft&&<small>School shortage · Quantities are checked again at approval</small>}
              {admin&&p.closure&&<p>Closed by {p.closure.actor} · {stamp(p.closure.closedAt)} · {p.closure.reason}</p>}
              <small>Expected {stamp(p.expectedAt)}</small>
              <div className="actions">
                <PrintLink className="button" href={"/api/v1/procurement/"+p.id+"/document.pdf"} target="_blank" rel="noopener noreferrer">Preview PDF</PrintLink>
                <PrintLink className="button" href={"/api/v1/procurement/"+p.id+"/document.xlsx"}>Save Excel</PrintLink>
              </div>
              {p.lines.map((line:any)=>!line.quantity?<p key={line.skuId}>{line.skuId} · Cancelled before receipt</p>:<div className="line stack" key={line.skuId}>
                <b>{line.skuId} · {line.received} / {line.quantity} received</b>
                {admin&&<small>Agreed {money(line.unitCostPaise)} per unit · {money(line.unitCostPaise*line.quantity)} subtotal</small>}
                {admin&&p.state!=="CANCELLED"&&p.approver&&!p.invoice&&!p.splits.length&&<details>
                  <summary>Renegotiate {line.skuId}</summary>
                  <p>Use the supplier agreement for all {line.quantity} copies. Differences on {line.received} received copies post to purchase variance. Another administrator must approve.</p>
                  {action("changeRate","Propose new rate",p,["reference","unitPaise","reason"],{skuId:line.skuId})}
                </details>}
                {admin&&p.invoice&&<span>Invoiced {line.invoiced} × {money(line.invoiceCostPaise)}
                  {line.invoiced!==line.quantity||line.invoiceCostPaise!==line.unitCostPaise?" · Check invoice":line.remaining?" · Awaiting goods":" · Agrees"}</span>}
              </div>)}
              {admin&&p.splits?.map((s:any)=><div className="line stack" key={s.id}>
                <b>{s.reference} · {s.invoiceDate} · {money(s.amountPaise)}</b>
                <span>{s.matched?"Matched":"Waiting for goods"}</span>
                <details><summary>Reverse split bill</summary>
                  {action("reverseInvoice","Request reversal",p,["reason"],{splitId:s.id})}
                </details>
                {s.lines.map((x:any)=><small key={x.skuId}>{x.skuId} · {x.quantity} × {money(x.unitPaise)}</small>)}
              </div>)}
              {admin&&<strong>Order total {money(p.totalCostPaise)}</strong>}
              {admin && p.invoice && (
                <p>
                  Invoice {p.invoice} ·{" "}
                  {p.state === "DISPUTED"
                    ? "Payment on hold. Compare delivery, units and rate."
                    : "Matched"}
                </p>
              )}
              {admin&&p.invoice&&!p.correction&&<details><summary>Reverse {p.invoice}</summary>
                {action("reverseInvoice","Request reversal",p,["reason"],{splitId:null})}
              </details>}
              {admin&&p.invoice&&p.state==="DISPUTED"&&p.lines.some((x:any)=>x.quantity>0&&(x.invoiced!==x.quantity||x.invoiceCostPaise!==x.unitCostPaise))&&
                (p.correction?<div className="box stack">
                  <b>Correction {p.correction.document} · {p.correction.proposer}</b>
                  <p>{p.correction.reason}</p>
                  <p>Compare the supplier correction to each agreed quantity and rate above. Approval retains the original invoice number and date. Missing deliveries still block the payable.</p>
                  {p.correction.proposer!==user.userId&&<>
                    {action("reviewCorrection","Approve corrected invoice",p,["reason"],{correctionId:p.correction.id,approve:true})}
                    {action("reviewCorrection","Decline correction",p,["reason"],{correctionId:p.correction.id,approve:false})}
                  </>}
                </div>:<details>
                  <summary>Record supplier correction</summary>
                  <p>Enter the correction document reference and every corrected line. A second administrator must verify them.</p>
                  {action("proposeCorrection","Submit for verification",p,["reference","reason"])}
                </details>)}
              {admin && p.state==="DRAFT" && <>
                <small>Proposed by {p.creator}</small>
                {Date.parse(p.expectedAt)<=Date.parse(desk.asOf)
                  ? <p className="note">Arrival date passed. Close the draft and review current demand.</p>
                  : p.creator !== user.userId && action("signPurchase", "Approve purchase terms", p)}
                <details>
                  <summary>Close unapproved draft</summary>
                  <p>This releases the pending copies. The record and its reason stay in purchase history.</p>
                  {action("closePurchaseDraft",p.creator===user.userId?"Withdraw draft":"Decline draft",p,["reason"])}
                </details>
              </>}
              {admin&&p.approver&&p.remaining>0&&!p.invoice&&!p.splits.length&&<Amendment order={p} reload={load} submit={submit}/>}
              {admin&&p.state!=="CANCELLED"&&p.approver&&!p.invoice&&p.lines.some((x:any)=>x.invoiced<x.quantity)&&<>
                {!p.splits.length&&<label>Billing method
                  <select value={split[p.id]?"split":"full"} onChange={e=>{
                    const enabled=e.target.value==="split";
                    selectSplit(previous=>({...previous,[p.id]:enabled}));
                  }}>
                    <option value="full">One invoice</option><option value="split">Split invoices</option>
                  </select>
                </label>}
                {p.splits.length||split[p.id]?<div>
                  <p>Enter only the lines on this bill. Rates must agree with the order. Leave other lines blank.</p>
                  {action("splitInvoice","Record split invoice",p,["reference","invoiceDate"])}
                </div>:action("matchInvoice","Record supplier invoice",p,["reference","invoiceDate"])}
              </>}
              {wh &&
                p.approver &&
                p.remaining > 0 &&
                action("acceptGoods", "Receive against order", p, [
                  "reference",
                ])}
            </section>
          ))}
          {(wh||admin)&&<details className="box">
            <summary>Damage and publisher returns</summary>
            <p>Separate the copies physically. Each case must contain only units with the same condition and intended outcome.</p>
            {desk.intake.map((r:any)=><section key={JSON.stringify([r.request,r.sku,r.remaining])} className="box">
              <strong>{r.loc} · {r.sku} · {r.remaining} returned copies awaiting inspection</strong>
              <p>Original invoice {r.invoice} · Return {r.request}</p>
              {wh&&["GOOD","DAMAGED"].map(condition=><details key={condition}><summary>{condition==="GOOD"?"Intact copies":"Damaged copies"}</summary>
              {action("isolateStock","Record "+condition.toLowerCase()+" copies",null,["reference","quantity","reason"],{origin:"CUSTOMER_RETURN",skuId:r.sku,returnId:r.request,condition})}
              </details>)}</section>)}
            {wh&&action("isolateStock","Isolate copies",null,["reference","origin","skuId","quantity","reason"])}
            {desk.inspections.map((x:any)=><section className="box stack" key={x.id+":"+x.version}>
              <b>{x.reference} · {x.skuId} · {x.state}</b>
              <small>{x.loc} · {x.quantity} units · {x.origin} · {stamp(x.created)}</small>
              {x.returnId&&<p>Return {x.returnId} · Observed {x.returnCondition}</p>}
              <p>Reported by {x.reportedBy} · {x.reason}</p>
              {admin&&<p>Recorded cost {money(x.valuePaise)}</p>}
              {x.decision&&<p>Reviewed by {x.reviewer} · {x.decision}</p>}
              {x.purchaseReference&&<p>Publisher {x.publisher} · Order {x.purchaseReference}</p>}
              {x.dispatchReference&&<p>Dispatched under {x.dispatchReference}</p>}
              {x.history?.map((k:any)=><p key={k.reference}>{k.reference} · {k.units} units · {money(k.amountPaise)} verified by {k.verifiedBy}</p>)}
              {x.claim&&<PublisherClaim row={x} user={user} stockDesk save={(op,row,body)=>{
                submit(() => ({
                  op, id: row.id, version: row.version, body, read: load, rejected: load,
                  saved: result => notice("Publisher return · " + result.state.replaceAll("_", " ")),
                }));
              }}/>}
              {admin&&x.state==="INSPECTION"&&x.reportedBy!==user.userId&&<>
                {["DELIVERY_RETURN","RECOVERED"].includes(x.origin)?<p>Open Return inspection for the warehouse findings, stock release and damage decisions.</p>:<>
                <details><summary>Release after inspection</summary>
                  {action("decideInspection","Restore saleable copies",x,["reason"],{outcome:"RESTOCK"})}</details>
                <details><summary>Record damage loss</summary>
                  {action("decideInspection","Write off damaged copies",x,["reason"],{outcome:"WRITE_OFF"})}</details></>}
                <details><summary>Request publisher return</summary>
                  <p>Use a matched purchase at this location. Dispatch and supplier credit are separate.</p>
                  {action("decideInspection","Approve publisher return",x,["purchaseReference","reason"],{outcome:"RETURN"})}</details>
              </>}
              {wh&&x.state==="RETURN_APPROVED"&&action("dispatchReturn","Confirm physical dispatch",x,["reference"])}
              {x.rejectionReference&&<div className="line stack">
                <b>Refusal {x.rejectionReference} · {x.rejected} copies</b>
                <span>{x.returned} returned · {x.disposed} disposed · {x.outstanding} outstanding</span>
                {x.parcels?.map((p:any)=><small key={p.reference}>Parcel {p.reference} · {p.quantity} copies</small>)}
                {admin&&x.certificates?.map((d:any)=><small key={d.reference}>Certificate {d.reference} · {d.quantity} copies</small>)}
                {x.outstanding>0&&<small>Supplier payment on hold until all refused copies are accounted for.</small>}
              </div>}
              {wh&&x.state==="RETURN_DUE"&&<details><summary>Receive rejected copies</summary>
                <p>Count only this parcel, up to {x.outstanding} copies. Use a new receipt reference and separate these copies for inspection.</p>
                {action("receiveRejected","Confirm returned copies",x,["reference","quantity","reason"],{checked:true})}
              </details>}
              {admin&&x.state==="RETURN_DUE"&&<details><summary>Supplier disposal without return</summary>
                <p>Use only with a signed publisher disposal certificate for up to {x.outstanding} remaining copies. Approval records damage at inventory cost. It does not create supplier credit. A second administrator must approve.</p>
                <Disposal row={x} submit={submit} load={load}/>
              </details>}
              {admin&&x.state==="DISPATCHED"&&<details><summary>Supplier refused claim</summary>
                <p>Apply any accepted credit first. A second administrator must verify refusal of the remaining {claimOpen(x)} copies.</p>
                {action("rejectClaim","Submit supplier refusal",x,["reference","reason"])}
              </details>}
              {admin&&x.state==="DISPATCHED"&&<details><summary>Negotiated credit</summary>
                <p>Enter the total agreed note amount for these units. The difference from cost posts to return variance after independent review. The return approver cannot verify the note.</p>
                {action("negotiateCredit","Submit negotiated credit",x,["reference","quantity","creditPaise","reason"])}
              </details>}
              {admin&&x.state==="DISPATCHED"&&(x.reviewer===user.userId?
                <p>Another administrator must verify the credit.</p>:<>
                  <p>{claimOpen(x)} units awaiting credit. Enter the units on this note and their exact value.</p>
                  {action("verifyCredit","Apply verified credit",x,["reference","quantity","creditPaise","reason"])}
                </>)}
            </section>)}
          </details>}
          {admin&&<WorkOrders pack user={user.userId} reload={load} submit={submit}/>}
          <SampleOpenings items={desk.samples} user={user} submit={submit} load={load}/>
          <SealCounts items={desk.seals} user={user} post={submit} run={run} load={load}/>
          <h3>Physical counts</h3>
          {controls("count", "checks")}
          {!desk.checks.length && <p>No counts.</p>}
          {desk.checks.map((c: any) => (
            <section className="box stack" key={c.id + ":" + c.version}>
              <b>
                {c.loc} · {c.skuId} · {c.state}
              </b>
              <small>
                {stamp(c.created)} · {c.counter}
              </small>
              {c.expected != null && (
                <p>
                  At cutoff {c.expected} · Counted {c.counted} · Difference{" "}
                  {c.counted - c.expected}
                </p>
              )}
              {c.state === "OPEN" &&
                c.counter === user.userId &&
                action("countSubmit", "Submit blind count", c, ["quantity"])}
              {c.state === "REVIEW" &&
                !wh &&
                c.counter !== user.userId &&
                action("countReview", "Record independent review", c, [
                  "quantity",
                  "reason",
                ])}
              {c.state==="INVESTIGATE"&&admin&&<>
                {c.reviewer===user.userId||c.counter===user.userId?<p>Another administrator must decide this discrepancy.</p>:<>
                  {c.counted===c.recount&&c.expected!==c.recount?
                    <details><summary>Adjust stock by {c.recount-c.expected} units</summary>
                      {action("resolveCount","Post verified adjustment",c,["reason"],{action:"ADJUST"})}</details>:
                    <p>The counts disagree. Request another blind count.</p>}
                  <details><summary>Request a fresh count</summary>
                    {action("resolveCount","Assign blind recount",c,["reason"],{action:"RECOUNT"})}</details>
                </>}
              </>}
              {c.resolution&&<p>{c.resolvedBy} · {c.resolution} · {c.delta} units posted
                {c.replacement&&" · Replacement "+c.replacement}</p>}
              {c.reason && (
                <p>
                  Recount {c.recount} · {c.reason}
                </p>
              )}
            </section>
          ))}
          {admin && (
            <>
              <h3>School intake</h3>
              <p>
                Pausing blocks new requests and approvals. Existing approved and
                paid orders remain accessible. For newly registered schools, check
                the booklist and staff assignments in School setup before opening.
              </p>
              {desk.events.map((event: any) => (
                <details className="box" key={event.id + ":" + event.version}>
                  <summary>
                    {event.name} · {event.active ? "Open" : "Paused"}
                  </summary>
                  {action(
                    "eventSwitch",
                    event.active ? "Pause intake" : "Resume intake",
                    event,
                    ["reason"],
                    { active: !event.active },
                  )}
                </details>
              ))}
            </>
          )}
        </fieldset>
      )}
    </fieldset>
  );
}
