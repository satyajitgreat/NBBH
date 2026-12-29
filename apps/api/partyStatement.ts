import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {statementQuery,archiveQuery,partyStatement} from "../../packages/contracts/partyStatement.js";
import {check,uuid,type DB} from "./core.js";

// Normalize every source to the party's perspective. Positive means owed
// by the customer or owed to the supplier. Allocating an advance to a bill
// moves two accounts but must not reduce the net balance a second time.
const opening = `
  select 'OPENITEM:'||i.reference src,'Opening item' activity,i.reference ref,null::numeric portion
    from initial i
  union all select 'OPENREV:'||v.reference,'Opening correction',v.reference,null
    from opening_revisions v join initial i on v.item=i.reference
  union all select 'OPENPAY:'||p.reference,'Opening settlement',p.reference,null
    from opening_payments p join initial i on p.item=i.reference
  union all select 'OPENVOID:'||v.reference,'Settlement reversal',v.reference,null
    from opening_payment_voids v join opening_payments p on p.reference=v.payment join initial i on p.item=i.reference
  union all select 'ADVANCE:'||a.reference,a.kind,a.reference,null from carried a
  union all select 'ADVVOID:'||a.cancellation,'Advance reversal',a.cancellation,null from carried a where a.cancellation is not null`;
const customers = `
  select t.id::text,'Invoice',t.reference,null::numeric from trade t where t.debtor=$1
  union all select d.id::text,d.kind,d.reference,null from customer_documents d where d.debtor=$1
  union all select a.id::text,a.kind,a.reference,null from customer_actions a
    join customer_documents d on d.id=a.document_id where d.debtor=$1
  union all select c.id::text,c.kind,coalesce(c.reference,t.reference),null
    from collections c join trade t on t.id=c.trade_id where t.debtor=$1
  union all select r.id::text,'Collection reversal',r.reference,null
    from collection_reversals r join collections c on c.id=r.collection join trade t on t.id=c.trade_id where t.debtor=$1`;
const suppliers = `
  select 'SUPPLIER:'||e.id,e.kind,e.reference,null::numeric from supplier_entries e where e.publisher=$1
  union all select 'SPLIT:'||s.id,'Split invoice',s.reference,null from split_invoices s
    join procurement p on p.id=s.purchase_id where p.publisher=$1
  union all select 'CREDIT:'||c.case_id||case when c.seq=1 then '' else ':'||c.seq end,
    'Supplier credit',c.reference,null from publisher_credits c where c.publisher=$1
  union all select 'REVERSAL:'||s.id,'Invoice reversal',s.snapshot->>'reference',null from supplier_changes s
    join procurement p on p.id=s.purchase_id where p.publisher=$1
  union all select t.id::text,'Routed supply',t.reference,sum(l.quantity::numeric*l.cost_paise)
    from trade_lines l join trade t on t.id=l.trade_id
    -- Reconstruct the approved publisher as of the statement's IST cutoff.
    left join lateral (
      select c.publisher from route_checks c join route_findings f on f.proposal=c.id and f.approved
      where c.invoice=l.trade_id and c.sku=l.sku and c.kind='MAPPING'
        and ($5::date is null or f.reviewed < (($5::date+1)::timestamp at time zone 'Asia/Kolkata'))
      order by c.revision desc limit 1
    ) m on true
    where t.channel='ROUTED' and t.stock_from is null and t.confirmed_by is not null
      and coalesce(m.publisher,l.supplier_code)=$1 group by t.id
  union all select c.id::text,'Publisher setoff',coalesce(c.reference,c.id::text),p.amount
    from publisher_offsets p join collections c on c.id=p.collection where p.publisher=$1
  union all select r.id::text,'Setoff reversal',r.reference,u.amount
    from publisher_undos u join collection_reversals r on r.id=u.request where u.publisher=$1
  union all select j.source,'Purchase invoice',coalesce(reversed.bill,h.invoice,h.reference),null
    from journal j join procurement p on p.id::text=split_part(j.source,':',1)
    join procurement h on h.id=coalesce(p.parent_id,p.id)
    left join lateral (
      select a.snapshot->>'reference' bill
      from supplier_changes a join supplier_change_reviews r on r.request_id=a.id
      where a.purchase_id=h.id and a.split_id is null and a.snapshot->>'kind'='REVERSAL'
        and r.approved and r.decided>=j.at and a.snapshot->>'matched'='true'
      order by r.decided limit 1
    ) reversed on true
    where h.publisher=$1 and j.debit='GoodsClearing' and j.credit='Payable'`;

