import {clearHandovers,recordCount,validateCount} from "./custody.js";
import {costVariance,recordCosts} from "./costing.js";
import {commission} from "./accounting.js";
import {availableBag} from "./samples.js";
import { check, uuid, type DB } from "./core.js";

import {basket,type AllocationLine} from "../../packages/offline.js";
import {prepareCash,type Ledger} from "../../packages/offline.js";

async function recovery(db:DB,op:string,a:any,b:any,id:string) {
  const {one,all}=db;
  const deciding=op==="decideRecovery";
  const g=await one(`select g.* from offline_grants g join staff_identity i using(uid)
    where g.id=${deciding?"(select grant_id from recovery_requests where id=$1)":"$1"}
    and g.state='QUARANTINED' and i.revoked_at is not null for update of g`,id);
  check(g,"NOT_QUARANTINED");
  const pending=await one("select * from active_recoveries where grant_id=$1",g.id);
  if(deciding){
    check(pending && pending.id===id,"STALE_RECOVERY");
    check(pending.proposer!==a.uid,"INDEPENDENT_REVIEW",403);
    await all("insert into recovery_decisions(request,reviewer,approved,reason) values($1,$2,$3,$4)",id,a.uid,b.approve,b.reason);
    if(!b.approve) return {id,status:"DECLINED"};
  } else {
    check(!pending,"REVIEW_PENDING");

  }
  const e=deciding?pending.evidence:b;
  check(e.sequence===g.next_seq,"SEQUENCE_MISMATCH");
  check(e.deviceSecured || g.expires.getTime()<=Date.now(),"DEVICE_STILL_AUTHORIZED");
  const drawer=await one("select id from shifts where id=$1 and uid=$2 and loc=$3 and closed is null for update",g.shift,g.uid,g.loc);
  check(drawer,"SHIFT_CLOSED");
  check(!(await one(`select 1 from pending_pickup_refunds where paying_shift=$1 union all
    select 1 from return_drawers where refund_shift=$1 and approved is null and expires>now()`,g.shift)),"REFUND_UNDER_REVIEW");
  // Simulate against the frozen snapshot without changing the actual quarantine.
  let book:Ledger={grant:{...view(g),state:'OPEN'},pending:[]};
  await clearHandovers(db,g.shift);
  let cash=Number((await one("select refund_capacity($1,null,null) cash",g.shift)).cash);
  const seen=new Set();
  const last=await one("select max(sold_at) at from offline_sales where grant_id=$1",g.id);
  for(const entry of e.entries){
    check(entry.shiftId===g.shift && entry.sequence===book.grant.nextSequence &&
      !seen.has(entry.saleIntentId) && Date.parse(entry.soldAt)<=Date.now()+30000 &&
      (!last.at || Date.parse(entry.soldAt)>=last.at.getTime()),"INVALID_RECOVERY_RECEIPT");
    seen.add(entry.saleIntentId);
    check(!(await one("select 1 from invoices where intent=$1",entry.saleIntentId)),"ALREADY_POSTED");
    try{book=prepareCash(book,entry.quantities??entry.quantity,entry.tenderPaise,Date.parse(entry.soldAt),entry.saleIntentId)}
    catch{throw Object.assign(Error("INVALID_RECOVERY_RECEIPT"),{status:409,code:"INVALID_RECOVERY_RECEIPT"})}
    check(book.latest?.quantity===entry.quantity && book.latest?.totalPaise===entry.totalPaise,"CASH_MISMATCH");
    cash+=entry.totalPaise;
  }
  const counts=book.grant.lines?.map(x=>x.remaining)??[book.grant.remaining];
  check(counts.length===e.counts.length && counts.every((n,i)=>n===e.counts[i]),"COUNT_MISMATCH");
  check(cash===e.cashPaise,"CASH_MISMATCH");
  validateCount(e.pieces,e.cashPaise);
  if(!deciding){
    const request=uuid();
    await all("insert into recovery_requests(id,grant_id,proposer,evidence) values($1,$2,$3,$4)",request,g.id,a.uid,JSON.stringify(e));
    return {id:request,status:"REVIEW"};
  }
  // This temporary state is visible only inside the approving transaction.
  // The user's account stays disabled. Any failure restores the quarantine.
  const actor={uid:g.uid,loc:g.loc,shift:g.shift,device:g.device,paired:true};
  await all("update offline_grants set state='OPEN' where id=$1",g.id);
  for(const entry of e.entries)
    await offline(db,"syncOffline",actor,entry,g.id,entry.saleIntentId);
  await offline(db,"returnOffline",actor,{shiftId:g.shift,sequence:book.grant.nextSequence,
    counts,remaining:book.grant.remaining,countConfirmed:true},g.id,id);
  await recordCount(db,g.shift,pending.proposer,1,e.pieces,e.reason,cash);
  await all("update shifts set counted=$2,closed=clock_timestamp() where id=$1",g.shift,cash);
  return {id,status:"RECONCILED"};
}
function totals(lines:AllocationLine[]){
  const sums=new Map<string,number>();
  for(const x of lines) if(x.remaining) sums.set(x.skuId,(sums.get(x.skuId)??0)+x.remaining);
  return [...sums].sort(([a],[b])=>a.localeCompare(b));
}
function view(g:any) {
  return {...(g.lines?{lines:g.lines}:{}),id:g.id, skuId:g.sku, title:g.title, pricePaise:g.lines?0:Number(g.price),
    locationId:g.loc, deviceId:g.device, shiftId:g.shift, quantity:g.quantity,
    remaining:g.remaining, nextSequence:g.next_seq, issuedAt:g.issued.toISOString(),
    expiresAt:g.expires.toISOString(), state:g.state};
}
export async function offline(db:DB,op:string,a:any,b:any,id:string,key:string) {
  const {one,all,move,post}=db;
  if(op==="requestRecovery"||op==="decideRecovery")return recovery(db,op,a,b,id);
  if(op==="offlineReview") {
    const rows=await all("select g.*,case when r.id is not null then jsonb_build_object('id',r.id,'proposer',r.proposer,'evidence',r.evidence) end recovery from offline_grants g left join active_recoveries r on r.grant_id=g.id where g.state<>'CLOSED' order by expires");
    return {items:rows.map(g=>({...view(g),userId:g.uid,recovery:g.recovery}))};
  }
  check(a.shift && a.paired,"ENROLLED_SHIFT_REQUIRED",403);
  if(op==="offlineStatus") {
    const g=await one("select * from offline_grants where uid=$1 and device=$2 and state<>'CLOSED'",a.uid,a.device);
    return {grant:g?view(g):null};
  }
  check(a.shift===b.shiftId,"SHIFT_REQUIRED",403);
  if(op==="allocateOffline") {
    const grantId=uuid();
    const lines:AllocationLine[]=[];
    const add=async (skuId:string,quantity:number,extra:Partial<AllocationLine>={})=>{
      check(!lines.some(x=>x.bagId===extra.bagId && x.skuId===skuId),"DUPLICATE_ITEM",422);
      const p=await one("select title,price,cost from products where sku=$1 for share",skuId);
      check(p && p.cost!=null && Number(p.price)>0 && quantity>0,"INVALID_ITEM",422);
      lines.push({skuId,quantity,remaining:quantity,title:p.title,pricePaise:Number(p.price),...extra});
    };
    for(const x of b.loose??[b]) await add(x.skuId,x.quantity);
    for(const bagId of [...(b.bagIds??[])].sort()){
      const bag=await availableBag(db,bagId,a.loc);
      check(bag && bag.items.length,"BAG_CONFLICT");
      const rule=await one("select id,rate_bps from set_prices where recipe=$1 and exists(select from recipes where id=$1 and event=$2) and approved order by decided desc limit 1",bag.recipe,a.loc);
      for(const x of bag.items) await add(x.skuId,x.quantity,{bagId,recipeId:bag.recipe,opened:false,edition:x.edition,recipeVersion:x.recipeVersion,
        ruleId:rule?.id??null,rateBps:rule?.rate_bps??0});
    }
    const quantity=lines.reduce((n,x)=>n+x.quantity,0);
    check(quantity>0 && quantity<=100 && lines.reduce((n,x)=>n+x.quantity*x.pricePaise,0)<=1e12,"INVALID_ALLOCATION",422);
    for(const x of lines) await move(x.bagId?a.loc+"#"+x.bagId:a.loc,x.skuId,0,x.quantity,"lease:"+grantId);
    const first=lines[0];
    const g=await one(`insert into offline_grants(id,uid,device,shift,loc,sku,title,price,quantity,remaining,expires,lines)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,clock_timestamp()+interval '2 hours',$10) returning *`,
      grantId,a.uid,a.device,a.shift,a.loc,first.skuId,first.title,first.pricePaise,quantity,b.loose?JSON.stringify(lines):null);
    await all("insert into offline_costs select $1,sku,cost from products where sku=any($2)",grantId,lines.map(x=>x.skuId));
    return view(g);
  }
  const g=await one("select * from offline_grants where id=$1 for update",id);
  check(g && g.uid===a.uid && g.device===a.device && g.shift===a.shift && g.loc===a.loc,"FORBIDDEN",403);
  check(g.state==="OPEN","GRANT_BLOCKED");
  check(g.next_seq===b.sequence,"SEQUENCE_MISMATCH");
  if(op==="returnOffline") {
    check(g.remaining===b.remaining,"COUNT_MISMATCH");
    if(g.lines){
      const lines:AllocationLine[]=g.lines;
      check(b.counts?.length===lines.length && lines.every((x,i)=>x.remaining===b.counts[i]),"COUNT_MISMATCH");
      for(const x of lines) if(x.bagId&&!x.opened)
        await move(g.loc+"#"+x.bagId,x.skuId,0,-x.remaining,"return:"+id);
      for(const [sku,n] of totals(lines.filter(x=>!x.bagId||x.opened))) await move(g.loc,sku,0,-n,"return:"+id);
    }else if(g.remaining) await move(g.loc,g.sku,0,-g.remaining,"return:"+id);
    await all("update offline_grants set state='CLOSED',closed_at=now(),remaining=0 where id=$1",id);
    return {id,status:"CLOSED"};
  }
  const at=Date.parse(b.soldAt);
  const previous=await one("select sold_at from offline_sales where grant_id=$1 order by seq desc limit 1",id);
  check(at>=g.issued.getTime() && at<g.expires.getTime() && at<=Date.now()+30000 &&
    (!previous || at>=previous.sold_at.getTime()),"CLOCK_OR_LEASE_INVALID");
  check(g.remaining>=b.quantity && b.sequence<=g.quantity,"ALLOCATION_EXCEEDED");
  const lines:AllocationLine[]=g.lines??[{skuId:g.sku,title:g.title,pricePaise:Number(g.price),quantity:g.quantity,remaining:g.remaining}];
  check(g.lines?Array.isArray(b.quantities):!b.quantities,"INVALID_LINES",422);
  const quantities:number[]=b.quantities??[b.quantity];
  check(quantities.length===lines.length && lines.every((x,i)=>quantities[i]<=x.remaining) &&
    quantities.reduce((n,q)=>n+q,0)===b.quantity,"ALLOCATION_EXCEEDED");
  const {totalPaise,groups,opening,next}=basket(lines,quantities);
  check(totalPaise>0 && totalPaise===b.totalPaise && b.tenderPaise>=totalPaise,"CASH_MISMATCH",422);
  const invoiceId=uuid(),receiptId=uuid(),offlineNumber=id+"-"+b.sequence;
  await all("select pg_advisory_xact_lock(hashtextextended($1,1))",b.saleIntentId);
  for(const bagId of opening){
    check(await one("update bags set consumed=$3 where loc=$1 and id=$2 and consumed is null returning id",g.loc,bagId,invoiceId),"BAG_CONFLICT");
    for(const x of lines.filter(x=>x.bagId===bagId)){
      const source="unpack:"+id+":"+bagId;
      await move(g.loc+"#"+bagId,x.skuId,-x.quantity,-x.quantity,source);
      await move(g.loc,x.skuId,x.quantity,x.quantity,source);
    }
  }
  const historical:any[]=[];
  let cost=0,standard=0;
  for(const [sku,n] of totals(lines.map((x,i)=>({...x,remaining:quantities[i]})))){
    const p=await one("select cost from products where sku=$1 for share",sku);
    check(p?.cost!=null,"COST_MISSING");
    const snapshot=await one("select unit_cost from offline_costs where grant_id=$1 and sku=$2",g.id,sku);
    const unit=snapshot?.unit_cost??p.cost;
    historical.push({sku,units:n,cost:unit});
    cost+=Number(unit)*n;
    standard+=Number(p.cost)*n;
    await move(g.loc,sku,-n,-n,invoiceId);
  }
  check(Number.isSafeInteger(cost),"INVALID_COST");
  const invoice=await one("insert into invoices(id,intent,loc,uid,shift,total,items) values($1,$2,$3,$4,$5,$6,$7) returning number",
    invoiceId,b.saleIntentId,g.loc,a.uid,g.shift,totalPaise,JSON.stringify(groups));
  await all("insert into receipts(id,intent,loc,uid,shift,amount,tender) values($1,$2,$3,$4,$5,$6,$7)",receiptId,b.saleIntentId,g.loc,a.uid,g.shift,totalPaise,b.tenderPaise);
  await all("insert into receipt_tenders(receipt,seq,kind,amount) values($1,1,'CASH',$2)",receiptId,b.tenderPaise);
  await post(g.loc,invoiceId,"Cash","Sales",totalPaise);
  await recordCosts(db,invoiceId,invoiceId,historical,"OFFLINE");
  await costVariance(db,g.loc,invoiceId,cost-standard);
  await commission(db,g.loc,invoiceId,invoiceId,groups);
  await post(g.loc,invoiceId,"COGS","Inventory",cost);
  await all("insert into offline_sales(grant_id,seq,intent,invoice,sold_at,quantity,quantities) values($1,$2,$3,$4,$5,$6,$7)",id,b.sequence,b.saleIntentId,invoiceId,b.soldAt,b.quantity,g.lines?JSON.stringify(quantities):null);
  await all("update offline_grants set remaining=remaining-$2,next_seq=next_seq+1,lines=$3 where id=$1",id,b.quantity,g.lines?JSON.stringify(next):null);
  return {invoiceId,invoiceNumber:invoice.number,receiptId,offlineNumber,groups,paymentStatus:"PAID",
    fulfilmentStatus:"FULFILLED",totalPaise,changePaise:b.tenderPaise-totalPaise,commandId:key};
}
