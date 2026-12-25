import React,{useEffect,useState} from "react";
import {call} from "../../packages/api-client";
import {useTask} from "../../packages/ui/shared";

type Revision={version:number;original:string;reason:string;author:string;hash:string};
type Review={id:string;posted:boolean;items:Revision[]};
export function Imports({user,admin}:{user:string;admin:boolean}){
  const [list,setList]=useState<{id:string;uid:string;version:number;items:unknown[]}[]>([]);
  const [review,show]=useState<Review>(),[csv,setCsv]=useState(""),[reason,setReason]=useState("");
  const [base,setBase]=useState(0),[message,notify]=useState("");
  const {busy,run,alert}=useTask();
  const load=async()=>setList((await call("imports")).items);
  useEffect(()=>{run(load)},[]);
  const latest=review?.items[0];
  const dirty=review?csv!==review.items.find(x=>x.version===base)?.original:!!csv;
  async function open(id:string,retain=false){
    const data:Review=await call("importHistory",{id});
    show(data);
    if(!retain){setCsv(data.items[0].original);setBase(data.items[0].version);setReason("")}
  }
  function discard(){return !dirty||confirm("Discard unsaved changes?")}
  return <fieldset className="box stack" disabled={busy}>
    <h2>Catalogue imports</h2>
    <p>Stage up to 5,000 new titles. An independent administrator must approve the exact revision. Receiving stock is a separate step.</p>
    <button onClick={()=>{if(discard()){show(undefined);setCsv("");setReason("");notify("")}}}>New import</button>
    {list.map(x=><button key={x.id} onClick={()=>{if(discard()) run(()=>open(x.id))}}>
      Review {x.uid} · {x.items.length} titles · v{x.version} · {x.id.slice(0,8)}
    </button>)}
    {review && latest && <>
      <h3>Revision {latest.version} {review.posted?"· Published":""}</h3>
      {review.items.map(r=><details key={r.version}>
        <summary>v{r.version} · {r.author} · {r.reason}</summary>
        <small style={{overflowWrap:"anywhere"}}>{r.hash}</small>
        <textarea readOnly aria-label={"Source "+r.version} rows={6} value={r.original}/>
      </details>)}
    </>}
    <label>Catalogue CSV
      <textarea rows={8} placeholder="skuId,title,pricePaise,publisher" value={csv} onChange={e=>setCsv(e.target.value)}/>
    </label>
    {review&&<label>Revision reason<input value={reason} onChange={e=>setReason(e.target.value)}/></label>}
    {alert}
    {message&&<p role="status">{message}</p>}
    {!review?.posted&&<button disabled={!csv||!dirty||!!review&&(reason.trim().length<3||base!==latest?.version)}
      onClick={()=>run(async()=>{
        notify("");
        try{
          const saved=review?await call("reviseImport",{id:review.id,version:base,body:{csv,reason}}):await call("stage",{body:{csv}});
          await open(saved.id);await load();notify("Saved revision "+saved.version);
        }catch(e:any){
          if(review&&e.status===412){await open(review.id,true);notify("Another operator changed this batch. Your text is preserved. Compare the latest source before reapplying.");return}
          throw e;
        }
      })}>{review?"Save revision":"Stage for review"}</button>}
    {review&&latest&&!review.posted&&base!==latest.version&&<button onClick={()=>{if(confirm("Use your draft as a correction to revision "+latest.version+"?"))setBase(latest.version)}}>Reapply my draft to latest revision</button>}
    {admin&&review&&latest&&!review.posted&&!review.items.some(x=>x.author===user)&&
      <button disabled={dirty||base!==latest.version} onClick={()=>run(async()=>{
        if(!confirm("Publish revision "+latest.version+"?"))return;
        const result=await call("publish",{id:review.id,version:latest.version});
        show(undefined);setCsv("");setReason("");notify("Published "+result.posted+" titles");await load();
      })}>Publish import</button>}
  </fieldset>
}
