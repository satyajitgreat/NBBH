import {priceSet} from "./discount.ts";
export type AllocationLine={
  skuId:string;title:string;pricePaise:number;quantity:number;remaining:number;
  bagId?:string;recipeId?:string;edition?:string;recipeVersion?:number;opened?:boolean;ruleId?:string|null;rateBps?:number;
};
// Quantities use the immutable order of the allocation, including zeroes.
// Opening a bag retires its identity. Its unused components remain device-owned.
export function basket(lines:AllocationLine[], quantities:number[]) {
  if(!Array.isArray(quantities)||quantities.length!==lines.length ||
    quantities.some((q,i)=>!Number.isInteger(q)||q<0||q>lines[i].remaining))
    throw Error("Check each allocated quantity.");
  const quantity=quantities.reduce((a,b)=>a+b,0);
  if(!quantity) throw Error("Select at least one copy.");
  const opening=new Set(lines.filter((x,i)=>x.bagId&&!x.opened&&quantities[i]).map(x=>x.bagId!));
  const next=lines.map((x,i)=>({...x,remaining:x.remaining-quantities[i],
    ...(x.bagId && opening.has(x.bagId)?{opened:true}:{})}));
  const groups:any[]=[];
  let totalPaise=0;
  for(const bagId of [undefined,...opening]){
    const items:any[]=[];
    let info:AllocationLine|undefined;
    let full=true;
    lines.forEach((x,i)=>{
      if((x.opened?undefined:x.bagId)!==bagId) return;
      const q=quantities[i];
      if(q!==x.quantity) full=false;
      if(!q&&!bagId) return;
      info=x;
      items.push({skuId:x.skuId,title:x.title,...(x.edition?{edition:x.edition,recipeVersion:x.recipeVersion}:{}),pricePaise:x.pricePaise,available:x.remaining,
        quantity:q||x.quantity,disposition:q?"HAND_OVER":"EXCLUDE"});
    });
    if(!items.length) continue;
    const group:any={groupId:"offline-"+groups.length,items};
    if(bagId){
      const pricing=priceSet(items,full?info!.rateBps??0:0);
      group.bagId=bagId;group.recipeId=info!.recipeId;
      group.pricing={...pricing,eligible:full,ruleId:info!.ruleId??null};
      totalPaise+=pricing.netPaise;
    }else totalPaise+=items.reduce((n,x)=>n+x.quantity*x.pricePaise,0);
    groups.push(group);
  }
  return {groups,totalPaise,quantity,next,opening};
}
export type Grant = {
  lines?:AllocationLine[];
  id:string; deviceId:string; shiftId:string; locationId:string; title:string; skuId:string;
  pricePaise:number; issuedAt:string; expiresAt:string; state:string;
  quantity:number; remaining:number; nextSequence:number;
};
export type CashEntry = {
  quantities?:number[];
  sequence:number; saleIntentId:string; shiftId:string; soldAt:string;
  quantity:number; totalPaise:number; tenderPaise:number; handoverConfirmed:true;
};
export type PendingClaim={claimId:string;shiftId:string;reference:string;amountPaise:number;observed:string;noHandover:true};
export type Ledger = {
  claims?:PendingClaim[];
  eventCursor?:string; grant:Grant; pending:CashEntry[]; latest?:CashEntry; closing?:string;
  returnedBags?:{bagId:string;seal?:string;intact:true}[];
};
export function prepareCash(book:Ledger, selection:number|number[], tenderPaise:number, now:number, intent:string):Ledger {
  const g=book.grant;
  if(book.closing || g.state!=="OPEN" || !Number.isFinite(now) ||
      !(now>=Date.parse(g.issuedAt) && now<Date.parse(g.expiresAt)) ||
      (book.latest && now<Date.parse(book.latest.soldAt)))
    throw Error("Allocation unavailable or clock changed. Connect to review.");
  if(!intent||book.pending.some(x=>x.saleIntentId.toLowerCase()===intent.toLowerCase())||
      book.latest?.saleIntentId.toLowerCase()===intent.toLowerCase())
    throw Error("Receipt already recorded. Check the queue.");
  const cart=g.lines ? basket(g.lines,selection as number[]) : null;
  const quantity=cart?.quantity??(selection as number);
  if(!Number.isSafeInteger(quantity) || quantity<1 || quantity>g.remaining ||
      g.nextSequence>g.quantity) throw Error("Check remaining allocated units.");
  const totalPaise=cart?.totalPaise??g.pricePaise*quantity;
  if(!Number.isSafeInteger(totalPaise) || totalPaise<=0 || !Number.isSafeInteger(tenderPaise) ||
      tenderPaise<totalPaise || tenderPaise>1e12) throw Error("Check cash collected.");
  const entry:CashEntry={...(Array.isArray(selection)?{quantities:[...selection]}:{}),sequence:g.nextSequence,saleIntentId:intent,shiftId:g.shiftId,
    soldAt:new Date(now).toISOString(),quantity,totalPaise,tenderPaise,handoverConfirmed:true};
  return {...book,grant:{...g,...(cart?{lines:cart.next}:{}),nextSequence:g.nextSequence+1,remaining:g.remaining-quantity},
    latest:entry,pending:[...book.pending,entry]};
}
export function acknowledge(book:Ledger, result:{commandId:string;offlineNumber:string;totalPaise:number;paymentStatus:string}):Ledger {
  const entry=book.pending[0];
  if(!entry || result.commandId!==entry.saleIntentId || result.totalPaise!==entry.totalPaise ||
      result.offlineNumber!==book.grant.id+"-"+entry.sequence || result.paymentStatus!=="PAID")
    throw Error("Receipt mismatch. Keep the queue for review.");
  return {...book,pending:book.pending.slice(1)};
}