export async function statement(db:DB, input:unknown) {
  const {kind,code,start=null,end=null}=statementQuery.parse(input);
  check(!start||!end||start<=end,"INVALID_PERIOD",422);
  const customer=kind==="CUSTOMER";
  const party=await db.one(`select coalesce((
    select h.label from party_history h join control_reviews r on r.batch=h.batch
    where h.kind=p.kind and h.code=p.code and r.approved
      and ($3::date is null or r.reviewed < (($3::date+1)::timestamp at time zone 'Asia/Kolkata'))
    order by h.revision desc limit 1),p.code) as label,
    (now() at time zone 'Asia/Kolkata')::date::text as today
    from party_directory p where kind=$1 and code=$2`,kind,code,end);
  check(party,"PARTY_NOT_FOUND",404);
  const accounts=customer?["Receivable","CustomerCredits","CustomerFunds","CustomerDeposit"]:
    ["Payable","SupplierAdvances","SupplierPrepayment"];
  const data=await db.all(`
    with initial as (select reference from opening_items where code=$1 and kind=$2),
    carried as (select * from legacy_advance_entries where code=$1 and
      (debit=any($3::text[]) or credit=any($3::text[]))),
    sources as (${opening} union all ${customer?customers:suppliers}),
    lines as (
      select j.id,j.at,(j.at at time zone 'Asia/Kolkata')::date as day,s.activity,s.ref,
        coalesce(s.portion,j.amount) amount,
        (case when j.debit=any($3) then 1 else 0 end-case when j.credit=any($3) then 1 else 0 end)
          *coalesce(s.portion,j.amount)*$6::int delta
      from sources s join journal j on j.source=s.src
      where (j.debit=any($3) or j.credit=any($3))
        and ($5::date is null or j.at < (($5::date+1)::timestamp at time zone 'Asia/Kolkata'))
    )
    select null::text journal,null::text as day,null::text activity,null::text reference,'0' as amount,null::timestamptz as posted,null::bigint seq,
      coalesce(sum(delta),0)::text change from lines where day<$4::date
    union all
    (select id::text,day::text,activity,ref,amount::text,at,id,delta::text from lines
      where $4::date is null or day>=$4::date order by at,lines.id limit 10001) order by posted nulls first,seq`,
    code,customer?"AR":"AP",accounts,start,end,customer?1:-1);
  const openingBalance=Number(data.find(x=>x.journal===null).change);
  check(data.length<=10001,"NARROW_REPORT_DATES",422);
  let balance=openingBalance,increases=0,decreases=0;
  const seen=new Set<string>();
  const entries=data.filter(x=>x.journal!==null).map(x=>{
    check(!seen.has(x.journal),"AMBIGUOUS_PARTY_ENTRY");
    seen.add(x.journal);
    const change=Number(x.change),amount=Number(x.amount);
    balance+=change;
    increases+=Math.max(change,0);
    decreases+=Math.max(-change,0);
    check([change,amount,balance].every(Number.isSafeInteger),"REPORT_VALUE_LIMIT");
    return {journal:x.journal,day:x.day,reference:x.reference,activity:x.activity,amount,change,balance};
  });
  check([openingBalance,increases,decreases].every(Number.isSafeInteger),"REPORT_VALUE_LIMIT");
  // Compare current balances with the operational subledgers. A reserved
  // customer refund is unavailable for reuse but is still owed until paid.
  // Historical cutoffs cannot be certified against today's open documents.
  const control=end && end<party.today?null:await db.one(`select
    (coalesce((select sum(balance) from opening_due where kind=$2 and code=$1),0)
    -coalesce((select sum(balance) from legacy_advance_balances where kind=$3 and code=$1),0)
    ${customer?`
    +coalesce((select sum(outstanding) from exposure where debtor=$1 and confirmed_by is not null),0)
    -coalesce((select sum(remaining) from customer_balances where debtor=$1),0)
    -coalesce((select sum(a.amount) from customer_action_status a join customer_documents d on d.id=a.document_id
       where d.debtor=$1 and a.kind='REFUND' and a.state='AUTHORIZED'),0)`:`
    +coalesce((select sum(balance) from purchase_balances where publisher=$1),0)
    +coalesce((select sum(remaining) from route_payables where publisher=$1),0)
    -coalesce((select sum(balance) from available_advances where publisher=$1),0)`})::text net`,
    code,customer?"AR":"AP",kind+"_ADVANCE");
  const expected=control?Number(control.net):null;
  check(expected===null||Number.isSafeInteger(expected),"REPORT_VALUE_LIMIT");
  const revisions=await db.all(`select h.revision,h.label,b.reference,
    (r.reviewed at time zone 'Asia/Kolkata')::date::text as day
    from party_history h join control_batches b on b.id=h.batch join control_reviews r on r.batch=h.batch
    where h.kind=$1 and h.code=$2 and r.approved
    and ($3::date is null or r.reviewed >= ($3::date::timestamp at time zone 'Asia/Kolkata'))
    and ($4::date is null or r.reviewed < (($4::date+1)::timestamp at time zone 'Asia/Kolkata'))
    order by h.revision`,kind,code,start,end);
  // Physical events and reviewed amendments explain the posting history,
  // but are not journal entries. Never count a receipt as a supplier invoice.
  const history=customer ? [] : await db.all(`
    with claims as (
      select i.id,i.reference,i.sku,i.quantity,d.sent,d.reference dispatch
      from inspection_cases i join inspection_decisions k on k.case_id=i.id
      join procurement p on p.id=k.purchase_line
      join publisher_dispatches d on d.case_id=i.id
      where p.publisher=$1 and k.outcome='RETURN'
    ), events as (
      select p.created at_time, 'Purchase order' event, p.reference, p.reference as source,
        null::text sku,null::int quantity,null::bigint previous,null::bigint rate
        from procurement p where p.parent_id is null and p.publisher=$1
      union all select p.approved_at,'Order approved',p.reference,p.reference,null,null,null,null
        from procurement p where p.parent_id is null and p.publisher=$1 and p.approved_at is not null
      union all select n.at,'Goods received',n.reference,h.reference,p.sku,n.quantity,null,null
        from receiving_notes n join procurement p on p.id=n.po_id
        join procurement h on h.id=coalesce(p.parent_id,p.id) where h.publisher=$1
      union all select c.sent,'Return dispatched',c.dispatch,c.reference,c.sku,c.quantity,null,null
        from claims c
      union all select i.created,'Refused copies received',i.reference,c.reference,i.sku,i.quantity,null,null
        from claims c join rejection_receipts x on x.case_id=c.id join inspection_cases i on i.id=x.inspection
      union all select e.stamp,e.activity,e.ref,c.reference,c.sku,p.quantity,null,null
        from claims c join publisher_replacements p on p.case_id=c.id and p.publisher=$1
        left join replacement_reviews v on v.receipt=p.id
        left join replacement_resends a on a.receipt=p.id
        cross join lateral (values
          (p.received,'Replacement received',p.reference),
          (v.reviewed,case when v.approved then 'Replacement released' else 'Replacement rejected' end,p.reference),
          (a.sent,'Replacement sent back',a.reference)
        ) e(stamp,activity,ref) where e.stamp is not null
      union all select r.decided, coalesce(s.snapshot->>'kind','CREDIT')||
        case when r.approved then ' approved' else ' declined' end,
        coalesce(s.snapshot->>'reference',s.id::text),coalesce(s.snapshot->>'source',s.id::text),
        l->>'skuId',(l->>'quantity')::int,(l->>'previousPaise')::bigint,(l->>'unitPaise')::bigint
        from supplier_changes s join supplier_change_reviews r on r.request_id=s.id
        left join lateral jsonb_array_elements(s.snapshot->'lines') l on true
        where s.snapshot->>'publisher'=$1
    )
    select (at_time at time zone 'Asia/Kolkata')::date::text as day,event,reference,source,sku,quantity,
      previous::float8 "previousPaise",rate::float8 "unitPaise"
    from events where ($2::date is null or at_time >= ($2::date::timestamp at time zone 'Asia/Kolkata'))
      and ($3::date is null or at_time < (($3::date+1)::timestamp at time zone 'Asia/Kolkata'))
    order by at_time desc,reference,source,event,sku,quantity,previous,rate limit 10001`,code,start,end);
  check(history.length<=10000,"NARROW_REPORT_DATES",422);
  const report=partyStatement.parse({kind,code,expected,history,label:party.label,start,end,opening:openingBalance,increases,decreases,closing:balance,entries,revisions});
  // Schema order is canonical. Never include the preview token in archived data.
  const previewDigest=createHash("sha256").update("party-statement-v1\n").update(JSON.stringify(report)).digest("hex");
  return {...report,previewDigest};
}

