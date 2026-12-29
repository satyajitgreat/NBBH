import { requireExplicitAction } from "./explicitAction";
import React,{useEffect,useState} from "react";
import {call} from "../../packages/api-client";
import {money,stamp,useTask} from "../../packages/ui/shared";
export function Suppliers({user}:{user:string}){
  const [data,set]=useState<any>(),[kind,choose]=useState("ADVANCE"),[order,select]=useState("");
  const {run,busy,alert}=useTask();
  const [blocked,block]=useState(false);
  async function reload(checkSelection=true){
    block(true);
    const next=await call("supplierDesk");
    block(false);
    const before=data?.orders.find((x:any)=>x.reference===order);
    const after=next.orders.find((x:any)=>x.reference===order);
    set(next);
    if(checkSelection&&before&&(!after||before.invoice!==after.invoice||before.balancePaise!==after.balancePaise||after.returnPending)){
      select("");
      throw Error("Invoice or balance changed. Check the bank evidence and select the purchase again.");
    }
  }
  useEffect(()=>{run(reload)},[]);
  const selected=data?.orders.find((x:any)=>x.reference===order);
  function submit(e:React.FormEvent<HTMLFormElement>,entry?:any){
    e.preventDefault();
    const form=e.currentTarget,body:any=Object.fromEntries(new FormData(form));
    if(entry){
      body.approve=body.approve==="yes";
      body.verified=body.verified==="on";
    }else {
      body.amountPaise=Number(body.amountPaise);
      if(kind==="PAYMENT")body.expectedInvoice=selected?.invoice;
    }
    const fingerprint=JSON.stringify([entry?.id,entry?.version,body]);
    if(form.dataset.intent!==fingerprint){form.dataset.intent=fingerprint;form.dataset.key=crypto.randomUUID()}
    run(async()=>{
      if(entry&&body.approve&&!body.verified)throw Error("Check the source evidence and current balances before approval.");
      if(entry&&body.approve&&!confirm("Record "+money(entry.amountPaise)+" for "+entry.publisher+" against "+entry.reference+"?"))return;
      await call(entry?"supplierDecision":"supplierEntry",{body,id:entry?.id,version:entry?.version,key:form.dataset.key}).catch(async error=>{
        if(error.code==="INVOICE_LIST_CHANGED"){
          select("");
          await reload(false);
          if(entry)throw Error("The original invoices no longer cover this payment. Check the balance and bank evidence before declining it.");
          throw Error("The invoice list changed. Check the bank evidence and select the purchase again.");
        }
        throw error;
      });
      delete form.dataset.intent;
      form.reset();if(!entry){select("");choose("ADVANCE")}
      await reload(!!entry);
    });
  }
  return <fieldset className="stack" disabled={busy}>
    <div className="row"><h2>Supplier ledger</h2><button onClick={()=>run(reload)}>Refresh</button></div>
    <p>Record completed bank transactions or apply a verified advance. No money is sent. A separate administrator must verify the evidence.</p>
    {alert}
    {blocked&&!busy&&<p role="alert">Refresh the supplier ledger before continuing.</p>}
    {data&&<fieldset disabled={blocked} className="stack">
      <form onKeyDown={requireExplicitAction} className="box stack" key={JSON.stringify([kind,order])} onSubmit={e=>submit(e)}>
        <label>Entry type<select name="kind" value={kind} onChange={e=>{choose(e.target.value);select("")}}>
          <option value="ADVANCE">Publisher advance</option><option value="PAYMENT">Invoice payment</option>
          <option value="ALLOCATE">Apply advance to invoice</option>
        </select></label>
        {kind==="ADVANCE"?<label>Publisher ID<input required name="publisher"/></label>:
          <label>Matched purchase<select required name="purchaseReference" value={order} onChange={e=>select(e.target.value)}>
            <option value="">Choose purchase</option>
            {data.orders.filter((o:any)=>o.balancePaise>0&&!o.returnPending).map((o:any)=>
              <option key={o.reference} value={o.reference}>{o.publisher} · {o.reference} · {o.invoice} · {money(o.balancePaise)}</option>)}
          </select></label>}
        {kind==="ALLOCATE"&&<label>Available advance<select key={order} required name="advanceReference" defaultValue="">
          <option value="">Choose advance</option>
          {data.advances.filter((a:any)=>a.publisher===selected?.publisher&&a.balancePaise>0).map((a:any)=>
            <option value={a.reference} key={a.reference}>{a.reference} · {money(a.balancePaise)}</option>)}
        </select></label>}
        <label>{kind==="ALLOCATE"?"Allocation reference":"Bank transaction reference"}<input required name="reference"/></label>
        <label>Amount in paise<input type="number" min={1} max={selected?.balancePaise??1e12} name="amountPaise" required/></label>
        <label>Evidence note<input name="reason" required minLength={3} maxLength={300}/></label>
        <button>Submit supplier entry</button>
      </form>
      <h3>Matched invoices</h3>
      {data.orders.map((o:any)=><section className="box stack" key={o.reference}>
        <b>{o.publisher} · {o.reference} · {o.invoice}</b>
        <span>Invoice {money(o.billedPaise)} · Credits {money(o.creditedPaise)} · Applied {money(o.paidPaise)}</span>
        {o.returnPending&&<p>Payments paused until the publisher return is settled.</p>}
        <strong>{o.balancePaise<0?"Credit due from publisher":"Outstanding"} {money(Math.abs(o.balancePaise))}</strong>
      </section>)}
      <h3>Advances</h3>
      {data.advances.map((x:any)=><p key={x.reference}>{x.publisher} · {x.reference} · {money(x.balancePaise)} available of {money(x.amountPaise)}</p>)}
      <h3>Entries and approvals</h3>
      {data.entries.map((x:any)=><section className="box stack" key={x.id+":"+x.version}>
        <b>{x.reference} · {x.state}</b>
        <p>{x.kind} · {x.publisher} · {money(x.amountPaise)} {x.advanceReference} {x.purchaseReference}</p>
        {x.state==="PENDING"&&x.paymentInvoice&&data.orders.find((o:any)=>o.reference===x.purchaseReference)?.invoice!==x.paymentInvoice&&
          <p className="note">The invoice list has changed. Verify the original invoices and remaining balance before approval.</p>}
        {x.paymentInvoice&&<p>Payment invoices · {x.paymentInvoice}
          {x.documentSource==="MIGRATION"&&<small> · Captured during upgrade. Verify against original documents.</small>}
          {x.documentSource==="REVIEW"&&<small> · Verified from an earlier bank review</small>}
        </p>}
        <small>{stamp(x.created)} · {x.proposer} · {x.reason}</small>
        {x.reviewer&&<p>{x.reviewer} · {x.decision}</p>}
        {x.state==="PENDING"&&x.proposer!==user&&<form onKeyDown={requireExplicitAction} className="stack" onSubmit={e=>submit(e,x)}
          key={JSON.stringify([data.orders.find((o:any)=>o.reference===x.purchaseReference),data.advances.find((a:any)=>a.reference===x.advanceReference)])}
          onChange={e=>{
            const verified=e.currentTarget.querySelector<HTMLInputElement>("input[name=verified]");
            if(verified&&e.nativeEvent.target!==verified)verified.checked=false;
          }}>
          <label>Decision<select name="approve" required defaultValue=""><option value="">Choose</option>
            <option value="yes">Approve</option><option value="no">Decline</option></select></label>
          <label className="actions"><input type="checkbox" name="verified"/>I checked the source evidence and current balances</label>
          <label>Review note<input name="reason" minLength={3} required maxLength={300}/></label>
          {x.kind!=="ALLOCATE"&&<p>Check the posted debit separately under Bank reconciliation.</p>}
          <button>Record decision</button>
        </form>}
      </section>)}
    </fieldset>}
  </fieldset>
}
