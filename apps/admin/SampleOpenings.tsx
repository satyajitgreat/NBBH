import {requireExplicitAction} from "./explicitAction";
import {Scanner} from "./Scanner";
import React,{useState} from "react";
import {call} from "../../packages/api-client";
import {stamp} from "../../packages/ui/shared";

const draftId=(task:{id:string;version:number})=>task.id+":"+task.version;

// An independent opening counts every line against the recorded contents and
// replaces the old seal. A failed check stays visible for a later recount.
export function SampleOpenings({items,user,run,load,scanned,onResult}:{items:any[],user:any,run:(job:()=>Promise<void>)=>void,load:()=>Promise<void>,scanned?:string,onResult?:(state:string)=>void}){
  const admin=user.role==="ADMIN";
  const [bags,setBags]=useState<Record<string,string>>({});
  const [counts,setCounts]=useState<Record<string,Record<string,string>>>({});
  const [seals,setSeals]=useState<Record<string,string>>({});
  const [intact,setIntact]=useState<Record<string,boolean>>({});
  function readBag(task:any, value:string) {
    const id=draftId(task);
    setBags(prev=>({...prev,[id]:value}));
    setCounts(prev=>({...prev,[id]:{}}));
    setIntact(prev=>({...prev,[id]:false}));
    setSeals(prev=>({...prev,[id]:""}));
  }
  function submit(e:React.FormEvent<HTMLFormElement>,op:"checkOpening"|"cancelOpening",task:any){
    e.preventDefault();
    const f=e.currentTarget,data=new FormData(f);
    const reason=String(data.get("reason")||"").trim();
    const body:any=op==="cancelOpening"?{reason}:{
      bagId:scanned??String(bags[draftId(task)]||"").trim(),opened:true,intact:!!intact[draftId(task)],
      observed:task.items.map((x:any)=>({skuId:x.skuId,quantity:Number(counts[draftId(task)]?.[x.skuId]?.trim() || NaN)})),
      seal:(seals[draftId(task)]||"").trim()||null,reason,
    };
    if(op==="checkOpening"&&body.observed.some((x:any)=>!Number.isInteger(x.quantity)||x.quantity<0))
      return run(async()=>{throw Error("Count every line before submitting.")});
    const signature=JSON.stringify([op,task.id,task.version,body]);
    if(f.dataset.intent!==signature){f.dataset.intent=signature;f.dataset.key=crypto.randomUUID()}
    run(async()=>{
      if(op==="cancelOpening"&&!confirm("Cancel this dispatch opening request?"))return;
      const result=await call(op,{id:task.id,version:task.version,key:f.dataset.key,body});
      onResult?.(result.state);
      f.reset();delete f.dataset.intent;
      setBags(prev=>({...prev,[draftId(task)]:""}));
      setCounts(prev=>({...prev,[draftId(task)]:{}}));
      setSeals(prev=>({...prev,[draftId(task)]:""}));
      setIntact(prev=>({...prev,[draftId(task)]:false}));
      await load();
    });
  }
  return <details className="box" open={scanned?true:undefined}>
    <summary>Independent sample openings · {items.filter(x=>["PENDING","INVESTIGATE"].includes(x.state)).length} open</summary>
    <p>Open one bag from a sealed batch without selling it. A manager or administrator who did not pack the batch counts every line against the recorded contents, verifies the seal and applies a new seal. A failed check blocks the batch until a later check passes. A dispatch opening applies to one destination only.</p>
    {!items.length&&<p>No sample openings.</p>}
    {items.map((task:any)=>{
      const checked=task.state==="PASSED";
      const closed=["SENT","CANCELLED"].includes(task.state);
      const canCheck=!closed&&!checked&&(admin||user.role==="MANAGER")&&user.userId!==task.requester&&user.userId!==task.reviewer;
      const countsOpen=counts[draftId(task)]||{};
      return <article className="box stack" key={task.id+":"+task.version} style={{overflowWrap:"anywhere"}}>
        <b>{task.stage==="PACK"?"Packed batch":"Dispatch"} · {task.loc} {task.destination?"→ "+task.destination:""} · {task.state}</b>
        <small>{stamp(task.created)} · {task.requester} · sample bag {task.bagId} · {task.members.length} bags in batch{!scanned&&" · members "+task.members.join(", ")}</small>
        {task.reviewer&&<p>{task.reviewer} · {stamp(task.recorded)} · {task.reason}</p>}
        {task.state==="INVESTIGATE"&&<p>Last check failed. A different reviewer must count every line again, check the physical seal and use a new seal.</p>}
        {task.state==="SENT"&&<p>Dispatched after this opening passed.</p>}
        {canCheck&&<>
          <details>
            <summary>Check recorded contents</summary>
            {task.items.map((x:any)=><p key={x.skuId}>{x.skuId} · {x.title} × {x.quantity} {x.edition}</p>)}
          </details>
          <form className="stack" onKeyDown={requireExplicitAction} onSubmit={e=>submit(e,"checkOpening",task)}>
            {!scanned&&<>
              <Scanner label="Scan sample bag" photoLabel="Sample QR photo" onStart={()=>readBag(task,"")} onCode={code=>readBag(task,code)}/>
              <label>Sample bag ID<input required value={bags[draftId(task)]||""} onChange={e=>readBag(task,e.target.value)} placeholder="Scan or enter the chosen bag"/></label>
            </>}
            {task.items.map((x:any)=><label key={x.skuId}>Count {x.skuId}
              <input type="number" min={0} max={100000} required value={countsOpen[x.skuId]??""}
                onChange={e=>{
                  setIntact(prev=>({...prev,[draftId(task)]:false}));
                  setCounts({...counts,[draftId(task)]:{...countsOpen,[x.skuId]:e.target.value}});
                }}/></label>)}
            <label><input type="checkbox" checked={!!intact[draftId(task)]} onChange={e=>setIntact({...intact,[draftId(task)]:e.target.checked})}/> I verified the intact seal and counted every line.</label>
            <label>New seal ID<input autoComplete="off" value={seals[draftId(task)]||""} onChange={e=>setSeals({...seals,[draftId(task)]:e.target.value})} placeholder="Required when the check passes"/></label>
            <div className="row">
              <Scanner label="Scan new seal QR" photoLabel="New seal photo" onStart={()=>setSeals(prev=>({...prev,[draftId(task)]:""}))} onCode={code=>setSeals(prev=>({...prev,[draftId(task)]:code}))}/>
            </div>
            <label>Opening notes<input name="reason" required minLength={3} maxLength={300}/></label>
            <button>{task.state==="INVESTIGATE"?"Record recount":"Record independent opening"}</button>
          </form>
        </>}
        {!scanned&&task.stage==="DISPATCH"&&!closed&&task.state!=="INVESTIGATE"&&(admin||(user.role==="WAREHOUSE"&&task.requester===user.userId))&&<details><summary>Cancel dispatch opening</summary>
          <form className="stack" onSubmit={e=>submit(e,"cancelOpening",task)}>
            <label>Reason<input name="reason" required minLength={3}/></label>
            <button>Cancel opening request</button>
          </form>
        </details>}
      </article>
    })}
  </details>
}