export function startReturn(book:Ledger,count:number|number[],key:string,observations:Ledger["returnedBags"]=[]):Ledger {
  if(book.claims?.length)throw Error("Upload the payment reports before returning stock.");
  if(book.pending.length || book.grant.state!=="OPEN" || book.closing==="CLOSED")
    throw Error("Sync all receipts before returning stock.");
  if(book.grant.lines ? !Array.isArray(count)||count.length!==book.grant.lines.length||book.grant.lines.some((x,i)=>count[i]!==x.remaining) : !Number.isSafeInteger(count) || count!==book.grant.remaining)
    throw Error("Count does not match the allocation. Keep copies aside for review.");
  if(book.closing) return book;
  const sealed = [...new Set(book.grant.lines?.filter(x=>x.bagId&&!x.opened).map(x=>x.bagId!))];
  if(sealed.length!==observations.length || sealed.some(id=>!observations.some(
    x=>x.intact && x.bagId===id && x.seal?.toUpperCase()!==id.toUpperCase())))
    throw Error("Check each intact bag ID and enter its separate security seal.");
  return {...book,closing:key,...(sealed.length?{returnedBags:observations}:{})};
}

// Rebuild the allocation immediately before the unsynced suffix. A lost
// acknowledgement can put the server past a damaged entry, so check even
// the entries that a remote replay would skip.
function validQueue(book:Ledger,through=Infinity){
  try{return verifyQueue(book,through)}catch{return false}
}
function verifyQueue(book:Ledger,through:number){
  const {grant:g,pending}=book;
  const issued=Date.parse(g.issuedAt),expires=Date.parse(g.expiresAt);
  const validTime=(at:number)=>at>=issued && at<expires && at<=through;
  const units=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=100;
  if(!(issued<expires)||!units(g.quantity)||!g.quantity||!units(g.remaining)||g.remaining>g.quantity||
     !Number.isInteger(g.nextSequence)||g.nextSequence<1||g.nextSequence>g.quantity-g.remaining+1||
     pending.length>=g.nextSequence)return false;
  if(g.lines){
    if(g.lines.some(x=>!units(x.quantity)||!x.quantity||!units(x.remaining)||x.remaining>x.quantity||
        !Number.isSafeInteger(x.pricePaise)||x.pricePaise<=0)||
       g.lines.reduce((n,x)=>n+x.quantity,0)!==g.quantity||
       g.lines.reduce((n,x)=>n+x.remaining,0)!==g.remaining)return false;
    const broken=new Set(g.lines.filter(x=>x.bagId&&x.remaining<x.quantity).map(x=>x.bagId));
    if(g.lines.some(x=>!!x.opened!==!!(x.bagId&&broken.has(x.bagId))))return false;
  }
  const latest=book.latest;
  if(latest&&(latest.sequence!==g.nextSequence-1||latest.shiftId!==g.shiftId||
      !validTime(Date.parse(latest.soldAt))))return false;
  const last=pending[pending.length-1];
  if(last&&(!latest||last.saleIntentId!==latest.saleIntentId||last.soldAt!==latest.soldAt||
      last.totalPaise!==latest.totalPaise||last.tenderPaise!==latest.tenderPaise||
      last.quantity!==latest.quantity||JSON.stringify(last.quantities)!==JSON.stringify(latest.quantities)))return false;
  let remaining=g.remaining,at=expires;
  const intents=new Set<string>();
  const lines=g.lines?.map(x=>({...x}));
  for(let i=pending.length-1;i>=0;i--){
    const e=pending[i],sold=Date.parse(e.soldAt);
    if(!validTime(sold)||sold>at||e.shiftId!==g.shiftId||e.handoverConfirmed!==true||
       e.sequence!==g.nextSequence-pending.length+i||!e.saleIntentId||intents.has(e.saleIntentId.toLowerCase())||
       !units(e.quantity)||!e.quantity||!Number.isSafeInteger(e.totalPaise)||e.totalPaise<=0||
       !Number.isSafeInteger(e.tenderPaise)||e.tenderPaise<e.totalPaise||e.tenderPaise>1e12)return false;
    intents.add(e.saleIntentId.toLowerCase());
    at=sold;
    remaining+=e.quantity;
    if(lines){
      const q=e.quantities;
      if(!Array.isArray(q)||q.length!==lines.length||q.some(n=>!units(n)))return false;
      for(const [j,x] of lines.entries())if((x.remaining+=q[j])>x.quantity)return false;
      const opened=new Set(lines.filter(x=>x.bagId&&x.remaining<x.quantity).map(x=>x.bagId));
      for(const x of lines)if(x.bagId)x.opened=opened.has(x.bagId);
      const sale=basket(lines,q);
      if(sale.quantity!==e.quantity||sale.totalPaise!==e.totalPaise)return false;
    }else if(e.quantities!==undefined||e.totalPaise!==e.quantity*g.pricePaise)return false;
  }
  const acknowledged=g.nextSequence-1-pending.length;
  return acknowledged ? remaining<=g.quantity-acknowledged : remaining===g.quantity;
}
// Reapply only commands the server has not acknowledged. Never restore spent stock.
function consistent(book:Ledger,remote:Grant){
  const local=book.grant;
  if(remote.issuedAt!==local.issuedAt || remote.shiftId!==local.shiftId || remote.deviceId!==local.deviceId ||
     remote.locationId!==local.locationId || remote.expiresAt!==local.expiresAt ||
     remote.quantity!==local.quantity || remote.pricePaise!==local.pricePaise || remote.skuId!==local.skuId) return false;
  let {remaining,lines,nextSequence}=remote;
  try{
    if(!validQueue(book))return false;
    for(const entry of book.pending){
      if(entry.sequence<remote.nextSequence) continue;
      if(entry.sequence!==nextSequence++) return false;
      remaining-=entry.quantity;
      if(lines) {
        const replay=basket(lines,entry.quantities!);
        if(replay.totalPaise!==entry.totalPaise || replay.quantity!==entry.quantity) return false;
        lines=replay.next;
      }
    }
  }catch{return false}
  const snapshot=(xs?:AllocationLine[])=>JSON.stringify(xs?.map(x=>[x.skuId,x.title,x.quantity,x.remaining,x.pricePaise,
    x.bagId,x.opened,x.recipeId,x.edition,x.recipeVersion,x.ruleId,x.rateBps]));
  return nextSequence===local.nextSequence && remaining===local.remaining && snapshot(lines)===snapshot(local.lines);
}
// Events invalidate the snapshot. Never apply a delta to local balances:
// replayed events and lost sale acknowledgements can describe the same sale.
export async function reconnectLedger(book:Ledger|null,
  readPage:(cursor?:string)=>Promise<{nextCursor:string|null;resetRequired:boolean;items:unknown[]}>,
  snapshot:()=>Promise<{grant:Grant|null}>):Promise<Ledger|null>{
  const page=await readPage(book?.eventCursor);
  const next=refreshAllocation(book,(await snapshot()).grant);
  return next ? {...next,eventCursor:page.nextCursor??undefined} : null;
}
export function refreshAllocation(book:Ledger|null, remote:Grant|null): Ledger|null {
  if(book?.claims?.length && (!remote||remote.id!==book.grant.id))return {...book,grant:{...book.grant,state:"QUARANTINED"}};
  if(book?.pending.length) {
    if(!remote || remote.id!==book.grant.id || remote.shiftId!==book.grant.shiftId ||
      remote.deviceId!==book.grant.deviceId || remote.state!=="OPEN" ||
      remote.nextSequence<book.pending[0].sequence || remote.nextSequence>book.grant.nextSequence || !consistent(book,remote))
      return {...book,grant:{...book.grant,state:"QUARANTINED"}};
    // A lost acknowledgement may put the server ahead of the local queue.
    // Never reset the locally spent quantity or reuse a receipt number.
    // A temporary local pause may be lifted only by a matching authenticated
    // server snapshot. Expiry still prevents new sales in prepareCash.
    return {...book,grant:{...book.grant,state:remote.state}};
  }
  if(!remote) return book ? {...book,returnedBags:undefined,grant:{...book.grant,state:"CLOSED",remaining:0},closing:"CLOSED"} : null;
  if(!book || remote.id!==book.grant.id) return {grant:remote,pending:[]};
  if(!consistent(book,remote))
    return {...book,grant:{...book.grant,state:"QUARANTINED"}};
  return {...book,grant:remote};
}

