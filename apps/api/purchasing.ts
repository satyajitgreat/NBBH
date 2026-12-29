import type { StockWindow } from "./stockFilters.js";
import {quoteCost} from "./costing.js";
import {type DB,check,uuid} from "./core.js";
import {validateSchoolDraft} from "./sortPlan.js";

type Input={skuId:string;edition?:string;quantity:number;unitPaise?:number};
function unique(lines:Input[]){
  check(new Set(lines.map(l=>l.skuId)).size===lines.length,"DUPLICATE_SKU",422);
}
function present(rows:any[],admin:boolean){
  const p=rows[0];
  // A draft closure is recorded only on the header and releases every title.
  const closed=!!(p.cancelled_at||p.closure);
  const lines=rows.map(r=>({
    skuId:r.sku,quantity:r.quantity,received:r.received,remaining:closed||r.cancelled_at?0:r.quantity-r.received,
    ...(admin?{unitCostPaise:Number(r.unit_cost),invoiced:r.invoiced,
      invoiceCostPaise:r.invoice_cost===null?null:Number(r.invoice_cost)}:{})
  }));
  const quantity=lines.reduce((n,x)=>n+x.quantity,0);
  const received=lines.reduce((n,x)=>n+x.received,0);
  const state=p.cancelled_at?"CANCELLED":p.closure?(p.creator===p.closure.actor?"WITHDRAWN":"DECLINED"):
    p.matched_at?"MATCHED":p.splits?.length?"SPLIT":p.invoice?"DISPUTED":!p.approver?"DRAFT":
    received===quantity?"AWAITING_INVOICE":received?"PARTIAL":"APPROVED";
  return {id:p.id,reference:p.reference,publisher:p.publisher,destination:p.destination,
    expectedAt:p.expected_at,version:p.version,creator:p.creator,approver:p.approver,state,
    skuId:p.sku,quantity,received,remaining:closed?0:quantity-received,lines,
    ...(admin?{schoolDraft:p.school_draft,closure:p.closure,splits:p.splits??[],correction:p.correction??null,invoice:p.invoice,totalCostPaise:rows.reduce((n,r)=>n+r.quantity*Number(r.unit_cost),0),
      ...(lines.length===1?{unitCostPaise:lines[0].unitCostPaise,invoiced:p.invoiced,
        invoiceCostPaise:lines[0].invoiceCostPaise}:{})}:{})};
}
const projection=`p.*, (select json_build_object('actor',c.actor,'reason',c.reason,'closedAt',c.closed_at)
  from purchase_draft_closures c where c.purchase_id=p.id) closure,
  (select jsonb_agg(jsonb_build_object('id',s.id,'reference',s.reference,'invoiceDate',s.invoice_date,
  'amountPaise',s.amount,'lines',s.lines,'matched',m.invoice_id is not null) order by s.created)
  from current_splits s left join split_matches m on m.invoice_id=s.id where s.purchase_id=p.id) splits, (select json_build_object('id',c.id,'proposer',c.proposer,'document',c.document,'reason',c.reason)
 from pending_invoice_corrections c where c.purchase_id=p.id) correction`;
export async function purchaseList(db:DB,a:any,window:StockWindow){
  const admin=a.role==="ADMIN";
  const rows=await db.all(`with heads as (
    select p.id,p.created,(p.matched_at is null and p.cancelled_at is null and c.purchase_id is null) is_open
    from procurement p left join purchase_draft_closures c on c.purchase_id=p.id
    where p.parent_id is null and ($1 or (p.destination=$2 and p.approver is not null))
      and ($3 or (p.matched_at is null and p.cancelled_at is null and c.purchase_id is null))
      and ($4::text='' or position(lower($4) in lower(concat_ws(' ',p.reference,p.publisher,p.destination,p.sku)))>0
        or exists(select from procurement child where child.parent_id=p.id and position(lower($4) in lower(child.sku))>0))
    order by is_open desc,p.created desc,p.id limit $5 offset $6)
    select ${projection} from heads h join procurement p on coalesce(p.parent_id,p.id)=h.id
    order by h.is_open desc,h.created desc,h.id,p.parent_id nulls first,p.sku`,admin,a.loc,...window.args);
  const groups=new Map<string,any[]>();
  for(const row of rows){
    const key=row.parent_id??row.id;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key)!.push(row);
  }
  const page=window.select([...groups.values()]);
  return {items:page.items.map(group=>present(group,admin)),meta:page.meta};
}

