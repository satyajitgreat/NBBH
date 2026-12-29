import { supplierQuery } from "./supplierQuery.js";
import {type DB,check,uuid} from "./core.js";
export const supplierOps=new Set(["supplierDesk","supplierEntry","supplierDecision"]);
export const heldForReturn=`exists(select from inspection_status s join procurement p on p.id=s.purchase_line
 where coalesce(p.parent_id,p.id)=b.id and s.state in ('RETURN_APPROVED','DISPATCHED','RETURN_DUE','REPLACEMENT_REVIEW','REPLACEMENT_REJECTED'))`;
const entryQuery=`select e.id,e.reference,e.publisher,e.kind,e.amount::float8 "amountPaise",e.proposer,e.reason,
 p.reference "purchaseReference",a.reference "advanceReference",e.created,d.reviewer,d.reason decision,
 doc.invoice "paymentInvoice",doc.source "documentSource",
 case when d.approved then 'POSTED' when d.approved=false then 'DECLINED' else 'PENDING' end state,
 case when d.entry is null then 1 else 2 end version
 from supplier_entries e left join supplier_decisions d on d.entry=e.id
 left join supplier_payment_documents doc on doc.entry_id=e.id
 left join procurement p on p.id=e.purchase_id left join supplier_entries a on a.id=e.advance_id`;

export async function suppliers(db:DB,op:string,a:any,b:any,id:string,v:number,query:unknown={}){
  const {one,all,post}=db;
  if(op==="supplierDesk"){
    const { page, scope, q } = supplierQuery.parse(query);
    const size = 200;
    const entries = await all(
      entryQuery + ` where ($1::boolean or d.entry is null)
        and ($2::text='' or strpos(lower(concat_ws(' ',e.reference,e.publisher,p.reference,
          a.reference,doc.invoice)),lower($2))>0)
        order by (d.entry is null) desc,e.created desc,e.id limit $3 offset $4`,
      scope === "all", q, size + 1, (page - 1) * size,
    );
    return {
      page, hasMore: entries.length > size,
      orders:await all(`select reference,publisher,invoice,creator,billed::float8 "billedPaise",credited::float8 "creditedPaise",
        paid::float8 "paidPaise",balance::float8 "balancePaise",${heldForReturn} "returnPending" from purchase_balances b order by reference`),
      advances:await all(`select reference,publisher,amount::float8 "amountPaise",balance::float8 "balancePaise"
        from available_advances order by reference`),
      entries: entries.slice(0, size)
    };
  }
  async function validate(e:any,approving:boolean){
    // Lock the order before the publisher, just as proposal and receipt do.
    if(approving&&e.purchase_id)await one("select id from procurement where id=$1 for update",e.purchase_id);
    // Credits and payments take this same lock before re-reading balances.
    check(await one("select id from publishers where id=$1 for update",e.publisher),"UNKNOWN_PUBLISHER",422);
    if(e.kind!=="ADVANCE"){
      const order=await one(`select b.*,${heldForReturn} pending from purchase_balances b where id=$1 and publisher=$2`,e.purchase_id,e.publisher);
      check(order,"MATCHED_PURCHASE_REQUIRED");
      if(e.kind==="PAYMENT"&&!approving&&b.expectedInvoice!==undefined)
        check(order.invoice===b.expectedInvoice,"INVOICE_LIST_CHANGED",412);
      if(approving&&e.kind==="PAYMENT"){
        const doc=await one("select invoice from supplier_payment_documents where entry_id=$1",e.id);
        check(doc,"PAYMENT_DOCUMENT_REQUIRED",422);
        if(doc.invoice!==order.invoice){
          // A later matched split must not fund a second payment against an
          // already exhausted invoice. Keep the original list for bank matching.
          const covered=await one(`select sum(i.amount) billed,
            string_agg(i.reference,', ' order by i.created) documents
            from current_splits i join split_matches m on m.invoice_id=i.id
            where i.purchase_id=$1 and i.reference=any(string_to_array($2,', '))`,order.id,doc.invoice);
          check(covered.documents===doc.invoice &&
            BigInt(covered.billed)>=BigInt(order.paid)+BigInt(order.credited)+BigInt(e.amount),
            "INVOICE_LIST_CHANGED",412);
        }
      }
      check(!order.pending,"PUBLISHER_RETURN_PENDING");
      check(Number(order.balance)>=Number(e.amount),"EXCEEDS_PAYABLE");
      if(approving){
        check(order.creator!==a.uid&&!(await one(`select 1 from receiving_notes n join procurement p on p.id=n.po_id
          where coalesce(p.parent_id,p.id)=$1 and n.receiver=$2`,order.id,a.uid)),"INDEPENDENT_REVIEW",403);
      }
    }
    if(e.kind==="ALLOCATE"){
      const source=await one("select balance from available_advances where id=$1 and publisher=$2",e.advance_id,e.publisher);
      check(source&&Number(source.balance)>=Number(e.amount),"ADVANCE_UNAVAILABLE");
    }
  }
  if(op==="supplierEntry"){
    id=uuid();
    const order=b.kind==="ADVANCE"?null:await one("select id,publisher,destination from procurement where reference=$1 and parent_id is null for update",b.purchaseReference.toUpperCase());
    check(b.kind==="ADVANCE"||order,"MATCHED_PURCHASE_REQUIRED");
    const advance=b.kind==="ALLOCATE"?await one("select id from supplier_entries where reference=$1 and kind='ADVANCE'",b.advanceReference.toUpperCase()):null;
    const publisher=order?.publisher??b.publisher;
    await validate({kind:b.kind,publisher,purchase_id:order?.id,advance_id:advance?.id,amount:b.amountPaise},false);
    await all(`insert into supplier_entries(id,reference,publisher,kind,purchase_id,advance_id,amount,proposer,reason,loc)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,id,b.reference.toUpperCase(),publisher,b.kind,order?.id,advance?.id,b.amountPaise,a.uid,b.reason,order?.destination??a.loc);
  }else{
    const entry=await one("select * from supplier_entries where id=$1 for update",id);
    check(entry,"NOT_FOUND",404);
    check(v===1&&!(await one("select 1 from supplier_decisions where entry=$1",id)),"STALE_VERSION",412);
    check(entry.proposer!==a.uid,"INDEPENDENT_REVIEW",403);
    if(b.approve){
      check(b.verified,"EVIDENCE_REQUIRED",422);
      await validate(entry,true);
      await post(entry.loc,"SUPPLIER:"+entry.id,entry.kind==="ADVANCE"?"SupplierAdvances":"Payable",
        entry.kind==="ALLOCATE"?"SupplierAdvances":"Bank",Number(entry.amount));
    }
    await all("insert into supplier_decisions(entry,reviewer,approved,reason) values($1,$2,$3,$4)",id,a.uid,b.approve,b.reason);
  }
  return one(entryQuery+" where e.id=$1",id);
}
