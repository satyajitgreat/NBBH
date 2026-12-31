import { canSettleCash, countableCash } from "../../packages/cash.js";
import {reportLanguage} from "./reportLanguage.js";
import {staffLabels} from "./staffLabels.js";
import {paymentRegister} from "./paymentRegister.js";
import { checkPayoutReference } from "./cashEvidence.js";
import { reserveCardReference } from "./cardEvidence.js";
import {payoutReview} from "./payouts.js";
import {sales} from "./sales.js";
import {returnCost} from "./costing.js";
import {booksWorkbook} from "./books.js";
import {reverseCommission} from "./accounting.js";
import { returnValue } from "../../packages/discount.js";
import { registerData, addRegisters, supplierPositions, supplierAdvances } from "./register.js";
import {bankTotals} from "./bank.js";
import { type DB, digest, uuid, check } from "./core.js";
import { assess, batchSummaries, parseTitles, publishTitles } from "./catalogue.js";
import Excel from "exceljs";
import PDFDocument from "pdfkit";
import {line,printSale,type PrintLanguage} from "./printSale.js";
import type { Response } from "express";
async function soldLines(db:DB,i:any) {
  if(i.items[0]?.items){
    const pickup=await db.one(`select b.invoice is not null legacy from pos_pickups p
      left join pickup_invoice_basis b using(invoice) where p.invoice=$1`,i.id);
    if(!pickup || pickup.legacy)return i.items.flatMap((g:any)=>g.items);
    const releases=await db.all("select items from pos_releases where invoice=$1 order by version",i.id);
    check(releases.length>0,"PICKUP_PENDING");
    return releases.flatMap(r=>r.items.flatMap((g:any)=>g.items));
  }
  const guest=await db.one(`select detail from orders where id::text=$1 and detail->>'invoiceId'=$2 and event=$3 and state in ('CLOSED','PART_RELEASED','REFUNDED') for share`,i.intent,i.id,i.loc);
  check(guest,"FORBIDDEN",403);
  check(!guest.detail.dispute,"DISPUTE_OPEN");
  check(!guest.detail.accessHold,"GUEST_ACCESS_HOLD");
  return guest.detail.items.filter((x:any)=>x.released||x.issuedQuantity).map((x:any)=>({...x,quantity:x.released?x.quantity:x.issuedQuantity}));
}
export async function office(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
  query: Record<string, unknown> = {},
) {
  const { all, one, move, post } = db;
  if (op === "report" || op === "excel") {
    const summary =
      await one(`select coalesce((select json_agg(x) from (select number::text "invoiceNumber",total::float8 "totalPaise",loc "locationId",at "postedAt",case when p.cancelled then 'Cancelled' when p.complete then 'Issued' when p.partial then 'Partial' when p.invoice is not null then 'Reserved' else null end as "separatePickup" from invoices i left join pickup_balances p on p.invoice=i.id order by at desc)x),'[]') items,
(select coalesce(sum(outstanding),0)::float8 from pickup_balances) "reservedPickupPaise",
coalesce(sum(case when credit='Sales'  then amount when debit='Sales' then -amount end),0)::float8 "salesPaise",
coalesce(sum(case when debit='Cash' then amount when credit='Cash' then -amount end),0)::float8 "cashPaise",
coalesce(sum(case when debit='COGS' then amount when credit='COGS' then -amount end),0)::float8 "costPaise",
coalesce((select sum(card) from receipts),0)::float8 "cardPaise",
coalesce((select json_agg(y) from (select id,loc,uid cashier,closed,counted::float8,
  (expected-counted)::float8 shortage,latest::float8,attempt,discrepancy,status
  from shift_control s order by closed desc,id)y),'[]') counts from journal`);
summary.bank=await bankTotals(db);
    summary.physical=await one("select * from physical_control");
    summary.supplier=await one(`select coalesce(sum(greatest(balance,0)),0)::float8 "payablePaise",
      coalesce(sum(greatest(-balance,0)),0)::float8 "creditPaise",
      (select coalesce(sum(balance),0)::float8 from (${supplierAdvances}) advances) "advancePaise" from (${supplierPositions}) positions`);
    if (op === "excel") summary.register = await registerData(db);
    return summary;
  }
  if (op === "economics")
    return {
      items:
        await all("select * from event_cost_results order by loc"),
    };
  if (op === "audit")
    return {
      items: await all(
        "select actor,role,op,ref,outcome,at from audit order by id desc limit 100",
      ),
    };
  let batch;
  if (op === "publisherDirectory")
    return {items:await all(`select p.id,n.name,n.batch,n.reviewer,n.created,
      count(k.sku)::int titles,count(k.sku) filter(where k.cost is null or k.barcode is null)::int incomplete
      from publishers p left join publisher_profiles n on n.publisher=p.id
      left join products k on k.publisher=p.id group by p.id,n.publisher
      order by n.name nulls last,p.id`)};
  if (op === "checkImport") {
    const row=await one(`select r.version,r.items from imports i join import_revisions r on r.batch=i.id
      where i.id=$1 and i.posted is null order by r.version desc limit 1`,id);
    check(row,"STALE_VERSION",412);
    const {completed,...review}=await assess(db,row.items,row.version);
    return {...review,rows:row.items};
  }
  if (["reviseImport","importHistory","publish"].includes(op)) {
    batch = await one("select uid,posted from imports where id=$1 for update",id);
    check(batch && (batch.uid === a.uid || a.role === "ADMIN"),"FORBIDDEN",403);
    if (op === "importHistory") {
      const issues=batch.posted?[]:await all(`with input as (select n::int+1 as "row",x->>'skuId' sku,x->>'publisher' publisher,lower(trim(x->>'title')) title
        from (select items from import_revisions where batch=$1 order by version desc limit 1) r
        cross join lateral jsonb_array_elements(r.items) with ordinality as v(x,n)),
        checks as (select i.*,count(*) over(partition by i.publisher,i.title)>1 duplicate from input i)
        select i.row,i.sku,p.sku is not null as existing,s.id is null as "unknown",
         i.duplicate or exists(select from products a where a.publisher=i.publisher and lower(trim(a.title))=i.title and a.sku<>i.sku) as "similar"
        from checks i left join products p on p.sku=i.sku left join publishers s on s.id=i.publisher
        order by i.row`,id);
      return {id, posted:!!batch.posted,issues:issues.filter(x=>x.existing||x.unknown||x.similar),items:await all(
        "select version,author,hash,original,reason from import_revisions where batch=$1 order by version desc", id)};
    }
    const latest = await one("select version,items from import_revisions where batch=$1 order by version desc limit 1",id);
    check(!batch.posted && latest.version === v,"STALE_VERSION",412);
    batch.items = latest.items;
  }
  if (op === "stage" || op === "reviseImport") {
    const rows = parseTitles(b.csv,a.role==="ADMIN",batch?.items);
    const key = op === "stage" ? uuid() : id;
    const values = [key,a.uid,digest(b.csv),b.csv,JSON.stringify(rows)];
    const {hash}=await one("select catalogue_fingerprint($1::jsonb) hash",values[4]);
    await all("select pg_advisory_xact_lock(hashtextextended($1,87074))",hash);
    check(!await one("select from import_revisions where catalogue_fingerprint(items)=$1 limit 1",hash),"DUPLICATE_IMPORT");
    if (op === "stage")
      await all("insert into imports(id,uid,hash,original,items) values($1,$2,$3,$4,$5)", ...values);
    return one(
      "insert into import_revisions(batch,author,hash,original,items,version,reason) values($1,$2,$3,$4,$5,$6,$7) returning batch id,version",
      ...values, op === "stage" ? 1 : v+1, b.reason ?? "Initial submission");
  }
  if (op === "imports" && Object.keys(query).length)
    return batchSummaries(db, a.uid, a.role === "ADMIN", query);
  if (op === "imports")
    return {items:await all(`select distinct on(i.id) i.id,i.uid,r.hash,r.items,r.version
      from imports i join import_revisions r on i.id=r.batch where i.posted is null
      and (i.uid=$1 or $2) order by i.id,r.version desc`, a.uid,a.role==="ADMIN")};
  if (op === "publish") {
    check(!(await one("select 1 from import_revisions where batch=$1 and author=$2",id,a.uid)), "REVIEW_REQUIRED");
    await publishTitles(db,batch.items,id,v,a.uid,b.reviewKey);
    await all("update imports set posted=$2 where id=$1", id, a.uid);
    return { id, posted: batch.items.length };
  }
  if(["lookupReturn","returnHistory","confirmReturnPayment","proposePayoutProof","decidePayoutProof"].includes(op))return payoutReview(db,op,a,b,id,v);
  if(op==="returnVoucher"){
    const row=await one("select h.*,e.tendered::float8 \"cashReceivedPaise\",e.returned::float8 \"changePaise\" from payout_history h left join exchange_tenders e on e.request=h.id where id=$1 and ($2='ADMIN' or (uid=$3 and loc=$4))",id,a.role,a.uid,a.loc);
    check(row&&["CONFIRMED","EXCHANGED"].includes(row.state),"VOUCHER_UNAVAILABLE",404);
    return row;
  }
  if (op === "refund"||op==="returnEligibility") {
    const i = await one(
      "select * from invoices where id=$1 and loc=$2 for update",
      b.invoiceId,a.loc,
    );
    check(a.shift,"SHIFT_CLOSED");
    check(i, "FORBIDDEN", 403);
    if(i.uid!==a.uid||!i.items[0]?.items||b.receiptId)check(b.receiptId && await one("select from receipts where intent=$1 and id::text=$2",i.intent,b.receiptId.toLowerCase()),"ORIGINAL_RECEIPT_REQUIRED",422);
    const issued=await soldLines(db,i);
    const returns=await all(`select sku,coalesce(sum(qty) filter(where approved is not null),0)::int n,
      bool_or(approved is null and expires>now()) pending from refunds where invoice=$1 group by sku`,i.id);
    const window=await one(`select w.policy,w.mode,w.late,w.deadline::text deadline from invoices i
     cross join lateral counter_window_at(i.loc,i.at,statement_timestamp()) w where i.id=$1`,i.id);
    if(op==="returnEligibility"){
      const eligible=issued.filter((x:any)=>x.disposition!=="EXCLUDE");
      return {invoiceId:i.id,postedAt:i.at,window:window??null,originalCashier:i.uid===a.uid,originalCardPaise:Number((await one("select card from receipts where intent=$1",i.intent)).card),items:[...new Set<string>(eligible.map((x:any)=>x.skuId))].map(skuId=>{
        const lines=eligible.filter((x:any)=>x.skuId===skuId),r=returns.find(x=>x.sku===skuId),returned=r?.n??0;
        const units=lines.reduce((n:number,x:any)=>n+x.quantity,0);
        return {skuId,issued:units,returned,pending:!!r?.pending,remainingPaise:returnValue(lines,returned,units-returned)};
      })};
    }
    check(!window?.late || window.mode==="REVIEW","RETURN_WINDOW_CLOSED");
    check(!returns.find(x=>x.sku===b.skuId)?.pending,"RETURN_PENDING");
    const lines = issued
      .filter((x: any) => x.skuId === b.skuId && x.disposition !== "EXCLUDE");
    const prior = await one(
      "select coalesce(sum(qty),0)::int n from refunds where invoice=$1 and sku=$2 and approved is not null",
      b.invoiceId,
      b.skuId,
    );
    const amount = returnValue(lines, prior.n, b.quantity);
    check(
      lines.reduce((s: number, x: any) => s + x.quantity, 0) >=
        prior.n + b.quantity && amount > 0,
      "OVER_RETURN",
    );
    const available=Number((await one("select refund_capacity($1,null,null) available",a.shift)).available);
    if (!b.replacementSkuId) {
      check(countableCash(amount), "CASH_DENOMINATION", 422);
      check(available >= amount, "INSUFFICIENT_DRAWER_CASH");
    }
    const request=await one(
      "insert into refunds(id,uid,invoice,sku,qty,reason,amount,expires,paying_shift) values($1,$2,$3,$4,$5,$6,$7,now()+interval '15 min',$8) returning id,1 version",
      uuid(),
      a.uid,
      b.invoiceId,
      b.skuId,
      b.quantity,
      b.reason,
      amount,a.shift,
    );
    if(window)check(await one(`insert into counter_terms(request,policy,deadline,late)
      select $1,policy,deadline,late from invoices i cross join lateral counter_window_at(i.loc,i.at,statement_timestamp())
      where i.id=$2 and (not late or mode='REVIEW') returning request`,request.id,i.id),"RETURN_WINDOW_CLOSED");
    if(!b.replacementSkuId)return {...request,refundPaise:amount};
    const quote:any=await sales(db,"quote",a,{shiftId:a.shift,saleIntentId:uuid(),cartRevision:1,fulfilmentMode:"IMMEDIATE",
      groups:[{groupId:"EXCHANGE",items:[{skuId:b.replacementSkuId,quantity:b.quantity,disposition:"HAND_OVER"}]}]},"",1,"",{});
    check(countableCash(Math.abs(quote.totalPaise - amount)), "CASH_DENOMINATION", 422);
    check(available>=Math.max(0,amount-quote.totalPaise),"INSUFFICIENT_DRAWER_CASH");
    await all("insert into counter_exchanges values($1,$2,$3,$4)",request.id,b.replacementSkuId,quote.quoteId,quote.totalPaise);
    await all("update refunds set expires=$2 where id=$1",request.id,quote.expiresAt);
    return {...request,refundPaise:amount,replacementPaise:quote.totalPaise,differencePaise:quote.totalPaise-amount};
  }
  if(op==="myExchanges"){
    // History caps must not hide an approved handover behind later requests.
    const rows=await all(`with exchanges as (
      select f.id,f.invoice,f.sku,f.qty,f.expires,x.replacement,x.total::float8 "replacementPaise",f.amount::float8 "refundPaise",
        (x.total-f.amount)::float8 "differencePaise",r.approved,r.reason,p.invoice "replacementInvoice",rr.id "replacementReceipt",
        e.tendered::float8 "cashReceivedPaise",e.returned::float8 "changePaise",h.reference "payoutReference",
        case when r.request is null then 1 else 2 end version,
        (p.invoice is null and r.approved is not false) active
      from refunds f join counter_exchanges x on x.request=f.id join invoices i on i.id=f.invoice
      left join counter_reviews r on r.request=f.id left join counter_replacements p on p.request=f.id
      left join invoices ri on ri.id=p.invoice left join receipts rr on rr.intent=ri.intent
      left join exchange_tenders e on e.request=p.request left join counter_payment_proofs h on h.request=f.id
      where f.uid=$1 and i.loc=$2 and (f.expires>now() or p.invoice is not null or r.approved=false)
    )
    select * from (
      select * from exchanges where active
      union all
      (select * from exchanges where not active order by expires desc,id limit 100)
    ) queue order by active desc, expires desc,id`,a.uid,a.loc);
    return {items:rows.map(({active,...row})=>row)};
  }
  if (op === "requests")
    return {
      items: await all(
        `select f.*,1 version,w.policy,w.deadline::text deadline,w.late,t.card::float8 "originalCardPaise",x.replacement,x.total::float8 "replacementPaise",(x.total-f.amount)::float8 "differencePaise"
         from return_drawers f left join counter_terms w on w.request=f.id join invoices i on i.id=f.invoice join receipts t on t.intent=i.intent left join counter_exchanges x on x.request=f.id where f.approved is null and f.expires>now()
         and not exists(select from counter_reviews r where r.request=f.id)`,
      ),
    };
  const f = await one("select * from refunds where id=$1 for update", id);
  // Journal sources and stock movements are text even though the request is a UUID.
  if (f) id = f.id;
  if(op==="withdrawReturn"){
    check(f && f.uid===a.uid && f.paying_shift===a.shift && !f.approved,"WITHDRAWAL_UNAVAILABLE");
    const review=await one("select approved from counter_reviews where request=$1",id);
    check(!review || review.approved,"WITHDRAWAL_UNAVAILABLE");
    check(v===(review?2:1),"STALE_VERSION",412);
    check(await one(`update refunds f set expires=clock_timestamp()
      from shifts s where f.id=$1 and s.id=f.paying_shift and s.uid=$2 and s.loc=$3
      and s.closed is null and f.expires>clock_timestamp() returning f.id`,id,a.uid,a.loc),"WITHDRAWAL_UNAVAILABLE");
    await all("insert into counter_withdrawals(request,cashier,reason) values($1,$2,$3)",id,a.uid,b.reason);
    return {id,state:"WITHDRAWN"};
  }
  const finishing=op==="completeExchange";
  check(f && !f.approved && f.expires>Date.now() && (finishing ? v===2 && f.uid===a.uid && a.shift===f.paying_shift : v===1 && f.uid!==a.uid),"APPROVAL_INVALID");
  const exchange=await one("select x.*,q.intent from counter_exchanges x join quotes q on q.id=x.quote where x.request=$1",id);
  const review=await one("select * from counter_reviews where request=$1",id);
  if(finishing)check(exchange&&review?.approved&&review.reviewer!==a.uid&&Number(exchange.total)-Number(f.amount)===b.differencePaise,"EXCHANGE_NOT_APPROVED");
  else check(!review,"ALREADY_DECIDED");
  if(finishing){
    check(b.differencePaise > 0 ? canSettleCash(b.differencePaise, b.cashReceivedPaise)
      : b.cashReceivedPaise === undefined, "CHECK_EXCHANGE_CASH", 422);
    check((b.differencePaise<0)===!!b.payoutReference,"CHECK_EXCHANGE_PAYOUT",422);
  }
  if(op==="declineReturn"){
    await all("insert into counter_reviews(request,reviewer,approved,reason) values($1,$2,false,$3)",id,a.uid,b.reason);
    await all("update refunds set expires=now() where id=$1",id);
    return {id,state:"DECLINED"};
  }
  const i = await one(
    "select i.* from invoices i join shifts s on s.id=coalesce($2::uuid,i.shift) and s.uid=$3 and s.loc=i.loc where i.id=$1 and s.closed is null for update of s,i",
    f.invoice,f.paying_shift,f.uid,
  );
  check(i, "SHIFT_CLOSED");
  check(f.expires>Date.now(),"APPROVAL_INVALID");
  // Recheck pending requests created by earlier builds before posting money.
  check(countableCash(Math.abs(Number(f.amount) - Number(exchange?.total ?? 0))), "CASH_DENOMINATION", 422);
  check(Number((await one("select refund_capacity($1,null,$2) available",f.paying_shift??i.shift,id)).available)>=Math.max(0,Number(f.amount)-Number(exchange?.total??0)),"INSUFFICIENT_DRAWER_CASH");
  const issued=await soldLines(db,i);
  const sold = issued
    .filter((x: any) => x.skuId === f.sku && x.disposition !== "EXCLUDE")
    .reduce((s: number, x: any) => s + x.quantity, 0);
  const prior = await one(
    "select coalesce(sum(qty),0)::int n from refunds where invoice=$1 and sku=$2 and approved is not null",
    f.invoice,
    f.sku,
  );
  check(prior.n + f.qty <= sold, "OVER_RETURN");
  const refunded = issued
    .filter((x: any) => x.skuId === f.sku && x.disposition !== "EXCLUDE");
  check(
    returnValue(refunded, prior.n, f.qty) === Number(f.amount),
    "REFUND_CHANGED",
  );
  const terms=await one("select * from counter_terms where request=$1",id);
  if(terms?.late){
    if(finishing)check(await one("select from counter_waivers where request=$1 and reviewer=$2",id,review.reviewer),"WAIVER_REQUIRED");
    else{
      check(b.waiver,"WAIVER_REQUIRED",422);
      await all("insert into counter_waivers(request,reviewer,reason) values($1,$2,$3)",id,a.uid,b.waiver);
    }
  }else check(!b.waiver,"UNEXPECTED_WAIVER",422);
  const tender=await one("select id,card from receipts where intent=$1",i.intent);
  const paysCash=!exchange||Number(exchange.total)<Number(f.amount);
  if(Number(tender.card)>0 && paysCash){
    if(finishing){
      check(await one("select from counter_route_exceptions where request=$1 and receipt=$2 and reviewer=$3",id,tender.id,review.reviewer),"CARD_EXCEPTION_REQUIRED");
    }else{
      check(b.cardException?.noCardRefund,"CARD_EXCEPTION_REQUIRED",422);
      const proof=await reserveCardReference(db,b.cardException.reference);
      check(await one("insert into counter_route_exceptions(request,receipt,reviewer,proof,reason) values($1,$2,$3,$4,$5) on conflict do nothing returning request",id,tender.id,a.uid,proof,b.cardException.reason),"PROOF_USED");
    }
  }else check(!b.cardException,"UNEXPECTED_CARD_EXCEPTION",422);
  if(exchange&&!finishing){
    await all("insert into counter_reviews(request,reviewer,approved,reason) values($1,$2,true,'Replacement and difference approved')",id,a.uid);
    return {id,state:"AUTHORIZED"};
  }
  await move(i.loc + "#inspection", f.sku, f.qty, 0, id);
  await all("insert into counter_intake(request) values($1)",id);
  await reverseCommission(db,i.loc,f);
  await post(i.loc, id, "Sales", "Cash", Number(f.amount));
  await returnCost(db,i.loc,f,prior.n);
  await all("update refunds set approved=$2 where id=$1", id, finishing?review.reviewer:a.uid);
  if(finishing){
    check(i.loc===a.loc,"FORBIDDEN",403);
    const sale:any=await sales(db,"checkout",a,{shiftId:a.shift,saleIntentId:exchange.intent,quoteId:exchange.quote,
      tenders:[{kind:"CASH",amountPaise:Number(exchange.total)}],handoverConfirmed:true},"",1,id,{},Number(f.amount));
    check(sale.totalPaise===Number(exchange.total),"QUOTE_CHANGED");
    await all("insert into counter_replacements(request,invoice,difference) values($1,$2,$3)",id,sale.invoiceId,b.differencePaise);
    if(b.payoutReference){
      const ref=await checkPayoutReference(db,b.payoutReference);
      check(!await one("select from counter_route_exceptions where request=$1 and proof=$2",id,ref),"SEPARATE_EVIDENCE_REQUIRED");
      await all("insert into counter_payment_proofs(request,reference,cashier) values($1,$2,$3)",id,ref,a.uid);
    }
    if(b.cashReceivedPaise!==undefined)await all("insert into exchange_tenders(request,tendered,returned) values($1,$2,$3)",id,b.cashReceivedPaise,b.cashReceivedPaise-b.differencePaise);
    return {id,state:"EXCHANGED",invoiceId:sale.invoiceId,receiptId:sale.receiptId,differencePaise:b.differencePaise,
      ...(b.payoutReference?{payoutReference:b.payoutReference.toUpperCase()}:{}),
      ...(b.cashReceivedPaise===undefined?{}:{cashReceivedPaise:b.cashReceivedPaise,changePaise:b.cashReceivedPaise-b.differencePaise})};
  }
  return { id, state: "REFUNDED" };
}
export async function sendFile(op: string, result: any, res: Response) {
  const lang=(res.req.query.lang??"en") as PrintLanguage;
  const tr=staffLabels(lang);
  res.set("Content-Language",lang).set("Cache-Control","private, no-store");
  if(op==="schoolExcel"||op==="profitExcel"){
    res.set("Cache-Control","no-store");
    res.attachment(op==="profitExcel"?"school-profit.xlsx":"school-register.xlsx");
    res.send(await reportLanguage(result,lang).xlsx.writeBuffer());return;
  }
  if(op==="paymentExcel"){
    res.set("Cache-Control","private, no-store").attachment("payment-review.xlsx");
    res.send(await reportLanguage(paymentRegister(result),lang).xlsx.writeBuffer());return;
  }
  if(op==="financialExcel"){
    res.set("Cache-Control","no-store");
    res.attachment("financial-books.xlsx");
    res.send(await reportLanguage(booksWorkbook(result),lang).xlsx.writeBuffer());return;
  }
  if(op==="settlementExcel"){
    const x=result,title=x.kind==="NOTE"?tr("Customer credit note"):x.kind==="RECEIPT"?tr("Payment receipt"):tr("Balance allocation");
    const book=new Excel.Workbook(),sheet=book.addWorksheet(title);
    const applied=x.allocations.reduce((n:number,s:any)=>n+s.amountPaise,0);
    sheet.addRows([
      ["NAVIN BHARATI BOOK HOUSE",title,x.number],
      [tr("Customer"),x.debtor],[tr("Reference"),x.reference],[tr("Posted UTC"),x.posted.toISOString()],
      ...(x.source?[[tr("Original credit or payment"),x.source]]:[]),
      ...(x.invoice?[[tr("Adjusted invoice"),x.invoice],["SKU",tr("Credit INR")],...x.lines.map((l:any)=>[l.skuId,l.amountPaise/100])]:[]),
      [tr("Amount INR"),x.amountPaise/100],
      [tr("Invoice"),tr("Applied INR")],...x.allocations.map((s:any)=>[s.reference,s.amountPaise/100]),
      [tr("Total applied INR"),applied/100],
      ...(x.kind==="APPLY"?[]:[[tr("Unapplied at issue INR"),(x.amountPaise-applied)/100]]),
      ...(x.kind==="RECEIPT"&&x.principalPaise<x.amountPaise?[
        [tr("Principal reversed INR"),(x.amountPaise-x.principalPaise)/100],
        [tr("Remaining principal INR"),x.principalPaise/100],
        [tr("Currently unapplied INR"),x.remainingPaise/100],
        [tr("Above allocations are as originally issued.")],
      ]:[]),
      ...(x.kind==="NOTE"?[x.physicalReturn ? [tr("Physical return reference"),x.physicalReturn] : [tr("Commercial adjustment only. No cash refund or goods receipt.")]]:[])
    ]);
    sheet.columns.forEach(c=>{c.width=36;c.alignment={wrapText:true}});
    sheet.getRow(1).font={bold:true};
    sheet.pageSetup={fitToPage:true,fitToWidth:1,fitToHeight:0};
    res.attachment(x.number+".xlsx");res.send(await book.xlsx.writeBuffer());return;
  }
  if(op==="creditPickExcel"||op==="challanExcel"){
    const pick=op==="creditPickExcel";
    const {debtor,channel,stockFrom}=result;
    const lineRow=(l:{sku:string;title:string;quantity:number})=>[l.sku,l.title,l.quantity];
    const book=new Excel.Workbook(),sheet=book.addWorksheet(pick?tr("Picking list"):tr("Delivery challan"));
    const number=(pick?"PICK-":"DC-")+result.number+"-"+result.version;
    sheet.addRows([
     ["NAVIN BHARATI BOOK HOUSE",pick?tr("Picking list"):tr("Delivery challan"),number],
     [tr("Customer"),debtor,"PO",result.customerOrder],
     [tr("Quote"),"QUOTE-"+result.number,tr("Channel"),channel,tr("Fulfilment"),stockFrom??(channel==="ROUTED"?tr("Publisher direct"):"shop")],
     pick?[stockFrom??"Shop",tr("Remaining reserved copies"),tr("Check live balance before issue")]:[tr("Invoice reference"),result.reference,tr("Delivery proof"),result.proof],
     ["SKU",tr("Title"),tr("Units")],
     ...result.lines.map(lineRow),
     [tr("Total units"),"",result.lines.reduce((n:number,l:any)=>n+l.quantity,0)],
     ...result.cartons.flatMap((c:any)=>[[tr("Carton"),c.reference],...c.lines.map(lineRow)]),
     [tr("Prepared by"),"",tr(pick?"Checked by":"Received by")]
    ]);
    sheet.columns.forEach((col,i)=>{col.width=i===1?45:30;col.alignment={wrapText:true}});
    sheet.getRow(1).font={bold:true};
    sheet.pageSetup={orientation:"landscape",fitToPage:true,fitToWidth:1,fitToHeight:0};
    res.attachment(number+".xlsx");res.send(await book.xlsx.writeBuffer());return;
  }
  if(op==="creditQuoteExcel"||op==="packingSlipExcel"){
    const pack=op==="packingSlipExcel";
    const book=new Excel.Workbook(),sheet=book.addWorksheet(pack?tr("Packing slip"):tr("Quotation"));
    const number=(pack?"PACK-":"QUOTE-")+result.number;
    sheet.addRows([
      ["NAVIN BHARATI BOOK HOUSE",pack?tr("Packing slip"):tr("Quotation"),number],
      [tr("Reference"),result.reference,tr("Revision"),result.version,...(pack?[tr("Status"),result.state]:[])],
      [tr("Created UTC"),result.created.toISOString(),tr("Valid until UTC"),result.expires.toISOString()]
    ]);
    if(pack){
      const d=result.detail;
      sheet.addRows([...(d.plans??[d]).flatMap((p:any)=>[[tr("Location"),result.loc,tr("Recipe"),p.recipeId],
        [tr("Target"),p.target,tr("Already sealed"),p.sealed,tr("To pack"),p.quantity]]),
        ["SKU",tr("Title"),tr("Edition"),tr("Required"),tr("Free at request"),tr("Other plans")],
        ...d.components.map((c:any)=>[c.skuId,c.title,c.edition,c.required,c.free,c.allocated]),
        [tr("Bag identifiers"),tr("Recipe")],...result.labels.map((x:any)=>[x.bag,x.recipe]),
        [tr("Check the current request and independent inspection before release.")]]);
    }else{
      sheet.addRows([[tr("Customer"),result.debtor,tr("Due date"),result.dueDate],
        [tr("Terms"),result.terms],["SKU",tr("Quantity"),tr("Unit INR"),tr("Line INR"),tr("Title")],
        ...result.lines.map((l:any)=>[l.skuId,l.quantity,l.unitPaise/100,l.unitPaise*l.quantity/100,l.title]),
        [tr("Total INR"),result.invoice/100],[tr("Subject to stock availability and credit approval.")]]);
    }
    sheet.columns.forEach((col,i)=>{col.width=i===1?42:29;col.alignment={wrapText:true}});
    sheet.getRow(1).font={bold:true};
    sheet.pageSetup={orientation:"landscape",fitToPage:true,fitToWidth:1,fitToHeight:0};
    res.attachment(number+".xlsx");res.send(await book.xlsx.writeBuffer());return;
  }
  if(op==="requisitionPdf"||op==="requisitionExcel"){
    const x=result,h=x.snapshot;
    const rows=[
      ["NAVIN BHARATI BOOK HOUSE",tr("Internal requisition"),x.ref,tr("Version"),x.version],
      [tr("Generated IST"),x.generated,tr("State"),x.state],
      [tr("Draft"),x.draft,tr("Revision"),x.revision,tr("Updated UTC"),h.updated],
      [x.stale&&["SUBMITTED","APPROVED"].includes(x.state)?tr("STALE - DO NOT CONVERT"):tr("Check current revision before acting")],
      [tr("Source"),x.publisher??"warehouse",tr("Destination"),x.destination],
      [tr("Expected UTC"),x.expected_at.toISOString(),tr("Needed UTC"),x.needed_by.toISOString()],
      ["SKU",x.sku,x.title],
      [tr("At submission"),tr("Usable"),x.evidence.free,tr("Committed"),x.evidence.committed,tr("Other inbound"),x.evidence.legacyInbound],
      [tr("Target"),x.settings?.target??tr("Unknown"),tr("Pack"),x.settings?.pack??tr("Unknown"),tr("Minimum"),x.settings?.minimum??tr("Unknown")],
      [tr("Need"),h.need,tr("Timely"),h.timely,tr("Uncertain"),h.uncertain],
      [tr("Transfer"),h.transfer,tr("Purchase"),h.purchase,tr("Excess"),h.purchase==null?tr("Unknown"):h.purchase+h.transfer-h.need],
      [x.kind,tr("Requested copies"),x.quantity,tr("Received"),x.received,tr("Open"),x.cancelled_at?0:(x.amended??x.quantity)-x.received],
      ...(x.amended?[[tr("Current order"),x.cancelled_at?"CANCELLED":x.amended,tr("Current arrival UTC"),x.revised_eta.toISOString()]]:[]),
      ...(x.unit_cost?[[tr("Unit INR"),Number(x.unit_cost)/100,tr("Total INR"),Number(x.unit_cost)*x.quantity/100]]:[]),
      [tr("Linked document"),x.document??tr("None")],
      [tr("Latest draft"),x.current_revision,tr("Transfer"),x.current_transfer,tr("Purchase"),x.current_purchase],
      [tr("Latest timely"),x.current_timely,tr("Latest uncertain"),x.current_uncertain],
      [tr("Incoming at submission"),tr("Reference"),tr("Remaining"),tr("Expected UTC")],
      ...x.evidence.incoming.map((i:any)=>[i.kind,i.reference,i.remaining,i.expected_at]),
      [tr("Last ten movements at submission"),tr("Source"),tr("Units"),tr("Held change")],
      ...x.evidence.movements.map((m:any)=>[m.id,m.source,m.units,m.held]),
      [tr("State"),tr("Reviewer or maker"),"UTC",tr("Reason")],
      ...x.events.map((e:any)=>[e.state,e.actor,e.posted.toISOString(),e.reason])
    ];
    if(op==="requisitionExcel"){
      const wb=new Excel.Workbook(),sheet=wb.addWorksheet(tr("Requisition"));
      for(const row of rows)sheet.addRow(row);
      sheet.columns.forEach((col,i)=>{col.width=i===3?50:28;col.alignment={wrapText:true}});
      res.attachment(x.ref+".xlsx");res.send(await wb.xlsx.writeBuffer());
    }else{
      const doc=new PDFDocument({lang,margin:40});
      res.attachment(x.ref+".pdf");doc.pipe(res);
      for(const row of rows){
        if(doc.y>710)line(doc.addPage().fontSize(11),x.ref+" / "+tr("Revision")+" "+x.revision);
        line(doc.fontSize(10),row.join("  |  "));
      }
      doc.end();
    }
    return;
  }
  if(op==="purchasePdf"||op==="purchaseExcel"){
    const valued=result.totalCostPaise!==undefined;
    const title=result.closure?tr("CLOSED DRAFT • NOT PLACED"):result.state==="CANCELLED"?tr("CANCELLED - DO NOT RECEIVE"):!result.approver?tr("DRAFT • NOT PLACED"):valued?tr("Purchase order • Internal copy"):tr("Warehouse receiving list");
    const heading=[title,result.reference,result.publisher,result.destination,result.state];
    const columns=["SKU",tr("Ordered"),tr("Received"),tr("Open"),...(valued?[tr("Unit INR"),tr("Line INR"),tr("Invoice units"),tr("Invoice unit INR")]:[])];
    const rows=result.lines.map((x:any)=>[x.skuId,x.quantity,x.received,x.remaining,
      ...(valued?[x.unitCostPaise/100,x.unitCostPaise*x.quantity/100,x.invoiced,x.invoiceCostPaise==null?null:x.invoiceCostPaise/100]:[])]);
    const notes=result.receipts.map((x:any)=>[x.reference,x.at.toISOString(),x.sku,x.quantity,x.receiver]);
    const invoices=(result.splits??[]).flatMap((s:any)=>s.lines.map((x:any)=>[s.reference,s.invoiceDate,x.skuId,x.quantity,x.unitPaise/100,s.matched?tr("Matched"):tr("Waiting")]));
    const reviews=result.corrections.map((x:any)=>[x.document,x.proposer,x.reason,x.reviewer,x.approved==null?tr("Pending"):x.approved?tr("Approved"):tr("Declined"),x.decision]);
    const info=[tr("Arrival")+" "+new Date(result.expectedAt).toISOString(),tr("Revision")+" "+result.version,
      ...(result.closure?[result.closure.actor,result.closure.closedAt,result.closure.reason]:[]),
      ...(valued?[tr("Total INR")+" "+(result.totalCostPaise/100).toFixed(2),tr("Invoice")+" "+(result.invoice??(invoices.length?tr("split"):tr("pending")))]:[])];
    res.set("Cache-Control","private, no-store");
    if(op==="purchaseExcel"){
      const book=new Excel.Workbook();
      for(const [name,data] of [[tr("Order"),[heading,info,columns,...rows]],
        [tr("Goods receipts"),[[tr("Reference"),"UTC","SKU",tr("Units"),tr("Receiver")],...notes]],
        ...(valued?[[tr("Split invoices"),[[tr("Reference"),tr("Date"),"SKU",tr("Units"),tr("Unit INR"),tr("Status")],...invoices]],[tr("Invoice reviews"),[[tr("Document"),tr("Proposer"),tr("Reason"),tr("Reviewer"),tr("Decision"),tr("Reason")],...reviews]]]:[])] as [string,any[][]][]){
        const sheet=book.addWorksheet(name);
        sheet.addRows(data);
        sheet.columns.forEach(c=>{c.width=28});
        sheet.eachRow(row=>row.eachCell(cell=>{cell.alignment={wrapText:true}}));
      }
      res.attachment(result.reference+".xlsx");
      res.send(await book.xlsx.writeBuffer());
    }else{
      const doc=new PDFDocument({lang,margin:36});
      res.type("application/pdf").set("Content-Disposition",'inline; filename="'+result.reference+'.pdf"');
      doc.pipe(res);
      line(doc.fontSize(16),"Navin Bharati Book House");
      line(doc,title);
      line(doc.fontSize(11),heading.slice(1).join("  /  "));
      line(doc,info.join("  /  "));
      for(const row of [columns,...rows,[tr("Goods receipts")],[tr("Reference"),"UTC","SKU",tr("Units"),tr("Receiver")],...notes,...(invoices.length?[[tr("Split invoices")],[tr("Reference"),tr("Date"),"SKU",tr("Units"),tr("Unit INR"),tr("Status")],...invoices]:[]),...(reviews.length?[[tr("Invoice reviews")],[tr("Document"),tr("Proposer"),tr("Reason"),tr("Reviewer"),tr("Decision"),tr("Reason")],...reviews]:[])]){
        if(doc.y>700){doc.addPage();line(doc.fontSize(12),title+" / "+result.reference)}
        line(doc.fontSize(10),row.join("  |  "));
      }
      doc.end();
    }
    return;
  }
  if(["returnVoucher","guestReceipt","stationReceipt","guestBill","pdf"].includes(op)){
    return printSale(op,result,res,(res.req.query.lang??"en") as PrintLanguage);
  } else {
    const wb = new Excel.Workbook(),
      sheet = wb.addWorksheet("Invoices");
    sheet.addRow([
      "Number",
      "Location",
      "Posted",
      "Invoice paise",
      "Separate pickup",
    ]);
    for (const x of result.items)
      sheet.addRow([
        x.invoiceNumber,
        x.locationId,
        x.postedAt,
        x.totalPaise,
        x.separatePickup,
      ]);
    const controls = wb.addWorksheet("Control");
    for (const k of [
      "cashPaise",
      "cardPaise",
      "salesPaise",
      "costPaise",
      "reservedPickupPaise",
    ])
      controls.addRow([k, result[k]]);
    for (const [key,value] of Object.entries(result.supplier)) controls.addRow(["supplier."+key,value]);
    for (const [key,value] of Object.entries(result.bank)) controls.addRow(["bank."+key,value]);
    for (const [key,value] of Object.entries(result.physical)) controls.addRow(["physical."+key,value]);
    addRegisters(wb, result.register);
    res.attachment("controls.xlsx");
    res.send(await reportLanguage(wb,lang).xlsx.writeBuffer());
  }
}
