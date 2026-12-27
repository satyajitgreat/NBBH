import {Count} from "./Custody";
import {type Piece,countTotal} from "../../packages/cash";
import React,{useEffect,useState} from "react";
import {call} from "../../packages/api-client";
import {useTask,stamp} from "../../packages/ui/shared";

export function Enrollment(){
  const [token,setToken]=useState(""),[seed,setSeed]=useState(""),[done,setDone]=useState("");
  const {busy,run,alert}=useTask();
  useEffect(()=>{
    const match=/^#invite=([0-9a-f]{64})$/.exec(location.hash);
    if(!match) return;
    history.replaceState(null,"",location.pathname);
    setToken(match[1]);
    setSeed(Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[n%32]).join(""));
  },[]);
  if(done) return <p className="box" role="status">Activated {done}. Wait for a new authenticator code before signing in.</p>;
  if(!token) return null;
  return <form className="box narrow" onSubmit={event=>{
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    run(async()=>{
      const result=await call("activate",{body:{invitation:token,seed,password:form.get("newPassword"),otp:form.get("code")}});
      setToken("");setSeed("");setDone(result.userId);
    });
  }}>
    <h1>Activate employee access</h1>
    <p>Add this setup key to your authenticator using time-based codes. Keep it private.</p>
    <code style={{overflowWrap:"anywhere"}}>{seed}</code>
    <label>New password, at least 15 characters<input type="password" name="newPassword" autoComplete="new-password" minLength={15} maxLength={128} required/></label>
    <label>First authenticator code<input name="code" inputMode="numeric" pattern="[0-9]{6}" required/></label>
    {alert}<button disabled={busy}>Activate account</button>
  </form>;
}

