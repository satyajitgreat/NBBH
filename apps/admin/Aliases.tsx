import React,{useEffect,useState} from "react";
import {call} from "../../packages/api-client";
import {useTask} from "../../packages/ui/shared";

type Alias={id:string;skuId:string;label:string;kind:string;version:number};
export function Aliases({location}:{location:string}){
  const [rows,show]=useState<Alias[]>([]);
  const {run,busy,alert}=useTask();
  async function reload(){show((await call("aliases")).items)}
  useEffect(()=>{run(reload)},[]);
  return <fieldset className="box stack" disabled={busy}>
    <h2>Search names · {location}</h2>
    <p>Link another name or ISBN to an existing SKU for this location. The title and selling price stay unchanged.</p>
    <form className="stack" onSubmit={e=>{
      e.preventDefault();
      const form=e.currentTarget;
      run(async()=>{
        await call("addAlias",{body:Object.fromEntries(new FormData(form))});
        form.reset();await reload();
      });
    }}>
      <label>Product SKU<input name="skuId" required maxLength={100}/></label>
      <label>Lookup type<select name="kind"><option value="NAME">Local name</option><option value="ISBN">ISBN</option></select></label>
      <label>Search text<input name="label" required minLength={2} maxLength={120}/></label>
      <label>Reason<input name="reason" required minLength={3} maxLength={300}/></label>
      <button>Add search name</button>
    </form>
    {alert}
    {rows.map(row=><div className="row" key={row.id}>
      <span>{row.skuId} · {row.label} · {row.kind}</span>
      <button className="light" onClick={()=>run(async()=>{
        const reason=prompt("Why retire this search name?");
        if(!reason)return;
        await call("retireAlias",{id:row.id,version:row.version,body:{reason}});await reload();
      })}>Retire</button>
    </div>)}
  </fieldset>
}
