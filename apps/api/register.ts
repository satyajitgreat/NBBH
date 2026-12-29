import {checkRegister} from "./routeChecks.js";
import {routeRegister} from "./routeAgreements.js";
import {collectionData} from "./collectionChanges.js";
import {tradeSchoolData} from "./tradeLinks.js";
import {commissionRecords,directory} from "./commissionControl.js";
import {attributionData} from "./attribution.js";
import {addCostSheets} from "./costSheets.js";
import {schoolData,schoolTabs} from "./schoolRegister.js";
import type Excel from "exceljs";
import type { DB } from "./core.js";
import {openPayments} from "./bank.js";
import {deliveryRegister,addDeliveryRegister} from "./deliveryRegister.js";
// Use the same gross balances for the Finance overview and workbook.
// Keep advances separate until an approved application reduces both sides.
export const supplierPositions = `
  select publisher,reference,invoice,billed,credited,paid,balance,'PO' origin from purchase_balances
  union all
  select code,reference,null,amount,0,amount-balance,balance,'AP' from opening_due where kind='AP'
  union all
  select r.publisher,t.reference,null,r.cost,0,r.applied,r.remaining,'ROUTED'
    from route_payables r join trade t on t.id=r.trade_id`;
export const supplierAdvances = `
  select publisher,reference,amount,balance,'ADVANCE' origin from available_advances
  union all
  select code,reference,amount,balance,'SUPPLIER_ADVANCE' from legacy_advance_balances
    where kind='SUPPLIER_ADVANCE' and cancellation is null`;

