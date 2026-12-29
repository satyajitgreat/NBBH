import {type DB,check,uuid} from "./core.js";
import {inspection} from "./inspection.js";
export const adjustmentOps=new Set(["amendPurchase","disposeClaim","rejectClaim","changeRate","supplierChanges","negotiateCredit","reverseInvoice","reviewChange"]);
const listing=`select c.id,c.snapshot,c.proposer,c.created,r.reviewer,r.reason decision,
 case when r.approved then 'POSTED' when not r.approved then 'DECLINED' else 'PENDING' end state,
 case when r.request_id is null then 1 else 2 end version
 from supplier_changes c left join supplier_change_reviews r on r.request_id=c.id`;

export async function adjustments(db:DB,op:string,a:any,b:any,id:string,v:number){
  const {one,all,post}=db;
  if(op==="supplierChanges")return {items:await all(listing+" order by (r.request_id is null) desc,c.created desc")};
  const review=op==="reviewChange";
  const req=review?await one("select * from supplier_changes where id=$1 for update",id):null;
  if(review){
    check(req,"NOT_FOUND",404);
    check(v===1&&!await one("select 1 from supplier_change_reviews where request_id=$1",id),"STALE_VERSION",412);
    check(req.proposer!==a.uid,"INDEPENDENT_REVIEW",403);
    if(b.approve)check(await one("select 1 from supplier_changes where id=$1 and created>clock_timestamp()-interval '24 hours'",id),"APPROVAL_EXPIRED");
  }
  const key=review?req.id:uuid();
  if(!review||b.approve){
    const target=req?.case_id??req?.purchase_id??id,version=req?.source_version??v;
    if(op==="disposeClaim"||req?.snapshot.kind==="DISPOSAL"){
      await one("select id from inspection_cases where id=$1 for update",target);
      const c=await one("select * from inspection_status where id=$1",target);
      check(c&&c.version===version,"STALE_VERSION",412);
      const quantity=review?req.snapshot.quantity:b.quantity;
      check(c.state==="RETURN_DUE"&&quantity<=c.outstanding,"CHECK_DISPOSAL_QUANTITY",422);
      const valuePaise=quantity*Number(c.cost);
      if(review){
        check(![c.sender,c.reported_by,c.reviewer].includes(a.uid),"INDEPENDENT_REVIEW",403);
        await one("select id from publishers where id=$1 for update",c.publisher);
        await all(`insert into supplier_disposals(proposal,case_id,publisher,reference,quantity,cost)
          values($1,$2,$3,$4,$5,$6)`,key,target,c.publisher,req.snapshot.reference,quantity,c.cost);
        await db.move("publisher:"+target,c.sku,-quantity,0,"DISPOSAL:"+key);
        await post(c.loc,"DISPOSAL:"+key,"Damage","Inventory",valuePaise);
      }else{
        const snapshot={kind:"DISPOSAL",source:c.reference,reference:b.reference.toUpperCase(),publisher:c.publisher,
          purchase:c.purchase_reference,quantity,reason:b.reason,valuePaise,lines:[{skuId:c.sku,quantity,unitPaise:Number(c.cost)}]};
        await all("insert into supplier_changes(id,case_id,source_version,snapshot,proposer) values($1,$2,$3,$4,$5)",key,id,v,snapshot,a.uid);
      }
    }else if(op==="rejectClaim"||req?.snapshot.kind==="REJECTION"){
      await one("select id from inspection_cases where id=$1 for update",target);
      const c=await one("select * from inspection_status where id=$1",target);
      check(c&&c.version===version,"STALE_VERSION",412);
      check(c.state==="DISPATCHED","DISPATCH_REQUIRED");
      const quantity=c.quantity-c.credited-c.replaced;
      if(review){
        check(![c.reviewer,c.sender,c.reported_by].includes(a.uid),"INDEPENDENT_REVIEW",403);
        await one("select id from publishers where id=$1 for update",c.publisher);
        await all("insert into claim_rejections(case_id,proposal,publisher,reference,quantity) values($1,$2,$3,$4,$5)",
          target,key,c.publisher,req.snapshot.reference,quantity);
      }else{
        const snapshot={kind:"REJECTION",publisher:c.publisher,purchase:c.purchase_reference,source:c.reference,
          reference:b.reference.toUpperCase(),quantity,reason:b.reason,valuePaise:quantity*Number(c.cost),
          lines:[{skuId:c.sku,quantity,unitPaise:Number(c.cost)}]};
        await all("insert into supplier_changes(id,case_id,source_version,snapshot,proposer) values($1,$2,$3,$4,$5)",key,id,v,snapshot,a.uid);
      }
    }else if(op==="negotiateCredit"||req?.case_id){
      if(review){
        await inspection(db,"verifyCredit",a,req.snapshot,target,version,key);
      }else{
        await one("select id from inspection_cases where id=$1 for update",id);
        const c=await one("select * from inspection_status where id=$1",id);
        check(c&&c.version===v,"STALE_VERSION",412);
        check(c.state==="DISPATCHED"&&b.quantity<=c.quantity-c.credited-c.replaced,"EXCESS_CREDIT");
        const valuePaise=b.quantity*Number(c.cost);
        check(valuePaise!==b.creditPaise,"USE_STANDARD_CREDIT");
        const snapshot={...b,reference:b.reference.toUpperCase(),source:c.reference,publisher:c.publisher,
          purchase:c.purchase_reference,kind:"CREDIT",valuePaise,lines:[{skuId:c.sku,quantity:b.quantity,unitPaise:Number(c.cost)}]};
        await all("insert into supplier_changes(id,case_id,source_version,snapshot,proposer) values($1,$2,$3,$4,$5)",key,id,v,snapshot,a.uid);
      }
    }else{
      const p=await one("select * from procurement where id=$1 and parent_id is null for update",target);
      check(p&&p.version===version,"STALE_VERSION",412);
      const rows=await all("select * from procurement where id=$1 or parent_id=$1 order by sku for update",target);
      await one("select id from publishers where id=$1 for update",p.publisher);
      check(!await one(`select from supplier_entries e left join supplier_decisions d on d.entry=e.id
        where purchase_id=$1 and d.approved is distinct from false
        union all select from active_invoice_advances where purchase_id=$1`,target),"RESOLVE_PAYMENTS_FIRST");
      check(!await one(`select from inspection_decisions d join procurement l on l.id=d.purchase_line
        where coalesce(l.parent_id,l.id)=$1`,target),"LINKED_RETURN");
      check(!await one("select from pending_invoice_corrections where purchase_id=$1",target),"CORRECTION_PENDING");
      check(!p.cancelled_at,"ORDER_CANCELLED");
      if(op==="amendPurchase"||req?.snapshot.kind==="AMENDMENT"){
        check(p.approver&&!p.invoice&&!p.matched_at&&!rows.some(r=>r.invoiced!=null)&&!await one("select from current_splits where purchase_id=$1",target),"REVERSE_INVOICES_FIRST");
        const input=review?req.snapshot:b;
        const cancel=input.cancel;
        const expected=input.expectedAt;
        check(cancel?(!expected&&rows.every(r=>!r.received)&&(!input.lines.length||review)):(expected&&Date.parse(expected)>Date.now()),"CHECK_AMENDMENT",422);
        check(cancel||input.lines.length===rows.length,"SPECIFY_LINES",422);
        const lines=rows.map(r=>{
          const proposal=input.lines.find((x:any)=>x.skuId===r.sku);
          const quantity=cancel?0:proposal?.quantity;
          check(Number.isSafeInteger(quantity)&&quantity>=r.received,"BELOW_RECEIVED",422);
          return {skuId:r.sku,previousQuantity:r.quantity,quantity,received:r.received,unitPaise:Number(r.unit_cost)};
        });
        // A line reduced to what has already arrived closes its remaining
        // balance just like cancellation. Unchecked cartons are not SKU-bound.
        // Recheck under the PO header lock at both proposal and approval.
        if(cancel || lines.some(l=>l.previousQuantity>l.received && l.quantity===l.received))
          check(!await one(`select 1 from dock_loads d join dock_cartons c on c.load_id=d.id
            left join dock_checks x on x.carton=c.id where d.purchase_id=$1 and x.carton is null
            union all select 1 from dock_issue_lines where purchase_id=$1 and remaining>0`,target),
            "RESOLVE_CARTONS_FIRST");
        if(!cancel){
          check(lines.some(l=>l.quantity>0),"USE_ORDER_CANCELLATION",422);
          check(rows.every((r,i)=>!r.cancelled_quantity||lines[i].quantity===0),"CANCELLED_LINE",422);
          const terms=await all(`select c.purchase,t.minimum,t.maximum from purchase_costs c
            join publisher_terms t on t.id=c.term where t.alternate and c.purchase=any($1::uuid[])`,rows.map(x=>x.id));
          for(const term of terms){
            const qty=lines[rows.findIndex(x=>x.id===term.purchase)].quantity;
            check(!qty||qty>=term.minimum&&qty<=term.maximum,"ALTERNATE_QUANTITY_LIMIT",422);
          }
        }
        check(cancel||lines.some(l=>l.quantity!==l.previousQuantity)||Date.parse(expected)!==p.expected_at.getTime(),"UNCHANGED_ORDER",422);
        const valuePaise=lines.reduce((n,x)=>n+x.quantity*x.unitPaise,0);
        const valuation=lines.reduce((n,x,i)=>n+x.quantity*Number(rows[i].valuation_cost),0);
        check(Number.isSafeInteger(valuePaise)&&Number.isSafeInteger(valuation),"BAD_AMOUNT",422);
        if(!review){
          const snapshot={kind:"AMENDMENT",publisher:p.publisher,reference:b.reference.toUpperCase(),source:p.reference,
            previousExpectedAt:p.expected_at,expectedAt:expected,cancel,lines,valuePaise,reason:b.reason};
          await all("insert into supplier_changes(id,purchase_id,source_version,snapshot,proposer) values($1,$2,$3,$4,$5)",key,target,version,snapshot,a.uid);
        }else{
          await all("select sku from products where sku=any($1) order by sku for share",rows.map(x=>x.sku));
          await all("insert into purchase_amendments(proposal,purchase_id,publisher,evidence,revision) values($1,$2,$3,$4,$5)",key,target,p.publisher,input.reference,version+1);
          if(cancel)await all("update procurement set cancelled_at=now(),version=version+1 where id=$1 or parent_id=$1",target);
          else for(const [i,line] of lines.entries())await all("update procurement set cancelled_quantity=case when $2=0 then coalesce(cancelled_quantity,quantity) end,quantity=$2,expected_at=$3,version=version+1 where id=$1",rows[i].id,line.quantity,expected);
        }
      }else if(op==="changeRate"||req?.snapshot.kind==="RATE"){
        check(p.approver&&!p.matched_at&&!p.invoice&&!await one("select from current_splits where purchase_id=$1",target),"REVERSE_INVOICES_FIRST");
        const sku=review?req.snapshot.lines[0].skuId:b.skuId;
        const line=rows.find(r=>r.sku===sku);
        check(line&&line.quantity>0,"UNKNOWN_LINE",422);
        const rate=review?req.snapshot.lines[0].unitPaise:b.unitPaise;
        check(rate!==Number(line.unit_cost),"UNCHANGED_RATE",422);
        const total=rows.reduce((n,r)=>n+r.quantity*(r.sku===sku?rate:Number(r.unit_cost)),0);
        check(Number.isSafeInteger(total),"BAD_AMOUNT",422);
        if(!review){
          const snapshot={kind:"RATE",reference:b.reference.toUpperCase(),publisher:p.publisher,source:p.reference,
            reason:b.reason,valuePaise:rate*line.quantity,lines:[{skuId:sku,quantity:line.quantity,
            received:line.received,previousPaise:Number(line.unit_cost),unitPaise:rate}]};
          await all("insert into supplier_changes(id,purchase_id,source_version,snapshot,proposer) values($1,$2,$3,$4,$5)",key,id,v,snapshot,a.uid);
        }else{
          const variance=(rate-Number(line.unit_cost))*line.received;
          if(variance)await post(p.destination,"RATE:"+line.id+":"+key,variance>0?"PurchaseVariance":"GoodsClearing",
            variance>0?"GoodsClearing":"PurchaseVariance",Math.abs(variance));
          await all("update procurement set unit_cost=$2 where id=$1",line.id,rate);
          await all("update procurement set version=version+1 where id=$1 or parent_id=$1",target);
        }
      }else{
      const splitId=req?req.split_id:b.splitId;
      const bill=splitId?await one(`select s.*,m.invoice_id is not null matched from current_splits s
        left join split_matches m on m.invoice_id=s.id where s.id=$1 and purchase_id=$2`,splitId,target):null;
      check(splitId?bill:p.invoice,"INVOICE_REQUIRED");
      const lines=bill?.lines??rows.filter(r=>r.quantity>0).map(r=>({skuId:r.sku,quantity:r.invoiced,unitPaise:Number(r.invoice_cost)}));
      // Later claims use cumulative quantities. Undo them in reverse order per SKU.
      if(bill)check(lines.every((x:any)=>rows.find(r=>r.sku===x.skuId)?.invoiced===x.through),"REVERSE_LATER_LINES_FIRST");
      const matched=bill?bill.matched:!!p.matched_at;
      if(!review){
        const valuePaise=lines.reduce((n:number,x:any)=>n+x.quantity*x.unitPaise,0);
        check(Number.isSafeInteger(valuePaise),"BAD_AMOUNT",422);
        const snapshot={kind:"REVERSAL",source:p.reference,publisher:p.publisher,reference:bill?.reference??p.invoice,
          invoiceDate:(bill??p).invoice_date,matched,lines,valuePaise,reason:b.reason};
        await all("insert into supplier_changes(id,purchase_id,split_id,source_version,snapshot,proposer) values($1,$2,$3,$4,$5,$6)",
          key,target,splitId,version,snapshot,a.uid);
      }else{
        if(matched)await post(p.destination,"REVERSAL:"+key,"Payable","GoodsClearing",req.snapshot.valuePaise);
        if(bill){
          for(const x of lines)await all(`update procurement set invoiced=nullif(invoiced-$3,0),
            invoice_cost=case when invoiced=$3 then null else invoice_cost end
            where coalesce(parent_id,id)=$1 and sku=$2`,target,x.skuId,x.quantity);
        }else{
          await all(`update procurement set invoice=null,invoice_date=null,fiscal_year=null,invoiced=null,
            invoice_cost=null,invoice_generation=invoice_generation+1 where id=$1 or parent_id=$1`,target);
        }
        await all("update procurement set matched_at=null,version=version+1 where id=$1 or parent_id=$1",target);
      }
      }
    }
  }
  if(review)await all("insert into supplier_change_reviews(request_id,reviewer,approved,reason) values($1,$2,$3,$4)",key,a.uid,b.approve,b.reason);
  return one(listing+" where c.id=$1",key);
}

