import React,{useState} from "react";
import {call} from "../../packages/api-client";
import {stamp,useTask} from "../../packages/ui/shared";

export function StockHistory(){
  const [data,set]=useState<any>();
  const {run,busy,alert}=useTask();
  return <details className="box">
    <summary>Stock movement history</summary>
    <form className="stack" onSubmit={e=>{
      e.preventDefault();
      const id=String(new FormData(e.currentTarget).get("sku")).trim();
      run(async()=>{set(undefined);set(await call("stockHistory",{id}))});
    }}>
      <label>Exact SKU<input name="sku" required pattern="[a-zA-Z0-9_.\-]+" maxLength={100}/></label>
      <button disabled={busy}>Check stock history</button>
    </form>
    {alert}
    {data&&<div className="stack">
      <h3>{data.skuId} · {data.title}</h3>
      {!data.balances.length&&<p>No movements recorded.</p>}
      {data.balances.map((x:any)=><div key={x.loc} className="line stack" style={{overflowWrap:"anywhere"}}>
        <b>{x.condition} · {x.loc}</b>
        <span>{x.units} units · {x.held} reserved {x.condition==="Loose"&&" · "+x.free+" free"}</span>
        {x.units!==x.rebuilt||x.held!==x.rebuiltHeld?
          <p role="alert">Balance mismatch. Movements show {x.rebuilt} units and {x.rebuiltHeld} reserved. Pause this SKU for review.</p>:
          <small>Balance agrees with movements</small>}
      </div>)}
      {data.movements.map((x:any)=><div key={x.position} className="line stack" style={{overflowWrap:"anywhere"}}>
        <small>#{x.position} · {stamp(x.at)} · {x.loc}</small>
        <b>{x.source}</b>
        <span>Units {x.units>0?"+":""}{x.units} · Reserved {x.held>0?"+":""}{x.held}</span>
      </div>)}
      {data.nextCursor&&<button disabled={busy} onClick={()=>run(async()=>{
        const older=await call("stockHistory",{id:data.skuId,query:{cursor:data.nextCursor}});
        set({...data,movements:[...data.movements,...older.movements],nextCursor:older.nextCursor});
      })}>Earlier movements</button>}
    </div>}
  </details>
}
