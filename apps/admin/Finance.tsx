import { requireExplicitAction, resetVerification } from "./explicitAction";
import { useFinanceCommand } from "./useFinanceCommand";
import { useBankDesk } from "./useBankDesk";
import { BankRequest, BankChanges } from "./BankChanges";
import { BankMapping, Costing } from "./Costing";
import {PartyStatements} from "./PartyStatement";
import { Books } from "./Books";
import { Accounting, Settlement } from "./Accounting";
import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { money, useTask } from "../../packages/ui/shared";

import {ColumnMap} from "./ColumnMap";
import {decode} from "../../packages/intake";
import {statementHeader as header,standardStatement} from "../../packages/statement-import";

export function Finance({ user }: { user: string }) {
  return (
    <>
      <Policies user={user} />
      <Bank user={user} />
      <Accounting user={user} />
      <Books />
      <PartyStatements />
      <Costing user={user} />
    </>
  );
}
function Policies({ user }: { user: string }) {
  const send = useFinanceCommand();
  const { busy, run, alert } = useTask();
  const [items, set] = useState<any[]>([]);
  const load = async () => set((await call("returnPolicies")).items);
  return (
    <details
      className="box"
      onToggle={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.open) run(load);
      }}
    >
      <summary data-guide="returnPolicies">Return windows</summary>
      <fieldset className="stack" disabled={busy}>
        <button className="light" onClick={() => run(load)}>
          Refresh policies
        </button>
        {alert}
        <small>
          The latest approved effective date on or before the invoice date
          applies. Zero days permits same-day returns only. The deadline
          includes the entire final day in India.
        </small>
        <form onKeyDown={requireExplicitAction}
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const f = Object.fromEntries(new FormData(form));
            run(async () => {
              await send("proposeReturnPolicy", {
                body: {
                  ...f,
                  days: Number(f.days),
                  allowException: f.allowException === "on",
                },
              });
              form.reset();
              await load();
            });
          }}
        >
          <label>
            Policy customer ID
            <input name="debtor" required />
          </label>
          <label>
            Agreement reference
            <input name="reference" required />
          </label>
          <label>
            Applies to invoices from
            <input name="effective" type="date" required />
          </label>
          <label>
            Return days
            <input name="days" type="number" required min={0} max={3650} />
          </label>
          <label>
            <input type="checkbox" name="allowException" /> Allow independently
            reviewed late returns
          </label>
          <label>
            Agreement terms
            <input name="reason" required minLength={3} />
          </label>
          <button>Submit return policy</button>
        </form>
        {items.map((x) => (
          <article className="box stack" key={x.id}>
            <strong>
              {x.reference} · {x.state}
            </strong>
            <span>
              {x.debtor} · From {x.effective} · {x.days} days ·{" "}
              {x.allowException ? "Late requests allowed" : "No late returns"}
            </span>
            <small>
              {x.maker} · {x.reason}{" "}
              {x.reviewer && " · " + x.reviewer + " · " + x.decision}
            </small>
            {x.maker !== user && x.state === "PENDING" && (
              <form
                className="stack"
                onKeyDown={requireExplicitAction}
                onSubmit={(e) => {
                  e.preventDefault();
                  const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                  if (decision !== "yes" && decision !== "no") return;
                  const approve = decision === "yes";
                  const reason = new FormData(e.currentTarget).get("reason");
                  run(async () => {
                    await send("reviewReturnPolicy", {
                      id: x.id,
                      version: x.version,
                      body: { approve, reason },
                    });
                    await load();
                  });
                }}
              >
                <label>
                  Policy decision evidence
                  <input name="reason" required minLength={3} />
                </label>
                <button value="yes">Approve return policy</button>
                <button value="no" className="light">
                  Decline policy
                </button>
              </form>
            )}
          </article>
        ))}
      </fieldset>
    </details>
  );
}
function Bank({ user }: { user: string }) {
  const send = useFinanceCommand();
  const [draft,writeDraft]=useState("");
  const [reading,setReading]=useState(false);
  const [fileError,setFileError]=useState("");
  const change=React.useRef(0);
  const update=(text:string)=>{
    change.current++;
    setReading(false);
    setFileError("");
    writeDraft(text);
  };
  const preview=React.useMemo(()=>{
   if(!draft)return {error:"",rows:[]};
   try{return {error:"",rows:standardStatement(draft)}}catch(e:any){return {error:e.message,rows:[]}}
  },[draft]);
  const [filter, setFilter] = useState("ALL");
  const importForm = React.useRef<HTMLFormElement>(null);
  const { desk, journals, busy, alert, act, load, retry, refresh, saved, needsRefresh } =
    useBankDesk(() => {
      importForm.current?.reset();
      update("");
      setFilter("ALL");
    });
  const open = desk.items.filter((r: any) => r.version === 1);
  return (
    <details
      className="box"
      onToggle={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.open) refresh();
      }}
    >
      <summary data-guide="bankDesk">Bank and UPI reconciliation</summary>
      <div className="stack">
        <button className="light" disabled={busy || !!retry} onClick={refresh}>
          Refresh statement matches
        </button>
        {alert}
        {retry && <>
          <p role="alert" className="error">
            Confirmation unavailable. Retry the same bank action to check the original request.
            If you leave this screen, verify the register before submitting again.
          </p>
          <button disabled={busy} onClick={retry}>Retry bank action</button>
        </>}
        {saved && <p role="status">{saved}</p>}
        {needsRefresh && !busy && (
          <p role="alert" className="error">
            Bank action saved. Refresh statement matches before continuing.
          </p>
        )}
      </div>
      <fieldset className="stack" disabled={busy || !!retry || needsRefresh}>
        <BankMapping user={user} desk={desk} reload={load} />
        <BankChanges user={user} desk={desk} reload={load} />
        <small>
          Use a bank account alias. Omit account numbers, credentials and
          customer details. Import a CSV with this exact header. Use dates in
          YYYY-MM-DD format through today (IST), BANK or UPI, IN or OUT, and positive INR amounts.
          Leave the last field blank unless reversing a prior receipt.
        </small>
        <code>{header}</code>
        <ColumnMap bank apply={update}/>
        <form onKeyDown={requireExplicitAction}
          ref={importForm}
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (reading || !preview.rows.length) return;
            const f = new FormData(e.currentTarget);
            act({
              op: "importBankStatement",
              body: {
                account: f.get("account"),
                reference: f.get("reference"),
                rows: preview.rows,
              },
            });
          }}
        >
          <label>
            Account alias
            <input name="account" required maxLength={32} />
          </label>
          <label>
            Statement reference
            <input name="reference" required />
          </label>
          <label>
            Statement CSV
            <input type="file" accept=".csv,text/csv" name="file" onChange={async e=>{
              const file=e.currentTarget.files?.[0];e.currentTarget.value="";update("");
              if(!file)return;
              const revision=change.current;
              // A background bank refresh must never discard a selected local file.
              setReading(true);
              try {
                if(file.size>512000)throw Error("Split the statement into files of up to 500 KB.");
                const text=decode(new Uint8Array(await file.arrayBuffer()));
                if(revision===change.current)update(text);
              } catch(error) {
                if(revision===change.current){
                  setReading(false);
                  setFileError(error instanceof Error ? error.message : "Unable to read the statement.");
                }
              }
            }} />
          </label>
          {reading&&<p role="status">Reading statement…</p>}
          {fileError&&<p role="alert">{fileError}</p>}
          <label>Review statement draft
          <textarea rows={5} value={draft} maxLength={512000} onChange={e=>update(e.target.value)}/></label>
          {preview.error&&<p role="alert">{preview.error}</p>}
          {preview.rows.length>0&&<p>{preview.rows.length} ready for independent review · Credits {money(preview.rows.reduce((n,x)=>n+(x.direction==="IN"?x.amountPaise:0),0))} · Debits {money(preview.rows.reduce((n,x)=>n+(x.direction==="OUT"?x.amountPaise:0),0))}</p>}
          <button disabled={reading||!preview.rows.length}>Import for independent review</button>
        </form>
        <strong>
          {open.length} open statement rows · {desk.unmatched.length} unmatched
          bank entries
        </strong>
        <label>
          Statement status
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            {[
              "ALL",
              "SUGGESTED",
              "UNMATCHED",
              "AMBIGUOUS",
              "MATCHED",
              "REVERSED",
              "DECLINED",
            ].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        {desk.items
          .filter((r: any) => filter === "ALL" || r.state === filter)
          .map((x: any) => (
            <article key={x.id} className="box stack">
              <strong>
                {x.reference} · {x.state}
              </strong>
              <span>
                {x.account} · {x.batch} · {x.date} · {x.rail} · {x.direction}{" "}
                {money(x.amountPaise)}
              </span>
              <small>
                Imported by {x.maker}{" "}
                {x.reversalOf && " · Reverses " + x.reversalOf}
              </small>
              {x.allocations.map((p: any) => (
                <small key={p.journalId}>
                  Allocated to journal {p.journalId} · {money(p.amountPaise)}
                </small>
              ))}
              {x.state === "MATCHED" && <BankRequest item={x} reload={load} />}
              {x.feeRefundPaise > 0 && (
                <small>Bank fee refunded · {money(x.feeRefundPaise)}</small>
              )}
              {x.reviewer && (
                <small>
                  {x.reviewer} · {x.decision}{" "}
                  {x.feePaise > 0 && " · Fee " + money(x.feePaise)}
                  {x.members.length > 0 &&
                    " · Journals " + x.members.join(", ")}
                  {x.journalId && " · Journal " + x.journalId}
                </small>
              )}
              {x.state === "UNMATCHED" && !x.reversalOf && x.maker !== user && (
                <Settlement
                  row={x}
                  entries={journals(x)}
                  submit={act}
                />
              )}
              {x.candidates.map((id: string) => {
                const j = desk.unmatched.find((r: any) => r.journalId === id);
                return (
                  j && (
                    <span key={id}>
                      Journal {id} · {j.date} · {j.reference} · {j.direction}{" "}
                      {money(j.amountPaise)} · {j.source}
                    </span>
                  )
                );
              })}
              {x.version === 1 && x.maker !== user && (
                <form
                  key={JSON.stringify([x.state, x.candidates, x.feeRefundPaise])}
                  className="stack"
                  onKeyDown={requireExplicitAction}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const reason = new FormData(e.currentTarget).get("reason"),
                      approve =
                        (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
                          "value",
                        ) === "yes";
                    act({
                      op: "reviewBankRow",
                      id: x.id,
                      version: x.version,
                      body: {
                        approve,
                        reason,
                        ...(approve && {
                          journalId: x.candidates[0],
                          feeRefundPaise: x.feeRefundPaise,
                        }),
                      },
                    });
                  }}
                >
                  <label>
                    Statement review evidence
                    <input name="reason" required minLength={3} />
                  </label>
                  {x.state === "SUGGESTED" && (
                    <button value="yes">
                      {x.feeRefundPaise
                        ? "Verify reversal and fee refund"
                        : "Verify journal match"}
                    </button>
                  )}
                  <button value="no" className="light">
                    Decline statement row
                  </button>
                </form>
              )}
            </article>
          ))}
        <details>
          <summary>Unmatched bank book</summary>
          {desk.unmatched.map((r: any) => (
            <article
                className="box stack"
                key={r.journalId}
                aria-label={`Unmatched journal ${r.reference} · ${r.journalId}`}
              >
              {r.account ? r.account + " · " + r.rail : "Unmapped"} · Journal{" "}
              {r.journalId} · {r.date} · {r.reference} · {r.direction} Remaining{" "}
              {money(r.amountPaise)} of {money(r.grossPaise)}
              {r.account && r.amountPaise === r.grossPaise && (
                <BankRequest route item={r} reload={load} />
              )}
            </article>
          ))}
        </details>
      </fieldset>
    </details>
  );
}
