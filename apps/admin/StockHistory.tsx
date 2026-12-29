import {CompareCopy} from "./EditionChecks";
import React,{useState} from "react";
import {call} from "../../packages/api-client";
import {money,stamp,useTask} from "../../packages/ui/shared";

type Edition={
  recipe:string,event:string,version:number,year:string|null,grade:string,section:string|null,
  language2:string|null,language3:string|null,published:string|null,replaced:string|null,title:string,
  edition:string|null,pricePaise:number,quantity:number,successor:string|null,nextEdition:string|null,
  nextPricePaise:number|null,nextQuantity:number|null
};
function EditionHistory({sku}:{sku:string}){
  const [items,set]=useState<Edition[]>();
  const [cursor,next]=useState<string|null>(null);
  const {run,busy,alert}=useTask();
  const load=(after:string|null)=>run(async()=>{
    const result=await call("editionHistory",{id:sku,query:after?{cursor:after}:undefined});
    set(current=>after?[...(current??[]),...result.items]:result.items);
    next(result.nextCursor);
  });
  return <div className="stack">
    <button disabled={busy} onClick={()=>load(null)}>Check published editions</button>
    {alert}
    {items && <section className="stack" aria-label="Published edition history">
      <strong>{items.length} published list versions loaded for {sku}</strong>
      <small>List prices and quantities describe school requirements. Check the physical copy to identify stock.</small>
      {items.slice().sort((a,b)=>String(b.published??"").localeCompare(a.published??"")||a.event.localeCompare(b.event)||b.version-a.version)
        .map(x=><article className="line stack" key={x.recipe} style={{overflowWrap:"anywhere"}}>
          <b>{[x.event,x.year,"Class "+x.grade,x.section,x.language2,x.language3].filter(Boolean).join(" · ")} · v{x.version}</b>
          <span>{x.title} · {x.edition??"Edition not recorded"} · {money(x.pricePaise)} × {x.quantity}</span>
          <small>{x.recipe} · {x.published?stamp(x.published):"Publication date not recorded"}</small>
          {x.successor?<p>{x.nextQuantity===null?"Removed from next list":
            "Superseded by "+(x.nextEdition??"unrecorded edition")+" · "+money(x.nextPricePaise??undefined)+" × "+x.nextQuantity}
            {" · "}{x.successor}{x.replaced?" · "+stamp(x.replaced):""}</p>:<p>Current list</p>}
          <CompareCopy sku={sku} recipe={x.recipe}/>
        </article>)}
      {cursor&&<button disabled={busy} onClick={()=>load(cursor)}>Load more list versions</button>}
    </section>}
  </div>
}
export function StockHistory(){
  const [data,set]=useState<any>();
  const {run,busy,alert}=useTask();
  return <details className="box">
    <summary>Stock movement history</summary>
    <form className="stack" onChange={()=>set(undefined)} onSubmit={e=>{
      e.preventDefault();
      const id=String(new FormData(e.currentTarget).get("sku")).trim();
      run(async()=>{set(undefined);set(await call("stockHistory",{id}))});
    }}>
      <label>Exact SKU<input disabled={busy} name="sku" required pattern="[a-zA-Z0-9_.\-]+" maxLength={100}/></label>
      <button disabled={busy}>Check stock history</button>
    </form>
    {alert}
    {data&&<div className="stack">
      <h3>{data.skuId} · {data.title}</h3>
      <EditionHistory key={data.skuId} sku={data.skuId}/>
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
