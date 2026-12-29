import { requireExplicitAction } from "./explicitAction";
import React, { useEffect, useMemo, useState } from "react";
import { useFinanceCommand } from "./useFinanceCommand";
import {IncidentGate} from "./IncidentGate";
import {ServiceBacklog} from "./ServiceBacklog";
import {Seasonal} from "./Seasonal";
import {Payees} from "./Payee";
import {GuestAccess} from "./GuestAccess";
import {ColumnMap} from "./ColumnMap";
import {ClaimDesk} from "./ClaimDesk";
import {PaymentCases} from "./PaymentCases";
import {InvoiceReview} from "./InvoiceReview";
import { parse } from "csv-parse/browser/esm/sync";
import { batchValidator, controlRow } from "../../packages/contracts/control";
import { call } from "../../packages/api-client";
import { useTask, money, stamp } from "../../packages/ui/shared";

const columns = {
  PLAN:"kind,code,location,reference,starts,ends,neededBy,threshold,target,pack,minimum,protected,source,leadDays,ceilingPaise,preferred",
  CATEGORY:"kind,code,location,reference,starts,ends,neededBy,threshold,target,pack,minimum,protected,source,leadDays,ceilingPaise,preferred",
  END_PLAN:"kind,reference,item",
  WINDOW:"kind,reference,location,starts,days,late",
  CUSTOMER: "kind,code,label,contact,segment,limitPaise,revision",
  SUPPLIER: "kind,code,label,contact,revision",
  STOCK: "kind,code,location,reference,quantity,amountPaise",
  CASH:"kind,code,location,reference,amountPaise,revision",
  BANK:"kind,code,location,reference,amountPaise,revision",
  CUSTOMER_ADVANCE:"kind,code,location,reference,amountPaise",
  SUPPLIER_ADVANCE:"kind,code,location,reference,amountPaise",
  APPLY_INVOICE:"kind,reference,advance,item,amountPaise",
  APPLY_ADVANCE:"kind,reference,advance,item,amountPaise",
  VOID_ADVANCE:"kind,reference,item,amountPaise",
  AR: "kind,code,location,reference,amountPaise",
  AP: "kind,code,location,reference,amountPaise",
  REVISE_DUE:"kind,reference,item,revision,amountPaise",
  VOID_PAYMENT:"kind,reference,item,amountPaise",
  PAYMENT: "kind,reference,item,amountPaise",
};
const titles = {
  WINDOW:"Counter return window",PLAN:"Seasonal SKU rules",CATEGORY:"Category defaults",END_PLAN:"Retire a planning rule",
  CUSTOMER: "Customers",
  SUPPLIER: "Suppliers",
  STOCK: "Opening stock",
  CASH:"Opening cash reserve",
  BANK:"Opening bank balance",
  CUSTOMER_ADVANCE:"Opening customer deposits",
  SUPPLIER_ADVANCE:"Opening supplier prepayments",
  APPLY_INVOICE:"Apply an advance to a current invoice or purchase",
  APPLY_ADVANCE:"Apply an advance to an opening balance",
  VOID_ADVANCE:"Reverse an application or unused advance",
  AR: "Opening receivables",
  AP: "Opening payables",
  REVISE_DUE:"Correct opening receivable or payable",
  VOID_PAYMENT:"Void a mistaken opening payment",
  PAYMENT: "Bank settlement of an opening balance",
};
function preview(text: string) {
  const rows: any[] = [],
    errors: string[] = [];
  try {
    if (new TextEncoder().encode(text).length > 900000) throw Error("Use a smaller file");
    const data: string[][] = parse(text, {
      skip_empty_lines: true,
      trim: true,
      bom: true,
      max_record_size: 2500,
    });
    const headers = data.shift() ?? [];
    if (new Set(headers).size !== headers.length || !headers.includes("kind"))
      throw Error("Use unique headers including kind");
    if (data.length > 500)
      throw Error("Split the file into batches of 500 rows");
    const validate = batchValidator();
    data.forEach((values, i) => {
      const row = Object.fromEntries(
        headers.map((key, j) => [
          key,
          ["days","revision", "quantity", "amountPaise", "limitPaise","threshold","target","pack","minimum","protected","leadDays","ceilingPaise"].includes(key) &&
          /^\d+$/.test(values[j])
            ? Number(values[j])
            : values[j],
        ]),
      );
      const parsed = controlRow.safeParse(row);
      if (parsed.success) {
        const error = validate(parsed.data);
        if (error) {
          const message = {
            INVALID_DATE: "Use a calendar year from 0001 to 9999",
            DUPLICATE_ROWS: "Duplicate batch reference or account",
            DUPLICATE_ACCOUNT: "Duplicate treasury account",
            DUPLICATE_STOCK: "Duplicate stock opening",
            OPENING_COST_MISMATCH: "Fractional unit cost in paise",
          };
          errors.push("Row " + (i + 2) + " · " + message[error]);
        } else rows.push(parsed.data);
      } else
        errors.push(
          "Row " +
            (i + 2) +
            " · Check " +
            parsed.error.issues
              .map((x) => x.path.join(".") || "headers")
              .join(", "),
        );
    });
  } catch (e: any) {
    errors.push(e.message);
  }
  return { rows, errors };
}
export function Controls({user}:{user:string}) {
  const send = useFinanceCommand();
  const [desk, set] = useState<any>(),
    [text, put] = useState<string>(columns.CUSTOMER + "\n"),
    [search, find] = useState("");
  const { run, alert, busy } = useTask();
  async function refresh() {
    set(await call("controlDesk"));
  }
  useEffect(() => {
    run(refresh);
  }, []);
  const { rows, errors } = useMemo(() => preview(text), [text]);
  const csv = (values: any[]) =>
    values.map((x) => '"' + String(x).replaceAll('"', '""') + '"').join(",");
  return (
    <fieldset disabled={busy} className="stack">
      <h2>Administration controls</h2>
      <button onClick={() => run(refresh)}>Refresh controls</button>
      {alert}
      {desk?.guide&&<details className="box"><summary>Local task guide · {desk.guide.state}</summary>
        <p>Form navigation remains available through built-in rules. This API process uses {desk.guide.transport}. Counts reset at restart.</p>
        <p>{desk.guide.attempts} requests · {desk.guide.accepted} confirmed suggestions · {desk.guide.failures} consecutive failures</p>
        <p>Last request {desk.guide.attempted??"none"} · Last valid reply {desk.guide.success??"none"}</p>
        {desk.guide.retry&&<p>Retry on the next recognized request after {desk.guide.retry}.</p>}
      </details>}
      <details className="box"><summary>Seasonal replenishment rules</summary>
      <h3>Counter return windows</h3>
      <p>Use WINDOW for future retail sales. Enter the start date in YYYY-MM-DD, days from the sale (0 means same day), and BLOCK or REVIEW for late requests. Each new policy replaces the previous one for future sales only.</p>
      {desk?.windows.map((x:any)=><p key={x.reference}>{x.loc} · {x.reference} · From {x.starts} after approval · {x.days} days · Late {x.late}</p>)}
      <p>Use the batch templates below. PLAN names a SKU. CATEGORY covers listed titles in a category. Enter dates as YYYY-MM-DD, a source of WAREHOUSE or PURCHASE, the order ceiling in paise and an optional publisher code. END_PLAN uses the existing rule reference in item.</p>
      {desk?.rules.map((r:any)=><section className="box" key={r.reference}><strong>{r.reference} · {r.state} · {r.loc} · {r.kind} {r.code}</strong>
      <p>{r.starts} to {r.ends} · Trigger {r.threshold} · Target {r.target} · Pack {r.pack} · Minimum {r.minimum_order} · Protected {r.protected}</p>
      <p>{r.source} · {r.preferred??"Catalogue publisher"} · Limit {money(Number(r.ceiling))} · Lead {r.lead_days} days · Needed {stamp(r.needed_by)}</p></section>)}</details>
      {desk?.worker&&<details className="box">
        <summary data-guide="requestSweep">Replenishment worker · {desk.worker.stale?"Signal missing":desk.worker.failures?"Retry required":desk.worker.lag>=10?"Delayed":"Active"}</summary>
        <p>Last signal {desk.worker.heartbeat?stamp(desk.worker.heartbeat):"Unavailable"} · Last successful sweep {desk.worker.completed?stamp(desk.worker.completed):"Waiting"}</p>
        <p>Pending events {desk.worker.pending} · Oldest wait {desk.worker.lag} seconds · Failures since success {desk.worker.failures}</p>
        {desk.worker.interval_seconds&&<p>Scheduled every {desk.worker.interval_seconds} seconds · Last sweep processed {desk.worker.processed} events and checked {desk.worker.proposals} proposals.</p>}
        <p>Refresh controls to check progress. Automatic retries keep the original jobs. A recheck creates no purchase.</p>
        <button onClick={()=>{const reason=prompt("Reason for a fresh replenishment check");if(reason)run(async()=>{await call("requestSweep",{body:{reason}});await refresh()})}}>Queue planning recheck</button>
        {desk.worker.history.map((x:any,i:number)=><p key={i}>{stamp(x.failed)} · {x.code} · {x.backlog} waiting · Oldest event {x.oldest??"None"}</p>)}
      </details>}
      <IncidentGate/>
      <ServiceBacklog/>
      <PaymentCases/>
      <ClaimDesk user={user}/>
      <GuestAccess user={user}/>
      <Payees user={user}/>
      <Seasonal/>
      <InvoiceReview/>
      <details className="box">
        <summary data-guide="controlDesk">Supplier and customer directory</summary>
        <label>
          Find account
          <input value={search} onChange={(e) => find(e.target.value)} />
        </label>
        {desk?.parties
          .filter((x: any) =>
            (x.code + " " + x.label)
              .toLowerCase()
              .includes(search.toLowerCase()),
          )
          .slice(0, 100)
          .map((x: any) => (
            <div key={x.kind + x.code} className="row">
              <span>
                {x.kind} · {x.code} · {x.label} · {x.contact}{" "}
                {x.segment && money(Number(x.credit_limit))}
              </span>
              <button
                onClick={() =>
                  put(
                    (x.segment ? columns.CUSTOMER : columns.SUPPLIER) +
                      "\n" +
                      csv([
                        x.kind,
                        x.code,
                        x.label,
                        x.contact,
                        ...(x.segment ? [x.segment, x.credit_limit] : []),
                        x.revision,
                      ]),
                  )
                }
              >
                Edit {x.code}
              </button>
            </div>
          ))}
      </details>
      <ColumnMap controls apply={put}/>
      <form
        onKeyDown={requireExplicitAction}
        className="box stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (errors.length || !rows.length) return;
          const form = e.currentTarget;
          const body = { ...Object.fromEntries(new FormData(form)), rows };
          run(async () => {
            await send("proposeBatch", { body });
            form.reset();
            put(columns.CUSTOMER + "\n");
            await refresh();
          });
        }}
      >
        <h3>Prepare changes for another administrator</h3>
        <p>
          Choose a template or edit a directory entry. Each template replaces
          the draft. Enter amounts in paise and use revision 0 for new accounts.
          Enter SCHOOL or WHOLESALE for customer segment.
        </p>
        <div className="actions">
          {(Object.keys(columns) as (keyof typeof columns)[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => put(columns[k] + "\n")}
            >
              {titles[k]}
            </button>
          ))}
        </div>
        <p>For CASH and BANK use a unique account alias, never an account number. Enter the full balance in paise and revision 0. Corrections require the current revision and a fresh reference. Shift floats are separate.</p>
        <label>
          Load CSV
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file)
                run(async () => {
                  put("");
                  if (file.size > 900000) throw Error("File too large");
                  put(await file.text());
                });
            }}
          />
        </label>
        <label>
          Review and correct CSV
          <textarea
            rows={7}
            value={text}
            onChange={(e) => put(e.target.value)}
          />
        </label>
        <p>
          {rows.length} valid rows · {errors.length} issues
        </p>
        {errors.slice(0, 20).map((x, i) => (
          <p role="alert" key={i}>
            {x}
          </p>
        ))}
        <label>
          Batch reference
          <input name="reference" required />
        </label>
        <label>
          Evidence and reason
          <input required minLength={3} name="reason" />
        </label>
        <button disabled={!!errors.length || !rows.length}>
          Submit batch for review
        </button>
      </form>
      <h3>Changes and decisions</h3>
      {desk?.batches.map((x: any) => (
        <details className="box" key={x.id}>
          <summary>
            {x.reference} · {x.maker} ·{" "}
            {x.approved == null
              ? "Awaiting review"
              : x.approved
                ? "Posted"
                : "Declined"}
          </summary>
          <p>
            {x.reason} · {stamp(x.created)}
          </p>
          <pre style={{ whiteSpace: "pre-wrap" }}>
            {JSON.stringify(x.payload, null, 2)}
          </pre>
          {x.approved == null && x.maker === user ? (
            <p>Another administrator must review your batch.</p>
          ) : x.approved == null ? (
            [true, false].map((approve) => (
              <button
                key={String(approve)}
                onClick={() => {
                  const reason = prompt(
                    "Enter evidence checked and reason for decision",
                  );
                  if (reason)
                    run(async () => {
                      const body = { approve, reason, fingerprint: x.fingerprint };
                      await send("reviewBatch", { id: x.id, body });
                      await refresh();
                    });
                }}
              >
                {approve ? "Approve and post" : "Decline batch"}
              </button>
            ))
          ) : (
            <p>
              {x.reviewer} · {x.decision}
            </p>
          )}
        </details>
      ))}
      <details className="box">
        <summary data-guide="proposeBatch">Historical balances</summary>
        <p>Use REVISE_DUE with the opening item reference, current revision and new total in paise. Use VOID_PAYMENT only for a data-entry error with no real bank movement. Supply the payment reference and full original payment amount. Resolve any statement match first. Give each correction a fresh reference and submit for independent review.</p>
        <p>Use APPLY_INVOICE to apply an opening deposit to a confirmed trade invoice or a matched supplier purchase. Enter the exact trade reference or purchase order reference as the item, the original advance reference, a new application reference and the amount in paise. Check the same party and source location on both sides.</p>
        <p>Use APPLY_ADVANCE with the original advance and opening item references for the same party and location. To reverse an application or unused advance, use VOID_ADVANCE with its reference in item and the full original amount. No cash moves.</p>
        {desk?.advances.map((x:any)=><p key={x.reference}>{x.kind} · {x.code} · {x.loc} · {x.reference} · {money(Number(x.amount))} · {x.cancellation?"Voided by "+x.cancellation:x.item?x.advance+" applied to "+x.item:"Available "+money(Number(x.balance))}</p>)}
        {desk?.funds.map((x:any)=><p key={x.reference}>{x.kind} · {x.code} · {x.loc} · Revision {x.revision} · {x.reference} · Opening {money(Number(x.amount))} · Last change {money(Number(x.delta))}</p>)}
        {desk?.settlements.map((x:any)=><p key={x.reference}>Payment {x.reference} · Item {x.item} · {money(Number(x.amount))} · {x.cancellation?"Voided by "+x.cancellation:x.matched?"Bank matched":"Unmatched"}</p>)}
        {desk?.corrections.map((x:any)=><p key={x.reference}>Correction {x.reference} · Item {x.item} · Revision {x.revision} · {money(Number(x.delta))} · {stamp(x.recorded)}</p>)}
        {desk?.balances.map((x: any) => (
          <p key={x.reference}>
            {x.kind} · {x.code} · {x.reference} · {x.loc} ·{" "}
            {money(Number(x.balance))} outstanding of {money(Number(x.amount))} · Initial {money(Number(x.initial))} · Revision {x.revision}
          </p>
        ))}
      </details>
      <details className="box">
        <summary data-guide="reviewAlert">Access alerts · {desk?.alerts.length ?? 0} shown</summary>
        <p>
          Payment conflicts, physical QR mismatches and five or more denied attempts for an actor and operation in ten minutes
          are high priority. Anonymous attempts are grouped together. Up to 200
          unresolved events appear here.
        </p>
        {desk?.alerts.map((x: any) => (
          <p key={x.id}>
            {stamp(x.at)} · {x.priority} · {x.actor ?? "Anonymous"} · {x.op} ·{" "}
            {x.attempts} attempts
            <button
              onClick={() => {
                const reason = prompt("Record findings and action taken");
                if (reason)
                  run(async () => {
                    await call("reviewAlert", { id: x.id, body: { reason } });
                    await refresh();
                  });
              }}
            >
              Record findings
            </button>
          </p>
        ))}
      </details>
      <details className="box">
        <summary>28-day demand estimate</summary>
        <p>
          Gross issues over three 28-day windows, weighted 3, 2 and 1. Today is
          excluded. Missing activity appears as zero. Verify all 24 weeks of
          history before modelling.
        </p>
        <button
          disabled={!desk?.forecast.length}
          onClick={() => {
            const records = desk.forecast.map((x: any) => {
              if (
                !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(x.loc) ||
                !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(x.sku)
              )
                return null;
              return csv([x.loc, x.sku, ...x.weeks]);
            });
            if (records.includes(null)) {
              window.alert("Review non-standard identifiers before exporting.");
              return;
            }
            const value = [
              csv([
                "location",
                "sku",
                ...Array.from({ length: 24 }, (_, i) => "w" + (i + 1)),
              ]),
              ...records,
            ].join("\n");
            const link = document.createElement("a");
            link.href = URL.createObjectURL(
              new Blob([value], { type: "text/csv" }),
            );
            link.download = "weekly-demand.csv";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
          }}
        >
          Download weekly demand CSV
        </button>
        {desk?.forecast.map((x: any) => (
          <p key={x.loc + ":" + x.sku}>
            {x.loc} · {x.sku} · {x.recent} recent sales · {x.forecast} estimated
            · {x.free} free
          </p>
        ))}
      </details>
    </fieldset>
  );
}
