import {type DB,check,uuid} from "./core.js";
import {claimProjection,replacement,replacementOps,reserveDispatch} from "./publisher.js";
export const inspectionOps=new Set(["inspectionCases","isolateStock","decideInspection","dispatchReturn","receiveRejected","verifyCredit",...replacementOps]);
// The caller resolves custody from its locked record. Clients cannot select a stock bin.
export async function openInspection(db:DB,a:any,id:string,reference:string,sku:string,quantity:number,origin:string,reason:string,bin:string){
  const product=await db.one("select cost from products where sku=$1 for share",sku);
  check(product&&Number(product.cost)>0&&Number.isSafeInteger(Number(product.cost)*quantity),"COST_REQUIRED",422);
  await db.all(`insert into inspection_cases(id,reference,loc,sku,quantity,cost,origin,reported_by,reason)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,id,reference,a.loc,sku,quantity,product.cost,origin,a.uid,reason);
  await db.move(bin,sku,-quantity,0,"ISOLATE:"+id);
  await db.move("inspection:"+id,sku,quantity,0,"ISOLATE:"+id);
}
export async function inspection(db:DB,op:string,a:any,b:any,id:string,v:number,adjustment?:string){
  const {one,all,move,post}=db,admin=a.role==="ADMIN";
  const projection=`(select request from counter_inspections x where x.inspection=c.id) "returnId",
    (select condition from counter_inspections x where x.inspection=c.id) "returnCondition",id,reference,loc,sku "skuId",quantity,origin,reported_by "reportedBy",reason,
    state,version,reviewer,outcome,purchase_reference "purchaseReference",publisher,
    dispatch_reference "dispatchReference",rejected,returned,disposed,outstanding,parcels,rejection_reference "rejectionReference",return_receipt "returnReceipt",created,
    ${claimProjection(admin?"true":"false")} claim`+(admin?`,certificates,credited,history,decision,credit_reference "creditReference",
    verified_by "verifiedBy",(cost*quantity)::float8 "valuePaise"`:"");
  if(op==="inspectionCases")return {pending:await all(`select request,invoice,loc,sku,remaining,received from counter_pending where remaining>0 and ($1 or loc=$2) order by received`,admin,a.loc),items:await all(`select ${projection} from (
      select s.*,row_number() over (order by created desc,id) as recency
      from inspection_status s where $1 or loc=$2
    ) c where recency<=200 or state in ('INSPECTION','DISPATCHED','RETURN_APPROVED','RETURN_DUE','REPLACEMENT_REVIEW','REPLACEMENT_REJECTED')
    order by (state in ('INSPECTION','DISPATCHED','RETURN_APPROVED','RETURN_DUE','REPLACEMENT_REVIEW','REPLACEMENT_REJECTED')) desc,recency`,admin,a.loc)};
  const ref=b.reference?.toUpperCase();
  if(op==="isolateStock"){
    id=uuid();
    if(b.origin==="CUSTOMER_RETURN"){
      const pool=await one("select units-held free from stock where loc=$1 and sku=$2 for update",a.loc+"#inspection",b.skuId);
      if(b.returnId){
        const intake=await one("select * from counter_pending where request=$1 and loc=$2 and sku=$3",b.returnId,a.loc,b.skuId);
        check(intake&&intake.remaining>=b.quantity&&b.condition,"CHECK_RETURN_SOURCE",422);
      }else{
        const held=await one("select coalesce(sum(remaining),0) n from counter_pending where loc=$1 and sku=$2",a.loc,b.skuId);
        check(!b.condition&&(!Number(held.n)||pool?.free-Number(held.n)>=b.quantity),"RETURN_SOURCE_REQUIRED",422);
      }
    }else check(!b.returnId&&!b.condition,"CHECK_RETURN_SOURCE",422);
    await openInspection(db,a,id,ref,b.skuId,b.quantity,b.origin,b.reason,b.origin==="LOOSE"?a.loc:a.loc+"#inspection");
    if(b.returnId)await all("insert into counter_inspections(inspection,request,condition) values($1,$2,$3)",id,b.returnId,b.condition);
  }else{
    check(await one("select id from inspection_cases where id=$1 and ($2 or loc=$3) for update",id,admin,a.loc),"FORBIDDEN",403);
    const c=await one("select * from inspection_status where id=$1",id);
    check(c.version===v,"STALE_VERSION",412);
    // Stock bins and journal sources use PostgreSQL's canonical UUID text.
    id=c.id;
    const value=c.quantity*Number(c.cost),bin="inspection:"+id,transit="publisher:"+id;
    if(replacementOps.has(op)){
      await replacement(db,op,a,b,c);
    }else if(op==="decideInspection"){
      check(c.state==="INSPECTION","REVIEW_REQUIRED");
      check(c.reported_by!==a.uid,"INDEPENDENT_REVIEW",403);
      const linked=await one("select condition from return_inspections where inspection=$1 union all select condition from counter_inspections where inspection=$1",id);
      if(linked)check(b.outcome==="RETURN"||(b.outcome==="RESTOCK")===(linked.condition==="GOOD"),"INSPECTION_CONDITION_MISMATCH",422);
      let purchase=null;
      if(b.outcome==="RETURN"){
        const p=await one(`select p.* from procurement h join procurement p on coalesce(p.parent_id,p.id)=h.id
          where h.reference=$1 and h.parent_id is null and p.sku=$2 and p.destination=$3 and p.matched_at is not null
          for update of p`,b.purchaseReference?.toUpperCase(),c.sku,c.loc);
        check(p&&p.valuation_cost===c.cost,"MATCHED_PURCHASE_REQUIRED");
        await one("select id from publishers where id=$1 for update",p.publisher);
        const used=await one("select coalesce(sum(quantity-returned-replaced),0)::int n from inspection_status where purchase_line=$1",p.id);
        check(used.n+c.quantity<=p.received,"EXCESS_RETURN");
        purchase=p.id;
      }else{
        await move(bin,c.sku,-c.quantity,0,"DECISION:"+id);
        if(b.outcome==="RESTOCK")await move(c.loc,c.sku,c.quantity,0,"DECISION:"+id);
        else await post(c.loc,"DECISION:"+id,"Damage","Inventory",value);
      }
      await all("insert into inspection_decisions(case_id,reviewer,outcome,purchase_line,reason) values($1,$2,$3,$4,$5)",id,a.uid,b.outcome,purchase,b.reason);
    }else if(op==="receiveRejected"){
      check(c.state==="RETURN_DUE","RETURN_NOT_DUE");
      check(b.quantity<=c.outstanding,"CHECK_RETURN_QUANTITY",422);
      await one("select id from publishers where id=$1 for update",c.publisher);
      const next=uuid();
      await all(`insert into inspection_cases(id,reference,loc,sku,quantity,cost,origin,reported_by,reason)
        values($1,$2,$3,$4,$5,$6,'PUBLISHER_RETURN',$7,$8)`,next,ref,c.loc,c.sku,b.quantity,c.cost,a.uid,b.reason);
      await all("insert into rejection_receipts(case_id,inspection) values($1,$2)",id,next);
      await move(transit,c.sku,-b.quantity,0,"REJECTED:"+next);
      await move("inspection:"+next,c.sku,b.quantity,0,"REJECTED:"+next);
    }else if(op==="dispatchReturn"){
      check(c.state==="RETURN_APPROVED","RETURN_NOT_APPROVED");
      await reserveDispatch(db,ref);
      await all("insert into publisher_dispatches(case_id,reference,sender) values($1,$2,$3)",id,ref,a.uid);
      await move(bin,c.sku,-c.quantity,0,"SEND:"+id);
      await move(transit,c.sku,c.quantity,0,"SEND:"+id);
    }else{
      check(c.state==="DISPATCHED","DISPATCH_REQUIRED");
      check(c.reviewer!==a.uid&&c.sender!==a.uid&&c.reported_by!==a.uid,"INDEPENDENT_REVIEW",403);
      await one("select id from publishers where id=$1 for update",c.publisher);
      const units=b.quantity??(c.quantity-c.credited-c.replaced);
      check(units<=c.quantity-c.credited-c.replaced,"EXCESS_CREDIT");
      const amount=units*Number(c.cost),seq=(c.history?.length??0)+1;
      check(adjustment||amount===b.creditPaise,"CREDIT_MISMATCH");
      const source="CREDIT:"+id+(seq===1?"":":"+seq);
      await all("insert into publisher_credits(case_id,publisher,reference,amount,verified_by,reason,units,seq,adjustment) values($1,$2,$3,$4,$5,$6,$7,$8,$9)",id,c.publisher,ref,b.creditPaise,a.uid,b.reason,units,seq,adjustment);
      await move(transit,c.sku,-units,0,source);
      await post(c.loc,source,"Payable","Inventory",amount);
      const difference=b.creditPaise-amount;
      if(difference)await post(c.loc,source,difference>0?"Payable":"ReturnVariance",
        difference>0?"ReturnVariance":"Payable",Math.abs(difference));
    }
  }
  return one(`select ${projection} from inspection_status c where id=$1`,id);
}
