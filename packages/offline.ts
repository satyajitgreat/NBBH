import {priceCounter, priceSet, type CounterRule} from "./discount.ts";
import {canSettleCash, cashGuidance} from "./cash.ts";
export type AllocationLine={
  // The first line carries the allocation snapshot, including after its
  // quantity reaches zero. Missing on leases issued before pricing v2.
  pricing?: { version: 2; counter: CounterRule | null };
  skuId:string;title:string;pricePaise:number;quantity:number;remaining:number;
  bagId?:string;recipeId?:string;edition?:string;recipeVersion?:number;opened?:boolean;ruleId?:string|null;rateBps?:number;
};
function validPricing(lines: AllocationLine[]) {
  if (lines.some((line, i) => i > 0 && line.pricing !== undefined)) return false;
  const pricing = lines[0]?.pricing;
  if (pricing === undefined) return true;
  if (pricing?.version !== 2) return false;
  const rule = pricing.counter;
  return rule === null || (!!rule && typeof rule.id === "string" && !!rule.id.trim() &&
    Number.isSafeInteger(rule.minimumPaise) && rule.minimumPaise >= 0 && rule.minimumPaise <= 1e12 &&
    Number.isSafeInteger(rule.value) && rule.value > 0 &&
    ((rule.kind === "PERCENT" && rule.value <= 5000) ||
      (rule.kind === "AMOUNT" && rule.value <= 1e12)));
}

// Quantities use the immutable order of the allocation, including zeroes.
// Opening a bag retires its identity. Its unused components remain device-owned.
export function basket(lines:AllocationLine[], quantities:number[]) {
  if(!Array.isArray(quantities)||quantities.length!==lines.length ||
    quantities.some((q,i)=>!Number.isInteger(q)||q<0||q>lines[i].remaining))
    throw Error("Check each allocated quantity.");
  if (!validPricing(lines)) throw Error("Check the reserved discount before collecting cash.");
  const rule = lines[0]?.pricing?.counter;
  let counterDiscount: ReturnType<typeof priceCounter> | undefined;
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
    } else if (rule) {
      // One loose subtotal, including leftovers from previously opened bags.
      counterDiscount = priceCounter(items, rule);
      totalPaise += counterDiscount.netPaise;
    } else totalPaise+=items.reduce((n,x)=>n+x.quantity*x.pricePaise,0);
    groups.push(group);
  }
  return {groups,totalPaise,quantity,next,opening,counterDiscount};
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
  const next = replayCash(book, selection, tenderPaise, now, intent);
  // New handovers always use countable cash, even on an older lease.
  if (!canSettleCash(next.latest!.totalPaise, tenderPaise)) throw Error(cashGuidance);
  return next;
}