export async function registerData(db: DB) {
  const {tickets,bags,collections,returns,cancellations:schoolCancellations}=await schoolData(db);
  return {
    advances:await db.all(`select a.*,b.maker,r.reviewer,v.recorded reversed,vb.maker void_by,vr.reviewer void_check
 from legacy_advance_entries a left join legacy_advances l using(reference) left join advance_applications p using(reference)
 join control_batches b on b.id=coalesce(l.batch,p.batch) join control_reviews r on r.batch=b.id and r.approved
 left join advance_reversals v on v.reference=a.cancellation left join control_batches vb on vb.id=v.batch
 left join control_reviews vr on vr.batch=vb.id and vr.approved order by a.recorded,a.reference`),
    deliveries:await deliveryRegister(db),
    dockIssues:await db.all("select * from dock_issue_lines order by checked_at,carton,line_no"),
    waybills:await db.all(`select l.id,p.destination,p.reference,l.carrier,l.lr,l.mode,l.cartons,l.eta,l.effective_eta,l.updated_by,l.update_reason,
      (select count(*)::int from dock_cartons c join dock_checks x on c.id=x.carton where c.load_id=l.id) checked
      from current_loads l join procurement p on p.id=l.purchase_id order by l.effective_eta,l.id`),
    supplierBalances:await db.all(supplierPositions+" order by publisher,reference,origin"),
    supplierAdvances:await db.all(supplierAdvances+" order by publisher,reference,origin"),
    bankEvidence:await db.all(`select d.*,to_char(d.value_date,'YYYY-MM-DD') day_ist,s.reason import_note from supplier_bank_status d join supplier_statements s on d.statement_id=s.id order by d.imported,d.reference,d.id`),
    bankUnmatched:await db.all(openPayments),
    attribution:await attributionData(db),eventResults:await db.all("select * from event_cost_results order by loc"),
    shortageDrafts: await db.all(
      `select s.*,p.target,p.pack,p.minimum_order,p.needed_by,p.plan_version current_plan,p.threshold,p.enabled,p.seasonal,
          b.title,coalesce(x.units-x.held,0) usable,coalesce(d.waiting,0) committed,
          p.inbound+coalesce(i.timely,0)::int current_inbound,coalesce(i.uncertain,0)::int current_uncertain,
          to_char(now() at time zone 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') generated
       from shortages s join effective_policy p using(loc,sku) join products b using(sku)
       left join stock x using(loc,sku) left join backorder_demand d using(loc,sku)
       left join lateral (
         select sum(remaining) filter(where expected_at between now() and p.needed_by) timely,
          sum(remaining) filter(where expected_at<now() or p.needed_by is null or expected_at>p.needed_by) uncertain
         from incoming_lines where destination=s.loc and sku=s.sku
       ) i on true order by s.loc,s.sku`),
    incoming: await db.all(
      `select i.*,s.id,s.revision,p.needed_by,
        case when expected_at<now() then 'OVERDUE' when p.needed_by is null then 'NO DEADLINE'
          when expected_at>p.needed_by then 'LATE' else 'TIMELY' end status
       from incoming_lines i left join effective_policy p on (p.loc,p.sku)=(i.destination,i.sku)
       left join shortages s on (s.loc,s.sku)=(i.destination,i.sku)
       order by i.destination,i.sku,i.expected_at,i.reference`),
    reviews: await db.all(
      `select i.number,i.loc,w.due_at,w.escalate_at,case when b.cancelled then 'CANCELLED' when b.complete then 'COLLECTED' else w.priority end state,b.outstanding,w.reviewer,w.note,w.reviewed_at from pickup_watch w join invoices i on i.id=w.invoice join pickup_balances b using(invoice) order by w.due_at`,
    ),
    notes: await db.all(
      `select i.number,r.* from pickup_reviews r join invoices i on i.id=r.invoice order by r.reviewed_at`,
    ),
    allocations: await db.all(
      `select i.number,r.loc,r.sku,x.units,x.source,x.allocated_at from pos_allocations x join pos_reservations r using(invoice,line_no) join invoices i on i.id=x.invoice order by x.id`,
    ),
    releases: await db.all(
      `select i.number,x.version,x.issued_by,x.issued_at,x.amount,x.remaining,r.sku,l.units from pos_releases x join invoices i on i.id=x.invoice join pos_release_lines l using(invoice,version) join pos_reservations r using(invoice,line_no) order by x.issued_at,l.line_no`,
    ),
    pickups:
      await db.all(`select i.number,i.loc,i.uid,p.created,i.total,r.sku,r.units,r.issued,r.allocated,r.loc bin,s.issued_by,s.issued_at,c.cancelled_at,c.amount::float8 "refundPaise"
    from pos_pickups p join invoices i on i.id=p.invoice join pickup_readiness r on r.invoice=i.id left join pos_issues s on s.invoice=i.id left join pos_cancellations c on c.invoice=p.invoice order by p.created,r.line_no`),
    cancellations: await db.all(
      `select i.number,i.loc,p.created,c.cancelled_at,c.cancelled_by,c.reason,c.amount,c.version,c.request,d.reviewer,d.decided_at,d.reason decision_reason,i.shift payment_shift,c.shift paying_shift,e.proof exception_proof,e.reason exception_reason,e.reviewer exception_by from pos_cancellations c join invoices i on i.id=c.invoice join pos_pickups p using(invoice) left join pickup_refund_decisions d on d.request=c.request left join pickup_card_exceptions e on e.request=c.request order by c.cancelled_at`,
    ),
    depositChanges:await db.all("select * from deposit_changes order by created"),
    deposits:await db.all("select * from deposit_register order by created"),
    payouts:await db.all("select * from payout_register order by requested,id"),
    shiftHistory:await db.all("select * from shift_reviews order by shift,revision"),
    cashMoves:await db.all("select * from cash_handover order by number"),
    cashCounts:await db.all("select * from drawer_counts order by shift,attempt"),
    drawers:await db.all(`select s.id,s.uid,s.loc,s.opening,s.counted,s.transfers,s.expected,s.latest,s.payouts,s.status,s.investigator,s.unmatched,
      coalesce((select sum(amount-card) from receipts where shift=s.id),0) gross,
      coalesce((select sum(f.amount) from return_drawers f where f.refund_shift=s.id and f.approved is not null),0) returns,
      coalesce((select sum(c.amount) from pos_cancellations c where c.shift=s.id),0) cancelled
      from shift_control s where s.closed is not null order by s.started,s.id`),
    schoolCancellations,
    tickets,
    bags,
    collections,
    returns,
    policies:await db.all("select * from return_policy_register order by debtor,effective"),
    routeChecks:await checkRegister(db),routeTerms:await routeRegister(db),tradeSchools:await tradeSchoolData(db),collectionHistory:await collectionData(db),
    commission:await commissionRecords(db),directory:await directory(db),
    accounting:await db.all("select * from accounting_register order by ends,reference"),
    fees:await db.all("select q.reference,i.loc school,a.* from commission_activity a join invoices i on i.id=a.invoice join accounting_requests q on q.id=a.agreement order by seq"),
    routes:await db.all("select m.*,j.reference,j.direction,j.amount,cur.account active_account,cur.rail active_rail,cur.revision,b.maker,b.reason,r.reviewer,r.reason decision from bank_routes m join current_routes cur using(journal_id) join bank_book j on m.journal_id=j.id left join bank_maps b on b.id=m.mapping left join bank_map_reviews r on r.mapping=m.mapping order by m.journal_id"),
    legacyCosts:await db.all("select * from allocation_register order by reference"),
    costs:await db.all("select h.*,i.number,i.loc from cost_history h join invoices i on i.id=h.invoice order by h.id"),
    terms:await db.all("select * from publisher_term_register order by reference"),
    quoted:await db.all("select p.reference,p.publisher,p.sku,c.*,t.reference term,p.unit_cost,p.received,p.invoiced from purchase_costs c join procurement p on p.id=c.purchase left join publisher_terms t on t.id=c.term order by p.reference"),
    bankChanges:await db.all("select * from bank_change_register order by reference"),
    bankRows:await db.all("select * from bank_register order by date,batch,reference"),
    bankOpen:await db.all("select * from bank_open order by date,reference"),
    customerActions:await db.all("select * from action_details order by created,id"),
    settlements:await db.all("select * from customer_register order by created,id"),
    exceptions:await db.all(
      `select w.reference,w.detail->>'debtor' debtor,e.amount,e.expires,p.actor,p.reason,a.actor reviewer,
       a.state,a.reason decision,h.excess from credit_exceptions e join work_requests w on w.id=e.request_id
       join work_decisions p on p.request_id=w.id and p.version=e.version
       left join work_decisions a on a.request_id=w.id and a.version=e.version+1
       left join credit_holds h on h.request_id=w.id and h.exception_version=e.version order by w.number,e.version`),
    cartons:await db.all(
      `select t.debtor,t.reference invoice,c.reference carton,x->>'skuId' sku,(x->>'quantity')::int quantity
       from delivery_cartons c join trade t on t.id=c.invoice_id cross join lateral jsonb_array_elements(c.lines) x
       order by t.debtor,t.reference,c.reference,sku`),
    openingReceivables:await db.all("select code,reference,balance from opening_due where kind='AR' order by code,reference"),
    creditBalances:await db.all(
      `select d.id,d.credit_limit,coalesce(e.debt,0) debt,coalesce(e.custody,0) custody,
       coalesce(h.reserved,0) reserved,d.credit_limit-coalesce(e.debt,0)-coalesce(h.reserved,0) available
       from debtors d left join (select debtor,sum(outstanding) debt,sum(custody) custody from (
         select debtor,outstanding,custody from exposure where confirmed_by is not null
         union all select code,balance,0 from opening_due where kind='AR'
       ) due group by debtor) e on e.debtor=d.id
       left join (select debtor,sum(amount) reserved from credit_reserved group by debtor) h on h.debtor=d.id
       order by d.id`),
    backorders:await db.all(
      `select w.detail->>'debtor' debtor,w.customer_order,w.reference,w.state,w.detail->>'channel' channel,
       l.sku,l.remaining,p.available,p.unallocated,w.detail->>'dueDate' due from current_requests w join credit_remaining l on w.id=l.request_id
       left join credit_picks p on p.request_id=w.id and p.sku=l.sku where w.state in ('ACCEPTED','CREDIT_REVIEW','CREDIT_APPROVED','CREDIT_DECLINED','RESERVED','PARTIAL') and l.remaining>0 order by debtor,w.number,l.sku`),
    statement:await db.all(
      `with carried as (
       select i.code,i.reference invoice,i.reference document,'OPENITEM:'||i.reference src,'OPENING' kind from opening_items i where i.kind='AR'
       union all select i.code,i.reference,r.reference,'OPENREV:'||r.reference,'OPENING_CORRECTION'
         from opening_revisions r join opening_items i on i.reference=r.item where i.kind='AR'
       union all select i.code,i.reference,p.reference,'OPENPAY:'||p.reference,'OPENING_PAYMENT'
         from opening_payments p join opening_items i on i.reference=p.item where i.kind='AR'
       union all select i.code,i.reference,v.reference,'OPENVOID:'||v.reference,'PAYMENT_REVERSAL'
         from opening_payment_voids v join opening_payments p on p.reference=v.payment join opening_items i on i.reference=p.item where i.kind='AR'
       union all select code,item,reference,'ADVANCE:'||reference,kind from legacy_advance_entries where credit='Receivable'
       union all select code,item,cancellation,'ADVVOID:'||cancellation,'ADVANCE_REVERSAL' from legacy_advance_entries where credit='Receivable' and cancellation is not null
       ), entries as (
       select t.debtor,t.reference invoice,t.reference document,coalesce(j.at,t.at) at,t.id,'INVOICE' kind,t.invoice delta
       from trade t left join journal j on j.source=t.id::text and j.debit='Receivable' and j.credit='Sales' where t.confirmed_by is not null
       union all select c.code,c.invoice,c.document,j.at,null::uuid,c.kind,case when j.debit='Receivable' then j.amount else -j.amount end
         from carried c join journal j on j.source=c.src
       union all select t.debtor,t.reference,c.reference,c.at,c.id,c.kind,-c.amount from collection_events c
       join trade t on t.id=c.trade_id where c.verifier is not null and c.kind in ('BANK','COLLECT')
       union all select d.debtor,t.reference,d.reference,r.posted,d.id,d.kind,-s.amount from customer_splits s join trade t on t.id=s.trade_id
       join customer_documents d on d.id=s.document_id join customer_reviews r using(document_id) where r.approved
       union all select t.debtor,t.reference,v.reference,v.reviewed,v.id,'REVERSAL',s.amount from customer_reversals v
       join reversal_splits s on s.action_id=v.id join trade t on t.id=s.trade_id)
       select *,sum(delta) over(partition by debtor order by at,id,invoice,document) balance from entries order by debtor,at,id,invoice,document`),
    creditActivity:await db.all(
      `select t.debtor,t.reference,c.reference payment,c.kind,c.amount,c.creator,c.verifier,c.proof,c.at
       from collection_events c join trade t on t.id=c.trade_id where c.verifier is not null
       order by t.debtor,c.at,c.id`),
    trade: await db.all(
      "select e.*,(select stock_from from trade where id=e.id) stock_from,e.due_date::text as due_date,t.lines,greatest(0,(now() at time zone 'Asia/Kolkata')::date-e.due_date) as age from exposure e join trade_totals t on t.trade_id=e.id where confirmed_by is not null order by reference",
    ),
  };
}
export function addRegisters(wb: Excel.Workbook, data: any) {
  const tab = (name: string, columns: string[]) => {
    const w = wb.addWorksheet(name);
    w.addRow(columns);
    w.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    w.getRow(1).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF075840" },
    };
    w.columns.forEach((x) => (x.width = 18));
    return w;
  };
  addDeliveryRegister(tab,data.deliveries);
  const carriers=tab("Carrier arrivals",["Site","Carrier","LR","Purchase","Handover","Cartons","Checked","Unchecked","Original ETA IST","Latest ETA IST","Last update by","Reason","Load ID"]);
  const ist=(t:Date)=>new Date(t.getTime()+19800000).toISOString().slice(0,16).replace("T"," ");
  for(const x of data.waybills) carriers.addRow([x.destination,x.carrier,x.lr,x.reference,x.mode,x.cartons,x.checked,x.cartons-x.checked,ist(x.eta),ist(x.effective_eta),x.updated_by,x.update_reason,x.id]);
  const dockCases=tab("Carton exceptions",["Site","Carrier","LR","Carton","Line","PO","Publisher","Reported UTC","Reported by","Issue","Set aside","Returned","Received on recount","Open","Awaiting review","Carton ID"]);
  const dockHistory=tab("Carton decisions",["Carton ID","Line","Action","Copies","SKU","Evidence","Submitted by","Reason","Submitted UTC","Decision","Reviewer","Reason for decision","Reviewed UTC","Receipt"]);
  for(const x of data.dockIssues) {
    dockCases.addRow([x.loc,x.carrier,x.lr,x.ordinal,x.line_no,x.purchase_ref,x.publisher,x.checked_at.toISOString(),x.reported_by,x.description,x.quantity,x.resolved-x.recounted,x.recounted,x.remaining,x.pending,x.carton]);
    for(const h of x.history)dockHistory.addRow([x.carton,x.line_no,h.action,h.quantity,h.skuId,h.reference,h.actor,h.reason,
      new Date(h.created).toISOString(),h.approved===null?"Pending":h.approved?"Accepted":"Declined",h.reviewer,h.decision,h.decided?new Date(h.decided).toISOString():null,h.receipt]);
  }
  const balances=tab("Supplier balances",["Publisher","Reference","Invoice","Billed INR","Credits INR","Paid or allocated INR","Balance INR","Kind"]);
  for(const x of data.supplierBalances)balances.addRow([x.publisher,x.reference,x.invoice,Number(x.billed)/100,Number(x.credited)/100,Number(x.paid)/100,Number(x.balance)/100,x.origin]);
  const prepayments=tab("Supplier prepayments",["Publisher","Reference","Original INR","Available INR","Kind"]);
  for(const x of data.supplierAdvances)prepayments.addRow([x.publisher,x.reference,Number(x.amount)/100,Number(x.balance)/100,x.origin]);
  const supplierBank=tab("Supplier bank",["Statement","Reference","Date IST","Publisher","Invoice","Debit INR","ERP INR","Status","Imported by","Import note","Proposed by","Approved by","Reviewed by","Review UTC","Review note","Payment invoices","Invoice source"]);
  for(const x of data.bankEvidence)supplierBank.addRow([x.statement_ref,x.reference,x.day_ist,x.publisher,x.invoice,Number(x.amount)/100,
    x.posted_amount===null?null:Number(x.posted_amount)/100,x.state,x.importer,x.import_note,x.proposer,x.approver,x.reviewer,x.reviewed?.toISOString(),x.reason,x.ledger_invoice,x.document_source]);
  const open=tab("Unmatched payments",["Reference","Publisher","Invoice","ERP INR"]);
  for(const x of data.bankUnmatched)open.addRow([x.reference,x.publisher,x.invoice,x.amountPaise/100]);
  for(const sheet of [balances,prepayments,supplierBank,open,dockCases,dockHistory,carriers]){
    sheet.views=[{state:"frozen",ySplit:1}];
    sheet.autoFilter={from:{row:1,column:1},to:{row:1,column:sheet.columnCount}};
    sheet.columns.forEach((col,i)=>{
      const title=String(sheet.getCell(1,i+1).value);
      col.width=title.includes("note")?50:24;
      if(title.endsWith("INR"))col.numFmt='#,##0.00;[Red]-#,##0.00;0.00';
    });
  }
  addCostSheets(tab,data.attribution,data.eventResults);
  const drafts=tab("Restock drafts",["Draft","Revision","Generated IST","Last change UTC","Location","SKU","Title",
    "Usable","Promised","Timely","Uncertain","Target","Need","Transfer","Minimum","Pack","Purchase","Excess","Projected free","Status","Needed UTC"]);
  drafts.views=[{state:"frozen",ySplit:1,xSplit:2}];
  drafts.getColumn(7).width=34;
  for(const r of data.shortageDrafts){
    const net=r.usable+Number(r.current_inbound)-Number(r.committed);
    const stale=r.current_plan!==r.plan_version || r.timely!==r.current_inbound ||
      r.uncertain!==r.current_uncertain || (r.target!=null && ((!r.enabled||r.seasonal&&r.usable>r.threshold)&&!Number(r.committed)?0:Math.max(0,r.target-net))!==r.need);
    const ready=!stale && r.target!=null && r.purchase!=null;
    drafts.addRow([r.id,r.revision,r.generated,r.updated,r.loc,r.sku,r.title,r.usable,Number(r.committed),
      r.current_inbound,r.current_uncertain,r.target,stale?null:r.need,ready?r.transfer:null,r.minimum_order,r.pack,
      ready?r.purchase:null,ready?r.purchase+r.transfer-r.need:null,ready?net+r.transfer+r.purchase:null,
      stale?"REFRESH":ready?"DRAFT ONLY":"SET TARGET",r.needed_by]);
  }
  const incoming=tab("Incoming supply",["Draft","Revision","Location","SKU","Source","Reference","Remaining","Due UTC","Needed UTC","Timing"]);
  for(const r of data.incoming)incoming.addRow([r.id,r.revision,r.destination,r.sku,r.kind,r.reference,r.remaining,r.expected_at,r.needed_by,r.status]);
  const drawers=tab("Drawer control",["Shift","Location","Cashier","Opening INR","Cash receipts INR","Returns INR","Pickup refunds INR","Expected INR","Counted INR","Shortage INR","Net transfers INR","Paid expenses INR","Latest count INR","Latest shortage INR","Sign-off status","Investigator","Unmatched drops"]);
  for(const row of data.drawers) {
    const expected=Number(row.expected);
    drawers.addRow([row.id,row.loc,row.uid,Number(row.opening)/100,Number(row.gross)/100,
      Number(row.returns)/100,Number(row.cancelled)/100,expected/100,
      row.counted===null?null:Number(row.counted)/100,row.counted===null?null:(expected-Number(row.counted))/100,Number(row.transfers)/100,Number(row.payouts)/100,Number(row.latest)/100,(expected-Number(row.latest))/100,row.status,row.investigator,row.unmatched.join(", ")]);
  }
  const payouts=tab("Cash payouts",["Shift","Location","Cashier","Reference","Payee","INR","Purpose","Requested","Status","Reviewer","Decision","Reviewed","Completed by","Receipt","Outcome","Completed","Journal"]);
  for(const x of data.payouts)payouts.addRow([x.shift,x.loc,x.uid,x.reference,x.payee,x.amountPaise/100,x.reason,x.requested,x.state,x.reviewer,x.decision,x.reviewed,x.actor,x.proof,x.outcome,x.completed,x.journalId]);
  const signoffs=tab("Shift reviews",["Shift","Revision","Actor","Action","Evidence","Reason","Count number","Expected INR","Counted INR","Shortage INR","Recorded"]);
  for(const x of data.shiftHistory){
    signoffs.addRow([x.shift,x.revision,x.actor,x.action,x.proof,x.reason,x.attempt,Number(x.expected)/100,Number(x.counted)/100,(Number(x.expected)-Number(x.counted))/100,x.recorded]);
  }
  const custody=tab("Cash handovers",["Number","Reference","Shift","From","Destination shift","To","Amount INR","Offered","Reason","Signed by","Signed at","Decision","Evidence"]);
  for(const x of data.cashMoves)custody.addRow([x.number,x.reference,x.sender,x.maker,x.recipient,x.receiver??"Safe",Number(x.amount)/100,x.created,x.reason,x.signer,x.signed,x.accepted===null?"Pending":x.accepted?"Received":"Declined",x.evidence]);
  const deposits=tab("Safe deposits",["Reference","Location","Amount INR","Drops","Maker","Proof","Decision","Reviewer","Evidence","Bank journal"]);
  for(const d of data.deposits)deposits.addRow([d.reference,d.loc,d.amountPaise/100,data.cashMoves.filter((m:any)=>d.members.includes(m.id)).map((m:any)=>m.number).join(", "),d.maker,d.reason,d.approved===null?"Pending":d.approved?"Approved":"Declined",d.reviewer,d.evidence,d.journalId]);
  const corrections=tab("Deposit corrections",["Deposit","Correction","Reason","Requested by","Created","Decision","Reviewer","Evidence","Reviewed","Offset journal"]);
  for(const x of data.depositChanges)corrections.addRow([data.deposits.find((d:any)=>d.id===x.deposit)?.reference,x.reference,x.reason,x.maker,x.created,x.approved===null?"Pending":x.approved?"Approved":"Declined",x.reviewer,x.decision,x.reviewed,x.adjustment]);
  const pieces=tab("Denominations",["Shift","Attempt","Counted by","Counted","Reason","Total INR","Value INR","Pieces"]);
  for(const x of data.cashCounts)for(const p of x.pieces.length?x.pieces:[{valuePaise:0,quantity:0}])pieces.addRow([x.shift,x.attempt,x.actor,x.recorded,x.reason,Number(x.total)/100,p.valuePaise/100,p.quantity]);
  const watch = tab("Pickup review", [
    "Invoice",
    "Location",
    "Review UTC",
    "Escalation UTC",
    "Status",
    "Balance INR",
    "Reviewer",
    "Latest note",
    "Reviewed UTC",
  ]);
  for (const x of data.reviews)
    watch.addRow([
      x.number,
      x.loc,
      x.due_at.toISOString(),
      x.escalate_at.toISOString(),
      x.state,
      Number(x.outstanding) / 100,
      x.reviewer,
      x.note,
      x.reviewed_at?.toISOString(),
    ]);
  const notes = tab("Review history", [
    "Invoice",
    "Revision",
    "Reviewer",
    "Note",
    "Reviewed UTC",
    "Balance at review INR",
  ]);
  for (const x of data.notes)
    notes.addRow([
      x.number,
      x.revision,
      x.reviewer,
      x.note,
      x.reviewed_at.toISOString(),
      Number(x.remaining) / 100,
    ]);
  const allocations = tab("Backorder allocations", [
    "Invoice",
    "Location",
    "SKU",
    "Units",
    "Stock reference",
    "Allocated UTC",
  ]);
  for (const row of data.allocations)
    allocations.addRow([
      row.number,
      row.loc,
      row.sku,
      row.units,
      row.source,
      row.allocated_at.toISOString(),
    ]);
  const history = tab("Pickup releases", [
    "Invoice",
    "Code version",
    "Issued UTC",
    "Employee",
    "SKU",
    "Units",
    "Released INR (first line)",
    "Remaining INR (first line)",
  ]);
  const visits = new Set();
  for (const x of data.releases) {
    const key = x.number + "-" + x.version;
    history.addRow([
      x.number,
      x.version,
      x.issued_at.toISOString(),
      x.issued_by,
      x.sku,
      x.units,
      visits.has(key) ? null : Number(x.amount) / 100,
      visits.has(key) ? null : Number(x.remaining) / 100,
    ]);
    visits.add(key);
  }
  const pickups = tab("Paid pickups", [
    "Invoice",
    "Location",
    "Cashier",
    "Paid UTC",
    "Invoice INR (first line)",
    "SKU",
    "Units",
    "Stock location",
    "Status",
    "Issued by",
    "Final issue UTC",
    "Units issued",
    "Ready for pickup",
    "Waiting for stock",
    "Cancellation refund INR",
  ]);
  const seen = new Set();
  for (const x of data.pickups) {
    pickups.addRow([
      x.number,
      x.loc,
      x.uid,
      x.created.toISOString(),
      seen.has(x.number) ? null : Number(x.total) / 100,
      x.sku,
      x.units,
      x.bin,
      x.cancelled_at
        ? "Cancelled"
        : x.issued === x.units
          ? "Issued"
          : x.issued
            ? "Partial"
            : x.allocated < x.units
              ? "Backorder"
              : "Reserved",
      x.issued_by,
      x.issued_at?.toISOString(),
      x.issued,
      x.cancelled_at ? 0 : x.allocated - x.issued,
      x.cancelled_at ? 0 : x.units - x.allocated,
      x.cancelled_at && !seen.has(x.number) ? Number(x.refundPaise) / 100 : null,
    ]);
    seen.add(x.number);
  }
  const cancelled = tab("Cancellations", [
    "Invoice",
    "Location",
    "Paid UTC",
    "Cancelled UTC",
    "Cancelled by",
    "Reason",
    "Refund INR",
    "Code version",
    "Request ID",
    "Approved by",
    "Approved UTC",
    "Approval reason","Payment shift","Refund shift","Card exception","Exception reason","Verified by",
  ]);
  for (const x of data.cancellations)
    cancelled.addRow([
      x.number,
      x.loc,
      x.created.toISOString(),
      x.cancelled_at.toISOString(),
      x.cancelled_by,
      x.reason,
      Number(x.amount) / 100,
      x.version,
      x.request,
      x.reviewer,
      x.decided_at?.toISOString(),
      x.decision_reason,x.payment_shift,x.paying_shift,x.exception_proof,x.exception_reason,x.exception_by,
    ]);
  schoolTabs(tab,{tickets:data.tickets,bags:data.bags,collections:data.collections,returns:data.returns,cancellations:data.schoolCancellations});
  const windows=tab("Return policies",["Party","Reference","Effective IST","Days","Late requests","State","Proposed by","Terms","Reviewer","Decision"]);
  for(const p of data.policies)windows.addRow([p.debtor,p.reference,p.effective,p.days,p.allowException,p.state,p.maker,p.reason,p.reviewer,p.decision]);
  const exchange=tab("Exchanges",["Return","Original","Replacement","SKU","Units","Unit INR","Replacement INR","Credit applied INR","State","Policy","Return deadline","Exception"]);
  for(const a of data.customerActions)if(a.replacement)a.replacement.lines.forEach((l:any,i:number)=>exchange.addRow([a.reference,a.original,a.replacement.reference,l.skuId,l.quantity,l.unitPaise/100,i?null:a.replacement.invoice/100,i?null:a.appliedPaise/100,a.state,a.policy,a.deadline,a.exception]));
  const requests=tab("Accounting decisions",["Reference","School","From","Through IST","Basis points","Fixed INR","Cap INR","Excluded SKUs","Eligible INR","Returned INR","Commission INR","Entries","Journal total paise","Status","Maker","Reason","Reviewer","Evidence","Other events","Original journal","Original INR","Corrected INR"]);
  for(const q of data.accounting)requests.addRow([q.reference,q.school,q.starts,q.ends,q.bps,q.fixedPaise&&q.fixedPaise/100,q.capPaise&&q.capPaise/100,q.excluded.join(", "),q.eligiblePaise/100,q.returnedPaise/100,q.commissionPaise/100,q.journalId?null:q.entries,q.journalId?null:q.totalPaise,q.state,q.maker,q.reason,q.reviewer,q.decision,q.additional.join(", "),q.journalId,q.originalPaise&&q.originalPaise/100,q.replacementPaise&&q.replacementPaise/100]);
  const versions=tab("Commission balances",["Reference","School","Payee","State","Previous","Successor","From IST","Effective through","Accrued paise","Reserved paise","Paid paise","Balance paise"]);
  for(const x of data.accounting)if(x.school)versions.addRow([x.reference,x.school,x.payee,x.state,x.previousReference,x.successor,x.starts,x.effectiveEnd,x.commissionPaise,x.reservedPaise,x.paidPaise,x.balancePaise]);
  const payments=tab("Commission transfers",["Reference","Agreement","School","Payee","Paise","State","Requested UTC","Maker","Reason","Reviewer","Reviewed UTC","Decision","Completed UTC","Actor","Outcome","Proof","Journal","Revised paise","Recovered paise","Net paid paise","Current proof","Current journal"]);
  for(const p of data.commission.payments)payments.addRow([p.reference,p.contract,p.school,p.payee,Number(p.amount),p.state,p.created,p.maker,p.reason,p.reviewer,p.reviewed,p.decision,p.completed,p.actor,p.outcome,p.proof,p.journal_id,p.state==="PAID"?p.grossPaise:null,p.recoveredPaise,p.state==="PAID"?p.netPaise:null,p.activeProof,p.activeEntry]);
  const feeChanges=tab("Commission corrections",["Reference","Voucher","Agreement","Beneficiary","Action","State","Original journal","Original paise","Entered paise","Proof","Maker","Reason","Created UTC","Reviewer","Decision","Reviewed UTC","Reversal or receipt","Replacement journal","Recovery ID"]);
  for(const a of data.commission.changes)feeChanges.addRow([a.reference,a.voucher,a.contract,a.payee,a.kind,a.state,a.original,a.previousPaise,a.amountPaise,a.proof,a.maker,a.reason,a.created,a.reviewer,a.decision,a.reviewed,a.entry,a.replacement,a.recovery]);
  const recovered=tab("Recovery receipts",["ID","Voucher ID","Reference","Active proof","Active journal","Net receipt paise"]);
  for(const r of data.commission.recoveries)recovered.addRow([r.id,r.payment,r.reference,r.proof,r.journalId,r.amountPaise]);
  const assignments=tab("School trade links",["Reference","Account","Invoice ID","School code","Event","Revision","State","Maker","Reason","Created UTC","Reviewer","Decision","Reviewed UTC","Academic year beginning"]);
  for(const h of data.tradeSchools.history)assignments.addRow([h.reference,h.debtor,h.invoice,h.code,h.event,h.revision,h.state,h.maker,h.reason,h.created,h.reviewer,h.decision,h.reviewed,h.eventYear]);
  const supplies=tab("School trade exposure",["Invoice","Account","Channel","School code","Event","Link","Posted UTC","Evidence","Authority","Invoice paise","Cost paise","Collected paise","Remitted paise","Custody paise","Outstanding paise","Invoice ID","Publisher set-off paise"]);
  for(const s of data.tradeSchools.invoices)supplies.addRow([s.reference,s.debtor,s.channel,s.code,s.event,s.assignment,s.at,s.proof,s.authority,s.invoicePaise,s.costPaise,s.collectedPaise,s.remittedPaise,s.custodyPaise,s.outstandingPaise,s.id,s.offsetPaise]);
  const directoryHistory=tab("School link history",["Reference","Event","School code","Name","Year starting","Revision","State","Maker","Reason","Created UTC","Reviewer","Decision","Reviewed UTC"]);
  for(const s of data.directory.links)directoryHistory.addRow([s.reference,s.event,s.code,s.name,s.year,s.revision,s.state,s.maker,s.reason,s.created,s.reviewer,s.decision,s.reviewed]);
  const fees=tab("Commission activity",["Reference","School","Posted","Invoice","Source","SKU","Eligible INR","Commission INR"]);
  for(const x of data.fees)fees.addRow([x.reference,x.school,x.posted,x.invoice,x.source,x.sku,Number(x.eligible)/100,Number(x.delta)/100]);
  const mapping=tab("Bank routes",["Journal","Reference","Direction","Gross INR","Account","Rail","Request","Maker","Reason","Reviewer","Decision","Legacy match","Current account","Current rail","Version"]);
  for(const x of data.routes)mapping.addRow([x.journal_id,x.reference,x.direction,x.amount/100,x.account,x.rail,x.mapping,x.maker,x.reason,x.reviewer,x.decision,x.legacy_row,x.active_account,x.active_rail,x.revision]);
  const allocation=tab("Cost recovery",["Reference","Invoice","SKU","Units","Unit INR","Status","Maker","Reason","Reviewer","Decision"]);
  for(const x of data.legacyCosts)for(const l of x.lines)allocation.addRow([x.reference,x.bill,l.sku,l.units,l.cost/100,x.state,x.maker,x.reason,x.reviewer,x.decision]);
  const costs=tab("Sold costs",["Allocation","Invoice","Location","Posted","Source","SKU","Edition","Units","Unit cost INR","Cost INR","Basis","Original allocation"]);
  for(const x of data.costs)costs.addRow([x.id,x.number,x.loc,x.at,x.source,x.sku,x.edition,x.units,x.unit_cost/100,x.units*x.unit_cost/100,x.basis,x.original]);
  const terms=tab("Publisher terms",["Reference","Publisher","SKU","Edition","From","Through","Minimum","Maximum","Fixed INR","Discount bps","State","Maker","Reason","Reviewer","Decision"]);
  for(const x of data.terms)terms.addRow([x.reference,x.publisher,x.sku,x.edition,x.starts,x.ends,x.minimum,x.maximum,x.fixedPaise&&x.fixedPaise/100,x.discountBps,x.state,x.maker,x.reason,x.reviewer,x.decision]);
  const quotes=tab("Purchase basis",["PO","Publisher","SKU","Edition","Term","Original units","MRP INR","Standard INR","Original agreed INR","Current rate INR","Received","Invoiced","Received variance INR"]);
  for(const x of data.quoted)quotes.addRow([x.reference,x.publisher,x.sku,x.edition,x.term,x.quantity,x.list_price/100,x.standard/100,x.quoted/100,x.unit_cost/100,x.received,x.invoiced,(x.unit_cost-x.standard)*x.received/100]);
  const changes=tab("Bank corrections",["Reference","Statement row","Journal","Original account","Original rail","New account","New rail","State","Maker","Evidence","Reviewer","Decision","Adjustment journal"]);
  for(const x of data.bankChanges)changes.addRow([x.reference,x.rowId,x.journalId,x.oldAccount,x.oldRail,x.account,x.rail,x.state,x.maker,x.reason,x.reviewer,x.decision,x.adjustment]);
  const portions=tab("Bank allocations",["Statement row","Batch","Reference","State","Account","Rail","Journal","Allocated INR"]);
  for(const b of data.bankRows)for(const p of b.allocations)portions.addRow([b.id,b.batch,b.reference,b.state,b.account,b.rail,p.journalId,p.amountPaise/100]);
  const bank=tab("Bank reconciliation",["Account alias","Batch","Date","Rail","Reference","Direction","Amount INR","Reversal of","Status","Journal ID","Imported by","Reviewed by","Evidence","Fee INR","Book gross INR","Refunded fee INR","Statement row"]);
  for(const b of data.bankRows)bank.addRow([b.account,b.batch,b.date,b.rail,b.reference,b.direction,b.amountPaise/100,b.reversalOf,b.state,b.journalId??(b.members.join(", ")||null),b.maker,b.reviewer,b.decision,b.feePaise/100,b.allocations.length?b.allocations.reduce((n:number,p:any)=>n+p.amountPaise,0)/100:null,b.allocations.length?b.feeRefundPaise/100:0,b.id]);
  const unpaired=tab("Unmatched bank book",["Journal ID","Source","Date","Reference","Direction","Remaining INR","Original INR","Account","Rail"]);
  for(const j of data.bankOpen)unpaired.addRow([j.journalId,j.source,j.date,j.reference,j.direction,j.amountPaise/100,j.grossPaise/100,j.account,j.rail]);
  const actions=tab("Customer actions",["Party","Reference","Type","Original","Amount INR","State","Evidence","Reason","Maker","Reviewer","Decision","Credit note","Payment or cancellation","Recorded by","Completion evidence"]);
  const physical=tab("Customer returns",["Invoice","Return","State","SKU","Received","Damaged","Value INR","Credit note"]);
  for(const x of data.customerActions){
    actions.addRow([x.debtor,x.reference,x.kind,x.original,x.amountPaise/100,x.state,x.proof,x.reason,x.maker,x.reviewer,x.decision,x.creditNote,x.bankReference,x.finishedBy,x.completion]);
    for(const l of x.lines)physical.addRow([x.original,x.reference,x.state,l.skuId,l.quantity,l.damaged,l.amountPaise/100,x.creditNote]);
  }
  const settlement=tab("Customer documents",["Number","Party","Reference","State","Type","Invoice","Source","Amount INR","Unapplied INR","Evidence","Reason","Creator","Reviewer","Decision","Reviewed UTC","Reversed principal INR","Remaining principal INR"]);
  const customerAllocations=tab("Customer allocations",["Party","Document","Source","Invoice","Applied INR","Posted UTC"]);
  const credits=tab("Customer credit notes",["Party","Credit note","Invoice","SKU","Credit INR","Posted UTC"]);
  for(const d of data.settlements){
    settlement.addRow([d.number,d.debtor,d.reference,d.state,d.kind,d.invoice,d.source,d.amountPaise/100,d.remainingPaise/100,d.proof,d.reason,d.maker,d.reviewer,d.decision,d.posted,d.kind==="RECEIPT"?(d.amountPaise-d.principalPaise)/100:null,d.kind==="RECEIPT"?d.principalPaise/100:null]);
    if(d.state!=="POSTED")continue;
    for(const s of d.allocations)customerAllocations.addRow([d.debtor,d.reference,d.source,s.reference,s.amountPaise/100,d.posted]);
    for(const l of d.lines)credits.addRow([d.debtor,d.reference,d.invoice,l.skuId,l.amountPaise/100,d.posted]);
  }
  const exceptions=tab("Credit exceptions",["Quote","Party","Requested INR","Use before UTC","Requester","Reason","Reviewer","Decision","Evidence","Applied INR"]);
  for(const r of data.exceptions)exceptions.addRow([r.reference,r.debtor,Number(r.amount)/100,r.expires,r.actor,r.reason,r.reviewer,r.state??"PENDING",r.decision,Number(r.excess??0)/100]);
  const cartons=tab("Carton contents",["Party","Invoice","Carton ID","SKU","Copies"]);
  for(const c of data.cartons)cartons.addRow([c.debtor,c.invoice,c.carton,c.sku,c.quantity]);
  const limits=tab("Credit balances",["Party","Limit INR","Posted debt INR","Reserved INR","Available INR","Agent custody INR"]);
  for(const p of data.creditBalances)limits.addRow([p.id,...[p.credit_limit,p.debt,p.reserved,p.available,p.custody].map(v=>Number(v)/100)]);
  const backlog=tab("Backorders",["Party","Customer PO","Quote","State","Channel","SKU","Unshipped units","Payment due IST","Ready to pick","Awaiting stock"]);
  for(const r of data.backorders)backlog.addRow([r.debtor,r.customer_order,r.reference,r.state,r.channel,r.sku,r.remaining,r.due,r.available,r.unallocated]);
  const statement=tab("Party statements",["Party","Recorded UTC","Invoice","Document","Type","Debit INR","Credit INR","Running debt INR"]);
  for(const e of data.statement)statement.addRow([e.debtor,e.at,e.invoice,e.document,e.kind,Math.max(0,Number(e.delta))/100,Math.max(0,-Number(e.delta))/100,Number(e.balance)/100]);
  const ageing=tab("Credit ageing",["Party","Reference","Due IST","Outstanding INR","Current","1-30","31-60","61-90","91+","Custody INR","Undated opening INR"]);
  for(const x of data.openingReceivables)ageing.addRow([x.code,x.reference,null,Number(x.balance)/100,0,0,0,0,0,0,Number(x.balance)/100]);
  for(const t of data.trade){
    const outstanding=Number(t.outstanding)/100;
    const bucket=t.age===0?0:t.age<=30?1:t.age<=60?2:t.age<=90?3:4;
    ageing.addRow([t.debtor,t.reference,t.due_date,outstanding,...[0,1,2,3,4].map(i=>i===bucket?outstanding:0),Number(t.custody)/100]);
  }
  const activity=tab("Credit settlements",["Party","Invoice","Payment","Type","Reported UTC","Debt reduction INR","Custody change INR","Proof","Reporter","Verifier"]);
  for(const c of data.creditActivity){
    const value=Number(c.amount)/100;
    activity.addRow([c.debtor,c.reference,c.payment,c.kind,c.at,["REMIT","SETOFF"].includes(c.kind)?0:value,c.kind==="BANK"?0:["REMIT","SETOFF"].includes(c.kind)?-value:value,c.proof,c.creator,c.verifier]);
  }
  const creditLines=tab("Credit lines",["Reference","Party","Channel","SKU","Units","Rate INR","Cost per unit INR","Billed INR","Cost INR"]);
  for(const t of data.trade) for(const l of t.lines)creditLines.addRow([t.reference,t.debtor,t.channel,l.skuId,l.quantity,l.unitPaise/100,l.costPaise/100,l.quantity*l.unitPaise/100,l.quantity*l.costPaise/100]);
  const checks=tab("Authority and supplier checks",["Kind","Reference","Revision","State","School","Authority","Representative","Name","Expiry","Disabled","Invoice","SKU","Previous publisher","Verified publisher","Issuer","Issued","Document","SHA-256 prefix","Maker","Reason","Created","Reviewer","Decision","Reviewed"]);
  for(const x of data.routeChecks.items)checks.addRow([x.kind,x.reference,x.revision,x.state,x.debtor,x.authority,x.representative,x.display_name,x.expires,x.disabled,x.invoice_ref,x.sku,x.prior,x.publisher,x.issuer,x.issued,x.proof,x.fingerprint,x.maker,x.reason,x.created,x.reviewer,x.decision,x.reviewed]);
  const mapped=tab("Invoice publisher history",["Invoice","School","SKU","Snapshot","Current publisher","Revision","Review required","Cost paise"]);
  for(const x of data.routeChecks.lines)mapped.addRow([x.reference,x.debtor,x.sku,x.original,x.publisher,x.revision,x.needs_review,x.cost]);
  const agreementsSheet=tab("Route agreements",["School","Authority","Representative","Reference","Revision","Methods","Publishers","Expires IST","State","Proof","Reason","Maker","Requested","Reviewer","Decision","Reviewed","Identity check","Issuer","Issued","SHA-256 prefix"]);
  for(const x of data.routeTerms.items)agreementsSheet.addRow([x.debtor,x.authority,x.representative,x.reference,x.revision,x.methods.join(", "),x.publishers.join(", "),x.expires,x.state,x.proof,x.reason,x.maker,x.created,x.reviewer,x.decision,x.reviewed,x.identity_ref,x.issuer,x.issued,x.fingerprint]);
  const routeExposure=tab("Routed exposure",["Invoice","School","Authority","Representative","Due","Debt paise","Custody paise","Oldest custody days FIFO","Remitted paise","Set-off paise"]);
  for(const x of data.routeTerms.exposure)routeExposure.addRow([x.invoice,x.debtor,x.authority,x.representative,x.due,x.debt,x.custody,x.days,x.remitted,x.applied]);
  const payables=tab("Direct payables",["Invoice","School","Authority","Publisher","Due","Cost paise","Set-off paise","Remaining paise"]);
  for(const x of data.routeTerms.balances)payables.addRow([x.invoice,x.debtor,x.authority,x.publisher,x.due,x.cost,x.applied,x.remaining]);
  const offsets=tab("Publisher allocations",["Invoice","Instrument","Reference","Publisher","Requested paise","Posted paise","State","Terms","Representative"]);
  for(const x of data.collectionHistory.items){
    for(const p of x.allocations)offsets.addRow([x.invoice,x.reference,x.reference,p.publisher,p.amountPaise,["POSTED","PARTIAL","REVERSED"].includes(x.state)?p.amountPaise:0,x.state,x.terms??x.agreement,x.representative]);
    for(const y of data.collectionHistory.changes.filter((y:any)=>y.original===x.reference))for(const p of y.allocations)offsets.addRow([x.invoice,x.reference,y.reference,p.publisher,-p.amountPaise,y.state==="APPROVED"?-p.amountPaise:0,y.state,x.terms??x.agreement,x.representative]);
  }
  const instruments=tab("Collection evidence",["Invoice","Account","Kind","Reference","Original paise","Net paise","Available paise","State","Proof","Maker","Reviewer","Reason","Authority","Publisher","Agreement","Recorded UTC","Approved terms","Representative"]);
  for(const x of data.collectionHistory.items) instruments.addRow([x.invoice,x.debtor,x.kind,x.reference,x.amount,x.remaining,x.available,x.state,x.proof,x.maker,x.reviewer,x.reason,x.authority,x.publisher,x.agreement,x.recorded,x.terms,x.representative]);
  const disputes=tab("Route disputes",["Invoice","School","Reference","Opened","By","Reason","Proof","Resolved","Reviewer","Decision","Evidence"]);
  for(const x of data.collectionHistory.disputes)disputes.addRow([x.invoice,x.debtor,x.reference,x.created,x.maker,x.reason,x.proof,x.reviewed,x.reviewer,x.decision,x.evidence]);
  const reversals=tab("Collection reversals",["Invoice","Kind","Original","Reference","Paise","Proof","Maker","Reason","Reviewer","Decision","State","Journal"]);
  for(const x of data.collectionHistory.changes) reversals.addRow([x.invoice,x.kind,x.original,x.reference,x.amount,x.proof,x.maker,x.reason,x.reviewer,x.decision,x.state,x.journal]);
  const trade = tab("Trade", [
    "Party",
    "Channel",
    "Reference",
    "Invoice INR",
    "Debt INR",
    "Custody INR",
    "Remitted INR","Fulfilment","Publisher set-off INR",
  ]);
  for (const x of data.trade)
    trade.addRow([
      x.debtor,
      x.channel,
      x.reference,
      ...[x.invoice, x.outstanding, x.custody, x.remitted].map(
        (v) => Number(v) / 100,
      ),x.stock_from??(x.channel==="ROUTED"?"Publisher direct":"shop"),Number(x.offset_amount)/100,
    ]);
  const carried=tab("Carried advances",["Reference","Kind","Party","Location","Original INR","Available INR","Advance","Applied to","Debit","Credit","Recorded UTC","Entered by","Approved by","Void reference","Voided UTC","Void maker","Void reviewer"]);
  carried.views=[{state:"frozen",xSplit:1,ySplit:1}];
  carried.autoFilter="A1:Q1";
  for(const x of data.advances)carried.addRow([
    x.reference,x.kind,x.code,x.loc,Number(x.amount)/100,x.balance===null?null:Number(x.balance)/100,x.advance,x.item,
    x.debit,x.credit,x.recorded.toISOString(),x.maker,x.reviewer,x.cancellation,x.reversed?.toISOString(),x.void_by,x.void_check,
  ]);
  for(const k of [5,6])carried.getColumn(k).numFmt="#,##0.00";
  for(const k of [1,2,7,8,9,10,11,14,15])carried.getColumn(k).width=28;
}
