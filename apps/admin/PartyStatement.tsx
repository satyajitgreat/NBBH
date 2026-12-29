import { requireExplicitAction } from "./explicitAction";
import { useFinanceCommand } from "./useFinanceCommand";
import {PrintLanguage} from "./PrintLanguage";
import {statementText} from "./statementLabels";
import React,{useState} from "react";
import {call} from "../../packages/api-client/browser";
import type {PartyStatement,StatementArchive} from "../../packages/contracts/partyStatement";
import {money,useTask} from "../../packages/ui/shared";

const title=(s:PartyStatement)=>s.kind==="CUSTOMER"?"Customer statement":"Supplier history";
const period=(s:PartyStatement)=>(s.start??"Beginning")+" to "+(s.end??"latest posting")+" · IST";
const direction=(s:PartyStatement)=>s.kind==="CUSTOMER"
  ?"Positive balances are due from the customer. Negative balances are customer credit."
  :"Positive balances are due to the supplier. Negative balances are advances or credit.";
const columns=["Date","Activity","Reference","Amount","Net change","Balance"];
type Line=PartyStatement["entries"][number];
const cells=(r:Line)=>[r.day,r.activity,r.reference,money(r.amount),money(r.change),money(r.balance)];

// Export exactly the loaded statement, with no internal directory changes,
// contact information, private notes or executable content.
type Snapshot=StatementArchive["records"][number];
function save(s:PartyStatement,lang:string,record?:Snapshot){
  const t=statementText(lang);
  if(s.expected===null?!record?.approved:s.expected!==s.closing)return;
  const doc=document.implementation.createHTMLDocument(t(title(s)));
  doc.documentElement.lang=lang;
  const add=(parent:HTMLElement,tag:string,text:string)=>{
    const el=doc.createElement(tag);
    el.textContent=text;
    parent.appendChild(el);
    return el;
  };
  const meta=doc.createElement("meta");
  meta.setAttribute("charset","utf-8");
  doc.head.prepend(meta);
  add(doc.head,"style","body{font:15px system-ui;color:#142d39;margin:4%}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{text-align:left;vertical-align:top;padding:.5em;border-bottom:1px solid #ccd6d9;overflow-wrap:anywhere}td:nth-child(n+4),th:nth-child(n+4){text-align:right}tr{break-inside:avoid}@media print{body{font-size:10pt;margin:0}}");
  add(doc.body,"h1","Navin Bharati Book House · "+t(title(s)));
  add(doc.body,"h2",s.label+" ("+s.code+")");
  add(doc.body,"p",[s.start??t("Beginning"),t("to"),s.end??t("latest posting"),"· IST · INR"].join(" "));
  add(doc.body,"p",t(direction(s)));
  if(s.kind==="SUPPLIER")add(doc.body,"p",t("Routed supplies include publisher corrections approved by the statement cutoff, even for earlier invoices."));
  if(record)add(doc.body,"p",[t("Verified snapshot"),record.id,"·",t("Captured"),record.captured,"·",t("Reviewed"),record.decided].join(" "));
  add(doc.body,"p",[t("Opening"),money(s.opening),"·",t("Increases"),money(s.increases),"·",t("Decreases"),money(s.decreases)].join(" "));
  const table=doc.createElement("table");
  doc.body.appendChild(table);
  const head=table.createTHead().insertRow();
  for(const text of columns)add(head,"th",t(text));
  const body=table.createTBody();
  for(const line of s.entries){
    const row=body.insertRow();
    for(const [i,text] of cells(line).entries())add(row,"td",i===1?t(text):text);
  }
  add(doc.body,"h2",t("Closing balance")+" "+money(s.closing));
  const url=URL.createObjectURL(new Blob(["<!doctype html>",doc.documentElement.outerHTML],{type:"text/html;charset=utf-8"}));
  const a=document.createElement("a");
  a.href=url;
  a.download=s.kind.toLowerCase()+"-"+s.code.replace(/[^a-z0-9_-]/gi,"_")+"-statement.html";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
type StatementAction = {
  op: "freezeStatement" | "verifyStatement";
  key: string;
  account: { kind: string; code: string };
  body: Record<string, unknown>;
  savedId?: string;
};
export function PartyStatements(){
  const send=useFinanceCommand();
  const {busy,run,alert}=useTask();
  const [data,set]=useState<PartyStatement>();
  const [limit,show]=useState(50);
  const [lang,setLang]=useState("en");
  const [records,list]=useState<Snapshot[]>([]);
  const [selected,select]=useState<string>();
  const record=records.find(x=>x.id===selected);
  const [account,scope]=useState<{kind:string,code:string}>();
  const [pending, remember] = useState<StatementAction>();
  async function complete(action: StatementAction) {
    let id = action.savedId;
    if (!id) {
      try {
        const saved = await call(action.op, { body: action.body, key: action.key });
        id = saved.id;
      } catch (error: any) {
        // An interrupted write may already have committed. Keep the exact
        // body with its key in memory until staff decide how to proceed.
        if (!error.status || error.status === 408 || error.status >= 500) {
          remember(action);
          throw Error("The response was interrupted. Retry the same request or check the statement archive.");
        }
        throw error;
      }
    }
    try {
      await loadArchive(action.account, id);
      remember(undefined);
    } catch {
      // The decision is known. Retry only the read, even if the user clicks twice.
      remember({ ...action, savedId: id });
      throw Error("The change was saved. Reopen the saved statement to see its status.");
    }
  }
  function clear(){set(undefined);select(undefined);list([]);scope(undefined)}
  async function loadArchive(p:{kind:string,code:string},snapshot?:string){
    const result:StatementArchive=await call("statementArchive",{query:{...p,...(snapshot?{snapshot}:{})}});
    scope(p);list(result.records);select(snapshot);set(result.report??undefined);show(50);
  }
  return <details className="box">
    <summary>Customer statements and supplier history</summary>
    {alert}
    {pending && <div className="box stack">
      <strong>{pending.savedId ? "Saved" : "Confirmation needed"} · {pending.account.code}</strong>
      {pending.savedId && <span>Snapshot {pending.savedId}</span>}
      <div className="actions">
        <button type="button" disabled={busy} onClick={() => run(() => complete(pending))}>
          {pending.savedId ? "Reopen saved statement" : "Retry same request"}
        </button>
        <button type="button" className="light" disabled={busy} onClick={() => run(async () => {
          await loadArchive(pending.account);
          remember(undefined);
        })}>Check statement archive</button>
      </div>
    </div>}
    <fieldset className="stack" disabled={busy || !!pending}>
      <form className="stack" onChange={clear} onSubmit={e=>{
        e.preventDefault();
        const f=new FormData(e.currentTarget);
        const query:Record<string,string>={};
        for(const k of ["kind","code","start","end"]){
          const value=String(f.get(k)??"").trim();
          if(value)query[k]=value;
        }
        clear();
        if((e.nativeEvent as SubmitEvent).submitter?.getAttribute("value")==="archive"){
          run(()=>loadArchive({kind:query.kind,code:query.code}));return;
        }
        run(async()=>{set(await call("partyStatement",{query}));show(50)});
      }}>
        <label>Account type<select name="kind"><option value="CUSTOMER">Customer</option><option value="SUPPLIER">Supplier</option></select></label>
        <label>Customer or supplier code<input name="code" required maxLength={200}/></label>
        <div className="actions">
          <label>Statement from<input type="date" name="start"/></label>
          <label>Statement through<input type="date" name="end"/></label>
        </div>
        <small>Use the exact directory code. Dates include both days in India. Leave dates blank for all postings.</small>
        <button>Load party statement</button>
        <button value="archive">View saved statements for all dates</button>
      </form>
      {account && <div className="stack">
        <strong>{records.length} saved statements for {account.code}</strong>
        {records.map(r=><button key={r.id} disabled={selected===r.id} onClick={()=>run(()=>loadArchive(account,r.id))}>
          {r.start??"Beginning"} to {r.end} · {r.approved===null?"Pending":r.approved?"Verified":"Rejected"} · {r.captured}
        </button>)}
      </div>}
      {data && <section className="stack" aria-label="Loaded party statement">
        <h3>{data.label} · {data.code}</h3>
        <small>{period(data)} · {data.entries.length} postings</small>
        <p>{direction(data)} An allocation between balances has zero net change.</p>
        {data.kind==="SUPPLIER" && <small>Routed supplies include publisher corrections approved by the statement cutoff, even for earlier invoices.</small>}
        <div className="row"><span>Opening {money(data.opening)}</span><span>Increases {money(data.increases)}</span><span>Decreases {money(data.decreases)}</span></div>
        <strong>Closing balance {money(data.closing)}</strong>
        {data.expected===null ? !record ? <>
          <small>Historical reconstruction. Save a copy for independent verification before issuing it.</small>
          <button onClick={()=>run(async()=>{
            const {kind,code,start,end,opening,closing}=data;
            await complete({
              op: "freezeStatement",
              key: crypto.randomUUID(),
              account: { kind, code },
              body: { kind, code, ...(start ? {start} : {}), end, opening, closing, previewDigest: data.previewDigest },
            });
          })}>Save historical snapshot</button>
        </> : <>
          <p>Snapshot {record.id} · {record.captured}</p>
          {record.approved!==null?<strong>{record.approved?"Cutoff verified":"Snapshot rejected"} · {record.decided}</strong>
          :record.own?<small>Waiting for another administrator to verify the cutoff.</small>
          :<form key={record.id} className="stack" onKeyDown={requireExplicitAction} onSubmit={e=>{
            e.preventDefault();
            const f=new FormData(e.currentTarget);
            const decision=(e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
            if(decision!=="approve"&&decision!=="reject")return;
            const approve=decision==="approve";
            run(async()=>{
              await complete({
                op: "verifyStatement",
                key: crypto.randomUUID(),
                account: { kind: data.kind, code: data.code },
                body: { snapshot:record.id, evidence:f.get("evidence"), approve,
                  opening:Number(f.get("opening")), closing:Number(f.get("closing")) },
              });
            });
          }}>
            <small>Use a separate register for the same period. Enter signed integer paise. Reject if the totals or entries disagree.</small>
            <label>Independent opening (paise)<input required name="opening" type="number" step="1"/></label>
            <label>Independent closing (paise)<input required name="closing" type="number" step="1"/></label>
            <label>Register reference<input required name="evidence" minLength={3} maxLength={120}/></label>
            <button value="approve">Verify cutoff</button><button value="reject">Reject snapshot</button>
          </form>}
        </>
          : data.expected===data.closing ? <small>Matches current documents and advances.</small>
          : <p role="alert">Review required. Open documents and advances total {money(data.expected)}. Resolve the difference before issuing this statement.</p>}
        <PrintLanguage value={lang} onChange={setLang}/>
        <button disabled={data.expected===null?!record?.approved:data.expected!==data.closing} onClick={()=>save(data,lang,record)}>Download printable statement</button>
        {!!data.revisions.length && <details><summary>Approved directory history</summary>
          {data.revisions.map(x=><p key={x.revision}>{x.day} · v{x.revision} · {x.label} · {x.reference}</p>)}
        </details>}
        {!!data.history.length && <details>
          <summary>Supplier activity ({data.history.length})</summary>
          <p>Orders, deliveries and decisions do not change the statement balance until posted. Download includes financial entries only.</p>
          {data.history.slice(0,limit).map((h,i)=><article key={i} className="box">
            <strong>{h.day} · {h.event} · {h.reference}</strong>
            {h.source!==h.reference && <p>Source {h.source}</p>}
            {h.sku && <p>{h.sku}{h.quantity!=null && " × "+h.quantity}</p>}
            {h.unitPaise!=null && <p>Unit rate {h.previousPaise!=null && money(h.previousPaise)+" → "}{money(h.unitPaise)}</p>}
          </article>)}
          {data.history.length>limit && <button onClick={()=>show(limit+50)}>Show more activity</button>}
        </details>}
        {!data.entries.length && <p>No postings in this period.</p>}
        {data.entries.slice(0,limit).map(x=><article className="box" key={x.journal}>
          <strong>{x.day} · {x.activity} · {x.reference}</strong>
          <div className="row"><span>Amount {money(x.amount)}</span><span>Change {money(x.change)}</span><b>Balance {money(x.balance)}</b></div>
        </article>)}
        {limit<data.entries.length && <button onClick={()=>show(limit+50)}>Show more postings</button>}
      </section>}
    </fieldset>
  </details>
}