// Recovery must still accept existing receipts issued under the old cash rules.
export function replayCash(book:Ledger, selection:number|number[], tenderPaise:number, now:number, intent:string):Ledger {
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
  if (g.lines?.[0]?.pricing && !canSettleCash(totalPaise, tenderPaise)) throw Error(cashGuidance);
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

// A network acknowledgement also needs the final invoice and the actual
// contents of the sale. The current grant already reflects later offline sales.
export function confirmOfflineReceipt(book:Ledger, result:any):Ledger {
  const entry=book.pending[0], g=book.grant;
  const mismatch=()=>Error("Receipt mismatch. Keep the queue for review.");
  if(!entry || result?.fulfilmentStatus!=="FULFILLED" ||
      ![result.invoiceId,result.invoiceNumber,result.receiptId].every(x=>typeof x==="string" && x.trim()) ||
      result.changePaise!==entry.tenderPaise-entry.totalPaise || !Array.isArray(result.groups) ||
      !validQueue(book)) throw mismatch();
  // Restore the opening balance at the head of the pending suffix, including
  // sealed sets which may have been broken by this very sale.
  const lines:AllocationLine[]=g.lines?.map((x,i)=>({...x,
    remaining:book.pending.reduce((n,e)=>n+e.quantities![i],x.remaining)})) ??
    [{skuId:g.skuId,title:g.title,pricePaise:g.pricePaise,quantity:g.quantity,
      remaining:book.pending.reduce((n,e)=>n+e.quantity,g.remaining)}];
  const broken=new Set(lines.filter(x=>x.bagId && x.remaining<x.quantity).map(x=>x.bagId));
  for(const line of lines) if(line.bagId) line.opened=broken.has(line.bagId);
  const sale=basket(lines,entry.quantities??[entry.quantity]);
  if(sale.groups.length!==result.groups.length || sale.totalPaise!==entry.totalPaise) throw mismatch();
  // A receipt for the same amount under another rule is not this sale.
  if (sale.counterDiscount) {
    if (Object.entries(sale.counterDiscount).some(([key, value]) =>
        result.counterDiscount?.[key] !== value)) throw mismatch();
  } else if (result.counterDiscount !== undefined) throw mismatch();
  for(const [i,expected] of sale.groups.entries()) {
    const actual=result.groups[i];
    if(actual?.groupId!==expected.groupId || actual.bagId!==expected.bagId ||
        actual.recipeId!==expected.recipeId || !Array.isArray(actual.items) ||
        actual.items.length!==expected.items.length) throw mismatch();
    for(const [j,item] of expected.items.entries()) {
      const row=actual.items[j];
      if(["skuId","title","edition","recipeVersion","quantity","disposition","pricePaise",
          "discountPaise","netPaise"].some(key=>item[key]!==row?.[key])) throw mismatch();
    }
  }
  return acknowledge(book,result);
}

export function confirmOfflineReturn(book:Ledger, reply:{id:string;status:string}):Ledger {
  if(!book.closing || book.closing==="CLOSED" || book.pending.length || book.claims?.length ||
      reply?.id!==book.grant.id || reply.status!=="CLOSED")
    throw Error("Stock return not confirmed. Keep the original counts and retry the same return.");
  return {...book,returnedBags:undefined,grant:{...book.grant,state:"CLOSED",remaining:0},closing:"CLOSED"};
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
    if(!validPricing(g.lines) || g.lines.some(x=>!units(x.quantity)||!x.quantity||!units(x.remaining)||x.remaining>x.quantity||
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
      if (lines[0]?.pricing && !canSettleCash(sale.totalPaise, e.tenderPaise)) return false;
      if(sale.quantity!==e.quantity||sale.totalPaise!==e.totalPaise)return false;
    }else if(e.quantities!==undefined||e.totalPaise!==e.quantity*g.pricePaise)return false;
  }
  const acknowledged=g.nextSequence-1-pending.length;
  return acknowledged ? remaining<=g.quantity-acknowledged : remaining===g.quantity;
}
// Reapply only commands the server has not acknowledged. Never restore spent stock.
const lineSnapshot=(xs?:AllocationLine[])=>JSON.stringify(xs?.map(x=>[x.skuId,x.title,x.quantity,x.remaining,x.pricePaise,
  x.bagId,x.opened,x.recipeId,x.edition,x.recipeVersion,x.ruleId,x.rateBps,x.pricing?.version,
  x.pricing?.counter?.id,x.pricing?.counter?.kind,x.pricing?.counter?.value,x.pricing?.counter?.minimumPaise]));
const entrySnapshot=(x:CashEntry)=>JSON.stringify([x.sequence,x.shiftId,x.saleIntentId,x.soldAt,x.quantity,
  x.quantities,x.totalPaise,x.tenderPaise,x.handoverConfirmed]);

// A server snapshot can already include receipts whose replies never arrived.
// Check all the local evidence, including that prefix, on a scratch allocation.
// Never replace the real queue or replenish the actual stock during replay.
export function validCashLedger(book:Ledger, now=Infinity, remote?:Grant):boolean {
  try {
    const {grant:g,pending,latest}=book;
    if(!Array.isArray(pending) || !Number.isSafeInteger(g.quantity) || g.quantity<1 || g.quantity>100 ||
       !Number.isSafeInteger(g.nextSequence) || !Number.isSafeInteger(g.remaining) || g.remaining<0 ||
       !(Date.parse(g.issuedAt)<Date.parse(g.expiresAt)) || pending.length>g.quantity) return false;
    if(pending.length && (!latest || entrySnapshot(latest)!==entrySnapshot(pending[pending.length-1]))) return false;
    const entries=pending.length ? pending : latest ? [latest] : [];
    const nextSequence=g.nextSequence-entries.length;
    const remaining=entries.reduce((n,x)=>n+x.quantity,g.remaining);
    if(nextSequence<1 || !Number.isSafeInteger(remaining) || remaining>g.quantity-(nextSequence-1) ||
        (nextSequence===1 && remaining!==g.quantity)) return false;

    let lines:AllocationLine[]|undefined;
    if(g.lines){
      if(!Array.isArray(g.lines) || !validPricing(g.lines) || g.lines.length>g.quantity ||
          g.lines.reduce((n,x)=>n+x.quantity,0)!==g.quantity ||
          g.lines.reduce((n,x)=>n+x.remaining,0)!==g.remaining) return false;
      const opened=new Set<string>();
      lines=g.lines.map((x,i)=>{
        const before=entries.reduce((n,e)=>n+e.quantities![i],x.remaining);
        if(!Number.isSafeInteger(x.quantity) || x.quantity<1 || !Number.isSafeInteger(x.remaining) ||
            x.remaining<0 || !Number.isSafeInteger(before) || before>x.quantity ||
            !Number.isSafeInteger(x.pricePaise) || x.pricePaise<=0) throw Error("Invalid allocation line");
        if(x.bagId && before<x.quantity) opened.add(x.bagId);
        return {...x,remaining:before};
      });
      // Once any copy left a bag, all its remaining titles were loose.
      for(const x of lines) if(x.bagId) x.opened=opened.has(x.bagId);
    } else if(!Number.isSafeInteger(g.pricePaise) || g.pricePaise<=0) return false;

    let replay:Ledger={grant:{...g,state:"OPEN",nextSequence,remaining,lines},pending:[]};
    const matches=(at:Grant)=>replay.grant.nextSequence===at.nextSequence &&
      replay.grant.remaining===at.remaining && lineSnapshot(replay.grant.lines)===lineSnapshot(at.lines);
    if(remote && (remote.nextSequence<g.nextSequence-pending.length || remote.nextSequence>g.nextSequence ||
       !Number.isSafeInteger(remote.nextSequence))) return false;
    const intents=new Set<string>();
    for(const e of entries){
      if(remote?.nextSequence===replay.grant.nextSequence && !matches(remote)) return false;
      if(typeof e.saleIntentId!=="string" || !e.saleIntentId.trim() || intents.has(e.saleIntentId) ||
          !(Date.parse(e.soldAt)<=now) || (g.lines ? !Array.isArray(e.quantities) : e.quantities!==undefined)) return false;
      intents.add(e.saleIntentId);
      replay=replayCash(replay,e.quantities??e.quantity,e.tenderPaise,Date.parse(e.soldAt),e.saleIntentId);
      if(entrySnapshot(replay.latest!)!==entrySnapshot(e)) return false;
    }
    return matches(g) && (!remote || remote.nextSequence!==g.nextSequence || matches(remote));
  } catch { return false }
}
function consistent(book:Ledger,remote:Grant){
  const local=book.grant;
  return remote.shiftId===local.shiftId && remote.deviceId===local.deviceId &&
    remote.locationId===local.locationId && remote.expiresAt===local.expiresAt &&
    remote.issuedAt===local.issuedAt && remote.title===local.title &&
    remote.quantity===local.quantity && remote.pricePaise===local.pricePaise &&
    remote.skuId===local.skuId && validQueue(book) && validPaymentReports(book) && validCashLedger(book,Infinity,remote);
}
// Only an explicit null from the current-allocation endpoint means that
// nothing is outstanding. A truncated response cannot close a local return.
export function allocationStatus(reply: {grant:Grant|null}): Grant|null {
  const g = reply?.grant;
  if (g === null) return null;
  const label = (s: unknown) => typeof s === "string" && !!s.trim();
  if (!g || ![g.id, g.deviceId, g.shiftId, g.locationId, g.skuId, g.title].every(label) ||
      g.id === "." || g.id === ".." || !["OPEN", "QUARANTINED"].includes(g.state) ||
      (g.lines !== undefined && !Array.isArray(g.lines)) ||
      typeof g.issuedAt !== "string" || typeof g.expiresAt !== "string" ||
      !Number.isSafeInteger(g.pricePaise) || g.pricePaise < 0 ||
      !validCashLedger({grant:g, pending:[]}) ||
      g.lines?.some(x => !label(x.skuId) || !label(x.title) ||
        (x.bagId !== undefined && (!label(x.bagId) || !label(x.recipeId))) ||
        (x.rateBps !== undefined && (!Number.isInteger(x.rateBps) || x.rateBps < 0 || x.rateBps >= 10000))))
    throw Object.assign(Error("Allocation status unconfirmed. Preserve the stock and retry."), {
      code: "UNCONFIRMED_ALLOCATION",
    });
  return g;
}

export function matchesReservation(
  request: {shiftId:string; loose:{skuId:string;quantity:number}[]; bagIds:string[]},
  issued: Grant, current: Grant,
) {
  if (!issued.lines || !current.lines || issued.shiftId !== request.shiftId ||
      issued.id !== current.id || issued.deviceId !== current.deviceId ||
      issued.shiftId !== current.shiftId || issued.locationId !== current.locationId ||
      issued.issuedAt !== current.issuedAt || issued.expiresAt !== current.expiresAt ||
      issued.nextSequence !== 1 || issued.remaining !== issued.quantity) return false;
  const loose = issued.lines.filter(x => !x.bagId);
  const bags = new Set(issued.lines.flatMap(x => x.bagId ? [x.bagId] : []));
  if (loose.length !== request.loose.length || bags.size !== request.bagIds.length ||
      !request.bagIds.every(id => bags.has(id)) ||
      !request.loose.every((x,i) => x.skuId === loose[i].skuId && x.quantity === loose[i].quantity))
    return false;
  // A replay can have a newer balance and opened bags. Freeze identity,
  // contents, editions and prices in the original allocation order.
  const contents = (lines: AllocationLine[]) => lineSnapshot(lines.map(x => ({
    ...x, remaining: x.quantity, opened: undefined,
  })));
  return contents(issued.lines) === contents(current.lines);
}

// Events invalidate the snapshot. Never apply a delta to local balances:
// replayed events and lost sale acknowledgements can describe the same sale.
export async function reconnectLedger(book:Ledger|null,
  readPage:(cursor?:string)=>Promise<{nextCursor:string|null;resetRequired:boolean;items:unknown[]}>,
  snapshot:()=>Promise<{grant:Grant|null}>):Promise<Ledger|null>{
  const page=await readPage(book?.eventCursor);
  const next=refreshAllocation(book,allocationStatus(await snapshot()));
  return next ? {...next,eventCursor:page.nextCursor??undefined} : null;
}
export function refreshAllocation(book:Ledger|null, remote:Grant|null): Ledger|null {
  if(book?.claims?.length && (!remote||remote.id!==book.grant.id))return {...book,grant:{...book.grant,state:"QUARANTINED"}};
  if(book?.pending.length) {
    if(!remote || remote.id!==book.grant.id || remote.shiftId!==book.grant.shiftId ||
      remote.deviceId!==book.grant.deviceId || remote.state!=="OPEN" ||
      !consistent(book,remote))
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
     !validQueue(book,cursor.time) || !validCashLedger(book,cursor.time) || !validPaymentReports(book,now))
    throw Error("Device or queue mismatch. Preserve this phone for review.");
  if(g.state!=="OPEN" || book.closing || !(now<Date.parse(g.expiresAt)))
    return {...book,grant:{...g,state:"QUARANTINED"}};
  return book;
}

export function queueClaim(book:Ledger,reference:string,amountPaise:number,now:number,claimId:string):Ledger{
 const g=book.grant,claims=book.claims??[];
 if(book.closing||g.state!=="OPEN"||!(now>=Date.parse(g.issuedAt)&&now<Date.parse(g.expiresAt)))throw Error("Active allocation required.");
 if(!/^\d{12}$/.test(reference)||!Number.isSafeInteger(amountPaise)||amountPaise<=0||amountPaise>1e12)throw Error("Enter the 12-digit transaction number and claimed amount.");
 if(typeof claimId!=="string" || !claimId.trim())throw Error("Payment reference required.");
 if(claims.some(c=>c.claimId.toLowerCase()===claimId.toLowerCase()||c.reference===reference))throw Error("Payment already queued.");
 if(claims.length>=50)throw Error("Upload pending payment reports first.");
 return {...book,claims:[...claims,{reference,claimId,observed:new Date(now).toISOString(),amountPaise,shiftId:g.shiftId,noHandover:true}]};
}
// Unverified reports are evidence only. A report can still be uploaded after
// the allocation pauses, but its original observation must fall in the lease.
export function validPaymentReports(book: Ledger, now = Infinity) {
  if (book.claims === undefined) return true;
  if (!Array.isArray(book.claims) || book.claims.length > 50) return false;
  let replay: Ledger = {grant: {...book.grant, state: "OPEN"}, pending: []};
  try {
    for (const report of book.claims) {
      const at = Date.parse(report.observed);
      if (report.noHandover !== true || report.shiftId !== book.grant.shiftId ||
          typeof report.reference !== "string" || typeof report.claimId !== "string" ||
          !report.claimId.trim() || !(at <= now) || new Date(at).toISOString() !== report.observed)
        return false;
      replay = queueClaim(replay, report.reference, report.amountPaise, at, report.claimId);
    }
    return true;
  } catch { return false; }
}
export function acknowledgeClaim(book:Ledger,reply:{id:string;state:string}):Ledger{
 const first=book.claims?.[0];
 if(!first||first.claimId!==reply.id||reply.state!=="UNVERIFIED")throw Error("Report acknowledgement mismatch. Keep the queue.");
 return {...book,claims:book.claims!.slice(1)};
}
