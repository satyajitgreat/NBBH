import {Scanner} from "./Scanner";
import React,{useState} from "react";
import {stamp} from "../../packages/ui/shared";
import {call} from "../../packages/api-client";

function Observation({title,result}:{title:string,result:any}){
  return <div className="line stack">
    <b>{title} · {result.count} observed</b>
    <span>Missing ({result.missing.length}) · {result.missing.join(", ")||"None"}</span>
    <span>Unexpected ({result.unexpected.length}) · {result.unexpected.join(", ")||"None"}</span>
  </div>
}

export function SealCounts({items,user,run,load}:{items:any[],user:any,run:(job:()=>Promise<void>)=>void,load:()=>Promise<void>}){
  const [notes,set]=useState<Record<string,string>>({});
  const admin=user.role==="ADMIN";
  function submit(e:React.FormEvent<HTMLFormElement>,op:"beginSeals"|"countSeals"|"abandonSeals",row?:any){
    e.preventDefault();
    const form=e.currentTarget,data=new FormData(form);
    const reason=String(data.get("reason")||"").trim();
    const scanned=(notes[row?.id]||"").split(/[\s,]+/).filter(Boolean);
    const body=op==="beginSeals"?{reference:String(data.get("reference")).trim()}:
      op==="abandonSeals"?{reason}:{scanned,checked:true,reason};
    const signature=JSON.stringify([op,row?.id,row?.version,body]);
    if(form.dataset.intent!==signature){
      form.dataset.intent=signature;form.dataset.key=crypto.randomUUID();
    }
    run(async()=>{
      if(op==="countSeals"&&new Set(scanned).size!==scanned.length)throw Error("Duplicate seal. Check the list before submitting.");
      if(op!=="beginSeals"&&!confirm(op==="countSeals"?"Submit "+scanned.length+" observed seals for "+row.reference+"?":"Abandon this count and require a fresh count?"))return;
      await call(op,{id:row?.id,version:row?.version,key:form.dataset.key,body});
      form.reset();delete form.dataset.intent;
      if(row)set(prev=>({...prev,[row.id]:""}));
      await load();
    });
  }
  return <details className="box">
    <summary>Physical seal counts</summary>
    <p>Pause bag movements. Include all intact seals physically held here, including reserved bags. Exclude in-transit, opened and sold bags. Count loose copies separately.</p>
    {!admin&&!items.some(x=>["OPEN","RECOUNT"].includes(x.state))&&<form className="stack" onSubmit={e=>submit(e,"beginSeals")}>
      <label>Seal count reference<input required name="reference" maxLength={100}/></label>
      <button>Start blind seal count</button>
    </form>}
    {items.map(c=>{
      const observer=c.counter===user.userId;
      const canRead=c.state==="OPEN"?observer:c.state==="RECOUNT"&&!observer;
      const open=c.state==="OPEN"||c.state==="RECOUNT";
      return <article className="box stack" key={c.id+":"+c.version} style={{overflowWrap:"anywhere"}}>
        <b>{c.reference} · {c.loc} · {c.state}</b>
        <small>{stamp(c.created)} · {c.counter} {c.reviewer&&" / "+c.reviewer}</small>
        {canRead&&<form className="stack" onSubmit={e=>submit(e,"countSeals",c)}>
          <Scanner label="Scan physical seal" onCode={code=>{
            if((notes[c.id]||"").split(/[\s,]+/).includes(code)){
              run(async()=>{throw Error("Seal already counted. Check the physical label.")});return;
            }
            set(prev=>({...prev,[c.id]:[prev[c.id],code].filter(Boolean).join("\n")}));
          }}/>
          <label>Observed seal IDs<textarea rows={5} value={notes[c.id]??""} onChange={e=>set({...notes,[c.id]:e.target.value})} placeholder="Scan one ID per line or paste a list"/></label>
          <small>{(notes[c.id]||"").split(/[\s,]+/).filter(Boolean).length} entries · Leave blank only for zero seals</small>
          <label>Count notes<input name="reason" required minLength={3} maxLength={300}/></label>
          <label><input type="checkbox" required/> I counted the physical seals independently.</label>
          <button>{c.state==="OPEN"?"Submit seal count":"Submit independent recount"}</button>
        </form>}
        {open&&!canRead&&<p>{observer?"Awaiting a different observer.":"Awaiting the original counter."}</p>}
        {open&&admin&&<details><summary>Abandon count</summary>
          <form className="stack" onSubmit={e=>submit(e,"abandonSeals",c)}>
            <label>Reason for abandonment<input required name="reason" minLength={3}/></label><button>Require fresh count</button>
          </form></details>}
        {!open&&<small>{c.reason}</small>}
        {c.first&&<><strong>Expected {c.expected} intact seals</strong>
          <Observation title="First count" result={c.first}/><Observation title="Recount" result={c.second}/></>}
        {c.state==="INVESTIGATE"&&<p>Check each exception against packing, transfer and sale records. Stock remains unchanged. Count again after investigation.</p>}
        {["STALE","ABANDONED"].includes(c.state)&&<p>Start a fresh count before closing.</p>}
      </article>
    })}
  </details>
}