// A restart ticket grants no network session. Check it against the encrypted ledger
// and a separate device cursor before allowing more provisional sales.
export type RestartTicket={userId:string;base:string;deviceId:string;grantId:string;shiftId:string;locationId:string;expiresAt:string};
export function restartLedger(ticket:RestartTicket,base:string,user:string,book:Ledger,
 cursor:{id:string;sequence:number;time:number},now:number) {
  const g=book.grant;
  if(ticket.userId!==user || ticket.base!==base || ticket.deviceId!==g.deviceId ||
     ticket.grantId!==g.id || ticket.shiftId!==g.shiftId || ticket.locationId!==g.locationId ||
     ticket.expiresAt!==g.expiresAt || cursor.id!==g.id || cursor.sequence!==g.nextSequence ||
     !(cursor.time>=Date.parse(g.issuedAt) && now>=cursor.time) ||
     !validQueue(book,cursor.time))
    throw Error("Device or queue mismatch. Preserve this phone for review.");
  if(g.state!=="OPEN" || book.closing || !(now<Date.parse(g.expiresAt)))
    return {...book,grant:{...g,state:"QUARANTINED"}};
  return book;
}

export function queueClaim(book:Ledger,reference:string,amountPaise:number,now:number,claimId:string):Ledger{
 const g=book.grant,claims=book.claims??[];
 if(book.closing||g.state!=="OPEN"||!(now>=Date.parse(g.issuedAt)&&now<Date.parse(g.expiresAt)))throw Error("Active allocation required.");
 if(!/^\d{12}$/.test(reference)||!Number.isSafeInteger(amountPaise)||amountPaise<=0||amountPaise>1e12)throw Error("Enter the 12-digit transaction number and claimed amount.");
 if(claims.some(c=>c.claimId===claimId||c.reference===reference))throw Error("Payment already queued.");
 if(claims.length>=50)throw Error("Upload pending payment reports first.");
 return {...book,claims:[...claims,{reference,claimId,observed:new Date(now).toISOString(),amountPaise,shiftId:g.shiftId,noHandover:true}]};
}
export function acknowledgeClaim(book:Ledger,reply:{id:string;state:string}):Ledger{
 const first=book.claims?.[0];
 if(!first||first.claimId!==reply.id||reply.state!=="UNVERIFIED")throw Error("Report acknowledgement mismatch. Keep the queue.");
 return {...book,claims:book.claims!.slice(1)};
}