export async function purchasing(db:DB,op:string,a:any,b:any,id:string,v:number,requestMaker?:string,schoolDraft=false){
  const {one,all,move,post}=db;
  const admin=a.role==="ADMIN",ref=b.reference?.toUpperCase();
  const read=()=>all(`select ${projection} from procurement p where id=$1 or parent_id=$1 order by parent_id nulls first,sku`,id);
  if(op==="purchasePdf"||op==="purchaseExcel"){
    const rows=await read(),p=rows[0];
    check(p&&!p.parent_id&&(admin||(p.destination===a.loc&&p.approver)),"FORBIDDEN",403);
    const receipts=await all(`select coalesce(n.document_ref,n.reference) reference,n.at,n.receiver,p.sku,n.quantity
      from receiving_notes n join procurement p on n.po_id=p.id where coalesce(p.parent_id,p.id)=$1 order by n.at,n.reference`,id);
    const corrections=admin?await all(`select c.document,c.proposer,c.reason,r.approved,r.reviewer,r.reason decision
      from invoice_corrections c left join invoice_reviews r on c.id=r.correction where purchase_id=$1 order by c.created`,id):[];
    return {...present(rows,admin),receipts,corrections};
  }
  if(op==="purchase"){
    // Include manual requests in any concurrent shortage calculation at this site.
    await all("select pg_advisory_xact_lock(hashtextextended($1,1))", b.destination);
    check(Date.parse(b.expectedAt)>Date.now(),"ARRIVAL_IN_PAST",422);
    check(await one("select 1 from users where active and role='WAREHOUSE' and loc=$1",b.destination),"RECEIVER_REQUIRED",422);
    const lines:Input[]=b.lines??[b];
    unique(lines);
    const products=await all("select sku,publisher,cost from products where sku=any($1) order by sku for share",lines.map(x=>x.skuId));
    check(products.length===lines.length,"UNKNOWN_SKU",422);
    const costs=new Map(products.map(p=>[p.sku,Number(p.cost)]));
    check(products.every(p=>Number(p.cost)>0),"CHECK_TERMS",422);
    check(Number.isSafeInteger(lines.reduce((n,x)=>n+x.quantity*costs.get(x.skuId)!,0)),"BAD_AMOUNT",422);
    id=uuid();
    await one("select id from publishers where id=$1 for share",b.publisher);
    let agreed=0;
    for(const [i,line] of lines.entries()){
      const key=i?uuid():id,q=await quoteCost(db,b.publisher,line);
      check(products.find(p=>p.sku===line.skuId)?.publisher===b.publisher||q.alternate===true,'CHECK_TERMS',422);
      agreed+=q.amount*line.quantity;check(Number.isSafeInteger(agreed),"BAD_AMOUNT",422);
      await all(`insert into procurement(id,reference,sku,publisher,destination,expected_at,creator,quantity,unit_cost,parent_id,valuation_cost,school_draft)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,key,i?ref+":"+i:ref,line.skuId,b.publisher,
        b.destination,b.expectedAt,requestMaker??a.uid,line.quantity,q.amount,i?id:null,costs.get(line.skuId),schoolDraft);
      await all("insert into purchase_costs(purchase,term,edition,list_price,quoted,standard,quantity) values($1,$2,$3,$4,$5,$6,$7)",key,q.term,line.edition,q.price,q.amount,costs.get(line.skuId),line.quantity);
    }
    return present(await read(),admin);
  }
  if(op==="signPurchase"||op==="closePurchaseDraft"){
    check(admin,"FORBIDDEN",403);
    await all("select pg_advisory_xact_lock(hashtextextended(destination,1)) from procurement where id=$1 and parent_id is null",id);
  }
  // Lock the header before reading any line. A child ID cannot be used to
  // approve, receive or invoice one line independently of the order.
  const head=await one("select * from procurement where id=$1 and parent_id is null and ($2 or destination=$3) for update",id,admin,a.loc);
  check(head,"FORBIDDEN",403);
  check(!head.cancelled_at,"ORDER_CANCELLED");
  check(head.version===v,"STALE_VERSION",412);
  const rows=await read();
  check(!rows[0].closure,"DRAFT_CLOSED");
  if(op==="closePurchaseDraft"){
    check(!head.approver,"REVIEW_ORDER");
    await all("insert into purchase_draft_closures(purchase_id,actor,reason) values($1,$2,$3)",id,a.uid,b.reason);
  }else if(op==="signPurchase"){
    check(head.creator!==a.uid,"INDEPENDENT_REVIEW",403);
    check(!head.approver&&head.expected_at>Date.now(),"REVIEW_ORDER");
    // Serialize new inbound supply against conversion for every affected title.
    await all("select sku from products where sku=any($1) order by sku for share",rows.map(x=>x.sku));
    check(await one("select 1 from users where active and role='WAREHOUSE' and loc=$1 for share",head.destination),"RECEIVER_REQUIRED",422);
    if(head.school_draft)await validateSchoolDraft(db,head.destination,{
      publisher:head.publisher,expectedAt:head.expected_at.toISOString(),
      lines:rows.map(p=>({skuId:p.sku,quantity:p.quantity}))
    },head.id);
    await all("update procurement set approver=$2,approved_at=now() where id=$1 or parent_id=$1",id,a.uid);
  }else{
    check(head.approver&&!head.matched_at,"REVIEW_ORDER");
    check(op==="reviewCorrection"||b.lines||rows.length===1,"SPECIFY_LINES",422);
    const lines:Input[]=op==="reviewCorrection"?[]:b.lines??[{...b,skuId:head.sku}];
    unique(lines);
    const active=rows.filter(p=>p.quantity>0);
    const bySku=new Map(active.map(p=>[p.sku,p]));
    check(lines.every(l=>bySku.has(l.skuId)),"UNKNOWN_LINE",422);
    if(op==="splitInvoice"){
      check(!head.invoice,"INVOICE_ALREADY_RECORDED");
      let total=0;
      const claims=[];
      for(const x of lines){
        const p=bySku.get(x.skuId)!;
        const through=(p.invoiced??0)+x.quantity;
        check(through<=p.quantity,"EXCESS_INVOICE");
        check(x.unitPaise===Number(p.unit_cost),"RATE_MISMATCH");
        total+=x.quantity*Number(p.unit_cost);
        claims.push({...x,through});
        await all("update procurement set invoiced=$2,invoice_cost=unit_cost where id=$1",p.id,through);
      }
      check(Number.isSafeInteger(total),"BAD_AMOUNT",422);
      await all("insert into split_invoices(id,purchase_id,reference,invoice_date,lines,amount,author) values($1,$2,$3,$4,$5,$6,$7)",
        uuid(),id,ref,b.invoiceDate,JSON.stringify(claims),total,a.uid);
    }else if(op==="proposeCorrection"||op==="reviewCorrection"){
      const pending=await one("select * from pending_invoice_corrections where purchase_id=$1",id);
      check(head.invoice&&active.some(p=>p.quantity!==p.invoiced||p.unit_cost!==p.invoice_cost),"NO_INVOICE_VARIANCE");
      if(op==="proposeCorrection"){
        check(!pending,"CORRECTION_PENDING");
        check(lines.length===active.length&&lines.every(x=>{
          const p=bySku.get(x.skuId)!;
          return p.quantity===x.quantity&&Number(p.unit_cost)===x.unitPaise;
        }),"CHECK_CORRECTION",422);
        const original=active.map(p=>({skuId:p.sku,quantity:p.invoiced,unitPaise:Number(p.invoice_cost)}));
        await all("insert into invoice_corrections(id,purchase_id,proposer,document,reason,original,corrected) values($1,$2,$3,$4,$5,$6,$7)",
          uuid(),id,a.uid,ref,b.reason,JSON.stringify(original),JSON.stringify(lines));
      }else{
        check(pending&&pending.id===b.correctionId.toLowerCase(),"STALE_VERSION",412);
        check(pending.proposer!==a.uid,"INDEPENDENT_REVIEW",403);
        await all("insert into invoice_reviews(correction,reviewer,approved,reason) values($1,$2,$3,$4)",pending.id,a.uid,b.approve,b.reason);
        if(b.approve){
          for(const x of pending.corrected){
            const p=bySku.get(x.skuId);
            check(p&&p.quantity===x.quantity&&Number(p.unit_cost)===x.unitPaise,"CHECK_TERMS");
            await all("update procurement set invoiced=$2,invoice_cost=$3 where id=$1",p.id,x.quantity,x.unitPaise);
          }
        }
      }
    }else if(op==="acceptGoods"){
      if(!b.cartonId)check(!await one("select 1 from dock_loads l join dock_cartons c on c.load_id=l.id left join dock_checks x on x.carton=c.id where l.purchase_id=$1 and x.carton is null",id),"USE_CARTON_RECEIPT");
      check(head.creator!==a.uid&&head.approver!==a.uid,"INDEPENDENT_REVIEW",403);
      for(const [i,line] of [...lines].sort((x,y)=>x.skuId.localeCompare(y.skuId)).entries()){
        const p=bySku.get(line.skuId)!;
        check(line.quantity<=p.quantity-p.received,"EXCESS_RECEIPT");
        await all("insert into receiving_notes(reference,document_ref,po_id,quantity,receiver) values($1,$2,$3,$4,$5)",
          i?ref+":"+i:ref,ref,p.id,line.quantity,a.uid);
        await move(a.loc,p.sku,line.quantity,0,"GR:"+ref);
        await post(a.loc,"GR:"+a.loc+":"+ref+":"+p.sku,"Inventory","GoodsClearing",Number(p.valuation_cost)*line.quantity);
        const variance=(Number(p.unit_cost)-Number(p.valuation_cost))*line.quantity;
        if(variance)await post(a.loc,"GRV:"+p.id+":"+ref,variance>0?"PurchaseVariance":"GoodsClearing",
          variance>0?"GoodsClearing":"PurchaseVariance",Math.abs(variance));
        await all("update procurement set received=received+$2 where id=$1",p.id,line.quantity);
      }
    }else{
      check(!head.invoice&&!rows[0].splits,"INVOICE_ALREADY_RECORDED");
      check(lines.length===active.length&&lines.every(x=>Number(x.unitPaise)>0),"CHECK_INVOICE_LINES",422);
      // Even a disputed bill must fit the exact amount required for its reversal.
      check(Number.isSafeInteger(lines.reduce((n,x)=>n+x.quantity*x.unitPaise!,0)),"BAD_AMOUNT",422);
      await all(`update procurement set invoice=$2,invoice_date=$3::date,
        fiscal_year=extract(year from $3::date-interval '3 months') where id=$1`,id,ref,b.invoiceDate);
      for(const x of lines)await all("update procurement set invoiced=$2,invoice_cost=$3 where id=$1",
        bySku.get(x.skuId)!.id,x.quantity,x.unitPaise);
    }
    const current=await read();
    if(current[0].splits){
      const delivered=new Map(current.map(p=>[p.sku,p.received]));
      for(const bill of await all("select * from current_splits s where purchase_id=$1 and not exists(select from split_matches where invoice_id=s.id) order by created",id)){
        if(!bill.lines.every((x:any)=>delivered.get(x.skuId)>=x.through))continue;
        await all("insert into split_matches(invoice_id) values($1)",bill.id);
        await post(head.destination,"SPLIT:"+bill.id,"GoodsClearing","Payable",Number(bill.amount));
      }
      if(current.every(p=>!p.quantity||p.received===p.quantity&&p.invoiced===p.quantity))
        await all("update procurement set matched_at=now() where id=$1 or parent_id=$1",id);
    }else if(current[0].invoice&&current.every(p=>!p.quantity||p.received===p.quantity&&p.invoiced===p.quantity&&p.unit_cost===p.invoice_cost)){
      await all("update procurement set matched_at=now() where id=$1 or parent_id=$1",id);
      for(const p of current)if(p.quantity)await post(p.destination,p.invoice_generation?p.id+":"+p.invoice_generation:p.id,"GoodsClearing","Payable",p.quantity*Number(p.unit_cost));
    }
  }
  await all("update procurement set version=version+1 where id=$1 or parent_id=$1",id);
  return present(await read(),admin);
}