function Recovery({grant:g,run,busy,refresh}:any){
 const [pieces,setPieces]=useState<Piece[]>([]);
 const r=g.recovery;
 const lines=g.lines??[g];
 if(r) return <section className="stack">
   <h3>Independent review required</h3>
   <p>{r.proposer} submitted {r.evidence.entries.length} unsynced receipts. A different administrator must verify the original records. If unavailable, leave this case pending.</p>
   <p>Drawer ₹{(r.evidence.cashPaise/100).toFixed(2)} · {r.evidence.deviceSecured?"Device secured":"Lease expired, phone missing"}</p>
   <p>{r.evidence.pieces?.map((x:Piece)=>"₹"+x.valuePaise/100+" × "+x.quantity).join(", ")??"Legacy total only. Decline and recount before approval."}</p>
   <p>{r.evidence.reason}</p>
   {r.evidence.checks?.map((x:any)=><p key={x.bagId}>{x.bagId} · {x.sample?"Matched independent security seal":"Intact bag ID only, no recorded serial"}</p>)}
   {lines.map((x:any,i:number)=><span key={i}>{x.bagId??"Loose"} · {x.skuId} · counted {r.evidence.counts[i]}</span>)}
   {r.evidence.entries.map((e:any)=><details key={e.sequence}><summary>Receipt {e.sequence} · ₹{(e.totalPaise/100).toFixed(2)}</summary>
      <code style={{overflowWrap:"anywhere"}}>{JSON.stringify(e)}</code></details>)}
   {[false,true].map(approve=><button disabled={busy} key={String(approve)} onClick={()=>{
     const reason=prompt(approve?"Enter verification reference. Approval posts missing sales, returns remaining stock and closes the drawer.":"Explain why the allocation must stay quarantined.");
     if(reason)run(async()=>{await call("decideRecovery",{id:r.id,body:{approve,reason}});await refresh()});
   }}>{approve?"Approve recovery and close drawer":"Decline and retain quarantine"}</button>)}
 </section>;
 return <form className="stack" onSubmit={event=>{
   event.preventDefault();
   const data=new FormData(event.currentTarget);
   run(async()=>{
     const entries=JSON.parse(String(data.get("entries")));
     if(!Array.isArray(entries))throw Error("Enter a list of receipt records.");
     const returnedBags=lines.flatMap((x:any,i:number)=>{
       if(!x.bagId||x.opened||lines.findIndex((y:any)=>y.bagId===x.bagId)!==i)return [];
       const bagId=String(data.get("bag"+i)??"").trim();
       const seal=String(data.get("seal"+i)??"").trim();
       if(!bagId&&!seal)return [];
       if(bagId!==x.bagId)throw Error("Check the physical ID against the correct bag.");
       return [{bagId,intact:true,...(seal?{seal}:{})}];
     });
          const body={sequence:g.nextSequence,entries,returnedBags,counts:lines.map((_:any,i:number)=>Number(data.get("line"+i))),
       pieces,cashPaise:countTotal(pieces),deviceSecured:data.has("secured"),verified:data.has("verified"),reason:data.get("reason")};
     await call("requestRecovery",{id:g.id,body});await refresh();
   });
 }}>
   <h3>Reconcile revoked counter</h3>
   <p>Shift {g.shiftId} · Compare the original till record, sealed bags and physical copies. Leave the case open if any receipt or cash is unaccounted for.</p>
   <label>Private recovery records from receipt {g.nextSequence} onward, in sequence. Use [] only if there are no missing receipts.
     <textarea required name="entries" autoComplete="off" /></label>
   {lines.map((x:any,i:number)=><label key={i}>{x.bagId??"Loose"} · {x.skuId} remaining after all sales
     <input required type="number" min="0" max={x.remaining} name={"line"+i}/></label>)}
   {lines.map((x:any,i:number)=>x.bagId&&!x.opened&&lines.findIndex((y:any)=>y.bagId===x.bagId)===i&&
     <fieldset key={x.bagId}>
       <legend>Bag {x.bagId}</legend>
       <p>Leave both fields empty if the recovered sales opened this bag. Stop for inspection if the seal is damaged.</p>
       <label>Confirm intact bag ID<input name={"bag"+i} autoComplete="off"/></label>
       <label>Separate security seal, if issued<input name={"seal"+i} type="password" autoComplete="off"/></label>
     </fieldset>)}

   <Count pieces={pieces} set={setPieces}/>
   <label>Evidence reference and reason<input name="reason" required minLength={3} maxLength={300}/></label>
   <label><input type="checkbox" name="secured"/>Phone physically secured and offline billing stopped</label>
   <label><input type="checkbox" name="verified" required/>All receipts, cash, seals and loose copies accounted for</label>
   <button disabled={busy}>Submit for independent review</button>
 </form>;
}
export function StaffAccess({userId}:{userId:string}){
  const [reasons,changeReason]=useState<Record<string,string>>({});
  const escalated=(c:any)=>!!c.escalation&&!c.resolved;
  const [conflicts,setConflicts]=useState<any[]>([]);
  const [conflictQuery,searchConflicts]=useState("");
  const [scope,filter]=useState("ALL");
  const [notes,writeNote]=useState<Record<string,string>>({});
  const status=(c:any)=>c.resolved?"RESOLVED":c.invoiceId||c.state==="CLOSED"?"READY":"BLOCKED";
  const matches=conflicts.filter(c=>(scope==="ALL"||status(c)===scope||(scope==="ESCALATED"&&escalated(c)))&&
    [c.userId,c.locationId,c.id,c.grantId,c.shiftId,c.code,c.invoiceId,c.intent,c.reviewer,c.escalation?.maker]
      .some(value=>value && String(value).toLowerCase().includes(conflictQuery.trim().toLowerCase())));
  const blocked=conflicts.filter(c=>status(c)==="BLOCKED").length;
  const ready=conflicts.filter(c=>status(c)==="READY").length;
  const [verified,setVerified]=useState('');
  const [staff,setStaff]=useState<any[]>([]),[leases,setLeases]=useState<any[]>([]);
  const {busy,run,alert}=useTask();
  async function refresh(){
    const [s,g]=await Promise.all([call("staffAccess"),call("offlineReview")]);
    setStaff(s.items);setLeases(g.items);setConflicts(g.conflicts);
  }
  useEffect(()=>{run(refresh)},[]);
  return <section className="stack">
    <h2>Staff access</h2>
    <form className="box" onSubmit={e=>{
      e.preventDefault();const form=e.currentTarget;
      const otp=new FormData(form).get("otp");form.reset();
      run(async()=>{await call("stepUp",{body:{otp}});setVerified(new Date().toLocaleTimeString())});
    }}>
      <label>Fresh authenticator code for privileged actions<input required name="otp" pattern="[0-9]{6}" autoComplete="one-time-code" inputMode="numeric"/></label>
      <button disabled={busy}>Verify administrator session</button>
      {verified && <p role="status">Verified at {verified} for five minutes.</p>}
    </form>
    {alert}
    <form className="box" onSubmit={event=>{
      event.preventDefault();
      const form=event.currentTarget,body=Object.fromEntries(new FormData(form));
      if(!confirm("Invite "+body.userId+" as "+body.role+" at "+body.locationId+"?"))return;
      run(async()=>{await call("inviteStaff",{body});form.reset();await refresh()});
    }}>
      <label>Staff ID<input name="userId" required/></label>
      <label>Verified work email<input name="email" type="email" required/></label>
      <label>Assigned location<input name="locationId" required/></label>
      <label>Role<select name="role">{["CASHIER","REVIEWER","PACKER","WAREHOUSE","MANAGER","ADMIN"].map(r=><option key={r}>{r}</option>)}</select></label>
      <button disabled={busy}>Queue invitation</button>
    </form>
    <button disabled={busy} onClick={()=>run(refresh)}>Refresh access and allocations</button>
    {staff.map(s=><div className="box" key={s.id}>
      <strong>{s.userId} · {s.role} · {s.locationId}</strong>
      <p>{s.status}{s.paired?" · Paired":""} · {s.id}</p>
      {!["DISABLED","REVOKED"].includes(s.status) && (s.status==="USED"?["REVOKE"]:["REVOKE","RESEND"]).map(action=>
        <button disabled={busy} key={action} onClick={()=>{
          const reason=prompt(action+" for "+s.userId+". Enter a reason. Revocation of active access also quarantines outstanding offline stock.");
          if(reason)run(async()=>{await call("manageStaff",{id:s.id,body:{action,reason}});await refresh()});
        }}>{action==="REVOKE"?"Revoke access":"Invalidate and requeue"}</button>)}
    </div>)}
    <h2>Offline conflicts ({conflicts.filter(c=>!c.resolved).length} open)</h2>
    <button disabled={busy} onClick={()=>run(refresh)}>Refresh allocations and conflicts</button>
    <div className="stack">
      <label>Conflict stage<select value={scope} disabled={busy} onChange={e=>filter(e.target.value)}>
        <option value="ALL">All conflicts</option>
        <option value="ESCALATED">Escalated and open ({conflicts.filter(escalated).length})</option>
        <option value="BLOCKED">Awaiting receipt or recovery</option>
        <option value="READY">Ready for reconciliation</option>
        <option value="RESOLVED">Resolved in the last 30 days</option>
      </select></label>
      <label>Find offline conflict<input type="search" value={conflictQuery} disabled={busy} onChange={e=>searchConflicts(e.target.value)}
        placeholder="Staff, location, drawer, allocation, code, intent or invoice"/></label>
      <small role="status">{blocked} awaiting receipt or recovery · {ready} ready for reconciliation · {matches.length} shown</small>
      {(scope!=="ALL"||conflictQuery)&&<button type="button" onClick={()=>{filter("ALL");searchConflicts("")}}>Clear conflict filters</button>}
    </div>
    {matches.map(c=><details key={c.id} className="box">
      <summary>{c.resolved?"Resolved":escalated(c)?"Open · Escalated":"Open"} · {c.userId} · {c.locationId} · {c.code} · {stamp(c.observed)}</summary>
      <p>{c.operation} · Allocation {c.grantId} · {c.state}</p>
      <p>Conflict {c.id}</p>
      <p>Drawer {c.shiftId}</p>
      <p>Reported sequence {c.sequence} · Server expects {c.nextSequence}</p>
      {c.intent && <p>Sale intent {c.intent}</p>}
      {c.invoiceId && <p>Matching posted invoice {c.invoiceId}</p>}
      {c.escalation?<p>Escalated by {c.escalation.maker} · {stamp(c.escalation.raised)} · {c.escalation.reason}</p>:
        !c.resolved&&<form onSubmit={e=>{
          e.preventDefault();
          run(async()=>{
            await call("escalateOffline",{id:c.id,body:{reason:reasons[c.id]}});
            changeReason(old=>{const copy={...old};delete copy[c.id];return copy});
            await refresh();
          });
        }}>
          <label>Reason for escalation<input minLength={8} maxLength={150} required value={reasons[c.id]??""}
            onChange={e=>{const text=e.target.value;changeReason(old=>({...old,[c.id]:text}))}}/></label>
          <small>Another administrator must reconcile this conflict. Leave out payment secrets and personal details.</small>
          <button disabled={busy}>Escalate for independent review</button>
        </form>}
      {c.resolved ? <p>{stamp(c.resolved)} · {c.reviewer} · {c.reason}</p> :
        c.invoiceId || c.state==="CLOSED" ? c.escalation?.maker===userId?<p>Awaiting reconciliation by another administrator.</p>:<form onSubmit={event=>{
          event.preventDefault();
          const reason=new FormData(event.currentTarget).get("reason");
          run(async()=>{await call("resolveOffline",{id:c.id,body:{reason}});writeNote(previous=>{const copy={...previous};delete copy[c.id];return copy});await refresh()});
        }}>
          <label>How were the receipt, cash and stock reconciled?<input required name="reason" minLength={8} maxLength={150} value={notes[c.id]??""} onChange={e=>{const value=e.target.value;writeNote(n=>({...n,[c.id]:value}))}}/></label>
          <button disabled={busy}>Record resolution</button>
        </form> : <p>Verify the original receipt and retry on the paired device. For a lost device, complete supervised recovery first.</p>}
    </details>)}
    <h2>Outstanding offline stock</h2>
    {!leases.length && <p>No outstanding allocations.</p>}
    {leases.map(g=><div className="box" key={g.id}>
      <strong>{g.userId} · {g.locationId} · {g.lines ? g.lines.length+' allocation lines' : g.skuId}</strong>
      {g.lines?.map((x:any,i:number)=><p key={i}>{x.bagId ? x.bagId+(x.opened?' opened':' sealed') : 'Loose'} · {x.skuId} · {x.remaining} of {x.quantity}</p>)}
      <p>{g.state} · {g.remaining} units still reserved · next receipt {g.nextSequence}</p>
      <p>{Date.parse(g.expiresAt)<Date.now()?"Expired":"Expires"} {stamp(g.expiresAt)} · {g.id}</p>
      {g.state==="QUARANTINED" && <Recovery grant={g} run={run} busy={busy} refresh={refresh}/>}
    </div>)}
  </section>;
}