export async function archive(db:DB,op:string,uid:string,b:any){
  if(op==="statementArchive"){
    const {kind,code,snapshot}=archiveQuery.parse(b);
    const records=await db.all(`select s.id,s.captured,s.report->>'start' as start,s.report->>'end' as end,
      s.maker=$3 as own,v.approved,v.decided
      from statement_snapshots s left join statement_verifications v using(id)
      where s.report->>'kind'=$1 and s.report->>'code'=$2 order by s.captured desc,s.id`,kind,code,uid);
    if(!snapshot)return {records,report:null};
    check(records.some(x=>x.id===snapshot.toLowerCase()),"SNAPSHOT_NOT_FOUND",404);
    const {report}=await db.one("select report from statement_snapshots where id=$1",snapshot);
    return {records,report};
  }
  if(op==="freezeStatement"){
    const {opening,closing,previewDigest,...query}=b;
    const {previewDigest:current,...report}=await statement(db,query);
    check(report.expected===null,"COMPLETED_DAY_REQUIRED",422);
    check(current===previewDigest && report.opening===opening && report.closing===closing,"RELOAD_STATEMENT");
    const id=uuid();
    await db.all("insert into statement_snapshots(id,maker,report) values($1,$2,$3)",id,uid,report);
    return {id};
  }
  const id=b.snapshot.toLowerCase();
  const row=await db.one("select maker,report from statement_snapshots where id=$1 for update",id);
  check(row,"SNAPSHOT_NOT_FOUND",404);
  check(row.maker!==uid,"INDEPENDENT_REVIEW",403);
  check(!await db.one("select from statement_verifications where id=$1",id),"ALREADY_REVIEWED");
  if(b.approve){
    const {kind,code,start,end,opening,closing}=row.report;
    check(b.opening===opening && b.closing===closing,"CUTOFF_BALANCE_MISMATCH");
    const fresh=partyStatement.parse(await statement(db,{kind,code,...(start?{start}:{}),end}));
    check(isDeepStrictEqual(row.report,fresh),"CUTOFF_CHANGED");
  }
  const saved=await db.one(`insert into statement_verifications(id,reviewer,evidence,opening,closing,approved)
    values($1,$2,$3,$4,$5,$6) on conflict do nothing returning id`,id,uid,b.evidence,b.opening,b.closing,b.approve);
  check(saved,"ALREADY_REVIEWED");
  return {id};
}
