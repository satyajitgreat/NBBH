import { familyQuoteDriftSQL, familyAccessDriftSQL, openGuestAccessSQL, siblingReviewSQL } from "./family-control.mjs";
import pg from "pg";
import { target } from "../database/target.mjs";
import { closeRecord } from "./cutover.mjs";
const cutover = process.argv.includes("--cutover");
const flags = new Set(["--cutover","--require-bank-match","--require-dock-clear","--require-school-clear"]);
if (process.argv.slice(2).some(arg => !flags.has(arg))) throw Error("Unknown reconciliation option");
const managed = ["staging", "production"].includes(process.env.APP_ENV);
if (managed && process.env.DB_ROLE !== "report") throw Error("Invalid report role");
const c = new pg.Client(target().config);
await c.connect();
try {
  await c.query("begin isolation level repeatable read read only");
  if (cutover && process.env.APP_ENV === "production") {
    const active = await c.query(`select 1 from pg_stat_activity where datname=current_database()
      and pid<>pg_backend_pid() and usename in (current_database()||'_app',current_database()||'_migrate') limit 1`);
    if (active.rowCount) throw Error("Drain business database connections before cutover");
  }
  // This wide control query runs once per snapshot. Avoid compiling hundreds
  // of expressions on each cold start, even on an empty database.
  await c.query("set local jit = off");
  const q = async (s) => (await c.query(s)).rows;
  const [r] = await q(`with cases as (
 select t.id,t.origin,t.destination,t.bag,d.kind,d.expected_recipe,d.created rejected,
 r.created returned,r.counted,p.bag newbag,p.created packed,x.shipment,
 s.created dispatched,z.received
 from delivery_rejections d join sealed_transfers t on t.id=d.transfer_id
 left join delivery_returns r on r.transfer_id=t.id
 left join delivery_replacements p on p.transfer_id=t.id
 left join replacement_dispatches x on x.transfer_id=t.id
 left join sealed_transfers s on s.id=x.shipment
 left join sealed_receipts z on z.transfer_id=x.shipment
), return_lines as (
 select c.id,c.bag,x->>'skuId' sku,(x->>'quantity')::int expected,
 (select (y->>'quantity')::int from jsonb_array_elements(c.counted) y where y->>'skuId'=x->>'skuId' limit 1) counted
 from cases c join bags b on b.id=c.bag cross join lateral jsonb_array_elements(b.items) x
 where c.returned is not null
), custody as (
 select * from return_balances
), return_moves as (
 select id,sku,'sealed:'||id||'#'||bag loc,-expected units,0 balance from return_lines
 union all select l.id,l.sku,'quarantine:'||l.id,l.counted,coalesce(q.remaining,0)
 from return_lines l left join custody q on q.transfer_id=l.id and q.sku=l.sku and q.pool='quarantine'
 union all select l.id,l.sku,'shortage:'||l.id,l.expected-l.counted,coalesce(q.remaining,0)
 from return_lines l left join custody q on q.transfer_id=l.id and q.sku=l.sku and q.pool='shortage'
), invalid_custody as (
 select coalesce(q.transfer_id,x.transfer_id) id
 from expected_return_tasks x full join custody q using(transfer_id,sku,pool)
 where x.quantity is distinct from q.quantity or q.remaining<0 or q.proposed>q.remaining
 or q.quantity<>q.remaining+q.lost+q.restocked+q.damaged+q.pending+q.publisher
 union all
 select q.transfer_id from custody q join return_inspections i on i.task=q.id
 join inspection_status c on c.id=i.inspection
 left join return_searches h on h.id=i.search
 left join moves a on a.source='ISOLATE:'||c.id and a.loc=q.bin and a.sku=q.sku
 left join moves b on b.source='ISOLATE:'||c.id and b.loc='inspection:'||c.id and b.sku=q.sku
 left join moves d on d.source='DECISION:'||c.id and d.loc='inspection:'||c.id and d.sku=q.sku
 left join moves r on r.source='DECISION:'||c.id and r.loc=q.origin and r.sku=q.sku
 where c.loc<>q.origin or c.sku<>q.sku or c.reported_by=c.reviewer
 or c.origin<>case when q.pool='shortage' then 'RECOVERED' else 'DELIVERY_RETURN' end
 or (q.pool='shortage')<>(h.id is not null)
 or a.units is distinct from -c.quantity or a.held<>0 or b.units is distinct from c.quantity or b.held<>0
 or (c.outcome in ('RESTOCK','WRITE_OFF') and (d.units is distinct from -c.quantity or d.held<>0
   or (c.outcome='RESTOCK')<>(i.condition='GOOD')))
 or coalesce(r.units,0)<>case when c.outcome='RESTOCK' then c.quantity else 0 end or r.held<>0
 union all
 select q.transfer_id from custody q join return_losses f on f.task=q.id
 left join return_loss_reviews v on v.loss=f.id
 left join moves m on m.loc=q.bin and m.sku=q.sku and m.source='RETURN-LOSS:'||f.id
 left join journal j on j.source='RETURN-LOSS:'||f.id
 where q.pool<>'shortage' or f.actor=v.reviewer
 or (v.approved and (m.units is distinct from -f.quantity or m.held<>0 or j.loc is distinct from q.origin
   or j.amount is distinct from f.quantity*f.cost or j.debit<>'StockVariance' or j.credit<>'Inventory'))
 or (v.approved is not true and (m.id is not null or j.source is not null))
) select
(select count(distinct carton) from dock_issue_lines where remaining>0) open_carton_exceptions,
(select count(*) from dock_cartons c left join dock_checks x on c.id=x.carton where x.carton is null) unchecked_cartons,
(select count(*) from dock_cartons c join current_loads l on c.load_id=l.id left join dock_checks x on c.id=x.carton
 where x.carton is null and l.effective_eta<now()) overdue_cartons,
(select coalesce(sum(case when action='STAGE' then quantity else -quantity end),0)
 from sort_log where carton is not null) awaiting_sort,
(select count(*) from (select carton,sku from sort_log where carton is not null group by carton,sku
 having sum(case when action='STAGE' then quantity else -quantity end)<0) excess) dock_sort_drift,
(select coalesce(sum(remaining),0) from dock_issue_lines) pieces_awaiting_dock_review,
(select coalesce(sum(pending),0) from dock_issue_lines) pending_dock_decisions,
(select coalesce(sum(recounted),0) from dock_issue_lines) recounted_into_stock,
(select coalesce(sum(resolved-recounted),0) from dock_issue_lines) returned_before_receipt,
((select count(*) from dock_issue_lines where remaining<0 or pending>1)
 +(select count(*) from dock_issue_proposals p
   left join dock_issue_lines l using(carton,line_no)
   left join dock_issue_reviews d on d.proposal=p.id
   left join receiving_notes n on n.reference=d.receipt
   left join procurement po on po.id=n.po_id
   where l.carton is null or d.reviewer in (l.reported_by,p.actor)
     or (d.approved is true and p.action='RECOUNT')<>(d.receipt is not null)
     or (d.receipt is not null and (n.quantity is distinct from p.quantity or po.sku is distinct from p.sku
        or n.receiver is distinct from p.actor or coalesce(po.parent_id,po.id) is distinct from l.purchase_id)))) dock_issue_drift,
(select count(*) from cases) rejected_deliveries,
(select count(*) from cases where returned is null) awaiting_return,
(select count(*) from cases where returned is not null) warehouse_returns,
(select count(*) from cases where returned is not null and shipment is null) awaiting_replacement,
(select count(*) from cases c where shipment is not null and received is null
 and not exists(select from delivery_rejections where transfer_id=c.shipment)) replacements_in_transit,
(select count(*) from cases where received is not null) replacements_acknowledged,
(select coalesce(sum(counted),0) from return_lines) original_quarantined_books,
(select coalesce(sum(expected-counted),0) from return_lines) original_missing_books,
(select coalesce(sum(remaining),0) from custody where pool='quarantine') quarantined_books,
(select coalesce(sum(remaining),0) from custody where pool='shortage') missing_books,
(select coalesce(sum(moved),0) from custody where pool='shortage') recovered_books,
(select coalesce(sum(pending),0) from custody) return_inspection_books,
(select coalesce(sum(restocked),0) from custody) return_restocked_books,
(select coalesce(sum(publisher),0) from custody) return_publisher_books,
(select coalesce(sum(replaced),0) from inspection_status) publisher_replaced_books,
(select coalesce(sum(checking),0) from inspection_status) publisher_replacement_review_books,
(select coalesce(sum(credited),0) from inspection_status) publisher_credited_books,
(select coalesce(sum(amount),0) from publisher_credits) publisher_credit_paise,
(select coalesce(sum(quantity-credited-replaced-checking-returned-disposed),0) from inspection_status
 where dispatch_reference is not null) publisher_transit_books,
(select coalesce(sum(quantity),0) from inspection_status where state='RETURN_APPROVED') publisher_awaiting_dispatch_books,
(select coalesce(sum(damaged),0) from custody) return_damaged_books,
(select coalesce(sum(lost),0) from custody) return_lost_books,
(select coalesce(sum(proposed),0) from custody) return_loss_review_books,
(select coalesce(sum(damage_paise),0) from custody) return_damage_paise,
(select coalesce(sum(loss_paise),0) from custody) return_loss_paise,
(select count(*) from inspection_cases i where i.origin in ('DELIVERY_RETURN','RECOVERED') and
 not exists(select from return_inspections ri where ri.inspection=i.id)) orphan_return_inspections,
(select count(*) from cases c join bags b on b.id=c.bag
 join recipes plan on plan.id=c.expected_recipe
 left join bags n on n.id=c.newbag left join sealed_transfers s on s.id=c.shipment
 where exists(select from invalid_custody where id=c.id)
 or exists(select from sealed_receipts where transfer_id=c.id)
 or plan.event<>c.origin or (c.kind='WRONG_CLASS')<>(b.recipe<>c.expected_recipe)
 or (c.returned is not null and (c.returned<c.rejected or b.consumed is distinct from 'return:'||c.id
 or b.loc is distinct from 'quarantine:'||c.id or jsonb_array_length(c.counted)<>jsonb_array_length(b.items)
 or exists(select from return_lines l where l.id=c.id and (l.counted is null or l.counted not between 0 and l.expected))
 or exists(select from return_moves m
   left join moves v on v.loc=m.loc and v.sku=m.sku and v.source='DELIVERY-RETURN:'||m.id
   left join stock a on a.loc=m.loc and a.sku=m.sku
   where m.id=c.id and (coalesce(v.units,0)<>m.units or coalesce(a.units,0)<>m.balance or coalesce(a.held,0)<>0 or coalesce(v.held,0)<>0))))
 or (c.newbag is not null and (n.recipe is distinct from c.expected_recipe or c.packed<c.returned or n.id=c.bag
   or (c.shipment is null and (n.loc is distinct from c.origin or n.consumed is not null))
   or not exists(select from sample_members m join bag_samples k on k.id=m.sample where m.bag=n.id and k.stage='PACK')))
 or (c.shipment is not null and (s.origin<>c.origin or s.destination<>c.destination or s.bag<>c.newbag or c.dispatched<c.packed
   or not s.seal_required or not exists(select from sample_members m join sample_status k on k.id=m.sample
     where m.bag=n.id and k.stage='PACK' and k.state='PASSED' and k.recorded<=c.dispatched)))
 or (c.received is not null and not exists(select from replacement_counts where shipment=c.shipment))) return_drift,
(select count(*) from route_checks c join route_findings f on f.proposal=c.id where f.reviewer=c.maker)
 +(select count(*) from route_terms t left join route_checks c on c.id=t.identity_id left join route_findings f on f.proposal=c.id where t.fingerprint is not null and cardinality(t.methods)>0 and (f.approved is not true or (t.debtor,t.authority,t.representative) is distinct from (c.debtor,c.authority,c.representative) or t.expires>c.expires or t.fingerprint=c.fingerprint))
 +(select count(*) from route_payables where remaining<0 or applied<0)
 +(select count(*) from route_offsets o where available<0 or reversed>amount or (o.amount>o.reversed and exists(select from collections c where c.id=o.collection and c.verifier is not null) and not exists(select from route_payables p where p.trade_id=o.trade_id and p.publisher=o.publisher)))
 +(select count(*) from collections c where (case when c.kind='SETOFF' then c.amount else 0 end)<>coalesce((select sum(amount) from publisher_offsets where collection=c.id),0))
 +(select count(*) from collection_reversals r join collections c on c.id=r.collection where
 (case when c.kind='SETOFF' then r.amount else 0 end)<>coalesce((select sum(amount) from publisher_undos where request=r.id),0)
 or exists(select from publisher_undos u where u.request=r.id and not exists(select from publisher_offsets p where p.collection=c.id and p.publisher=u.publisher)))
 +(select count(*) from route_terms t join route_decisions d on d.proposal=t.id where t.maker=d.reviewer)
 +(select count(*) from collections c join trade i on i.id=c.trade_id join route_terms t on t.id=c.terms_id left join route_decisions d on d.proposal=t.id
 where d.approved is not true or (i.debtor,i.authority) is distinct from (t.debtor,t.authority)
 or (c.kind='COLLECT' and not (t.methods && array['REMIT','SETOFF']))
 or (c.kind<>'COLLECT' and not c.kind=any(t.methods))
 or exists(select from publisher_offsets o where o.collection=c.id and not o.publisher=any(t.publishers))) publisher_offset_drift,
(select count(*) from collection_reviews r join collection_reversals x on x.id=r.request join collections c on c.id=x.collection
 left join journal j on j.id=r.journal_id left join journal o on o.source=c.id::text
 where x.maker=r.reviewer or (r.approved and (o.id is null or (j.source,j.loc,j.debit,j.credit,j.amount) is distinct from (x.id::text,o.loc,o.credit,o.debit,x.amount)))) collection_reversal_drift,
(select count(*) from exposure where outstanding<0 or custody<0 or remitted<0 or offset_amount<0 or offset_amount>cost or
 (offset_amount>0 and (channel<>'ROUTED' or exists(select from trade where trade.id=exposure.id and stock_from is not null))) or offset_amount<>coalesce((select sum(case j.debit when 'Payable' then j.amount else -j.amount end) from collection_events ev join journal j on j.source=ev.id::text where ev.trade_id=exposure.id and ev.kind='SETOFF' and ((j.debit='Payable' and j.credit='Custody') or (j.debit='Custody' and j.credit='Payable'))),0)) collection_balance_drift,
(select count(*) from procurement p
 join lateral (select a.proposal,c.snapshot from purchase_amendments a join supplier_changes c on c.id=a.proposal
 where a.purchase_id=coalesce(p.parent_id,p.id) order by a.revision desc limit 1) last_change on true
 left join supplier_change_reviews check_event on check_event.request_id=last_change.proposal
 left join lateral (select line from jsonb_array_elements(last_change.snapshot->'lines') line where line->>'skuId'=p.sku) change on true
 where check_event.approved is distinct from true or
 (p.cancelled_at is not null) is distinct from (last_change.snapshot->>'cancel')::boolean
 or p.quantity is distinct from (case when (last_change.snapshot->>'cancel')::boolean then (change.line->>'previousQuantity')::int else (change.line->>'quantity')::int end)
 or p.expected_at is distinct from coalesce((last_change.snapshot->>'expectedAt')::timestamptz,(last_change.snapshot->>'previousExpectedAt')::timestamptz)) amendment_drift,
(select count(*) from debtors d where d.credit_limit + coalesce((select sum(amount) from credit_relief where debtor=d.id),0) <
 coalesce((select sum(outstanding) from exposure e where e.debtor=d.id and confirmed_by is not null),0)
 +coalesce((select sum(balance) from opening_due where kind='AR' and code=d.id),0)
 +coalesce((select sum(amount) from credit_reserved c where c.debtor=d.id),0)) credit_limit_drift,
(select count(*) from current_requests w
 where (w.state='PACKED' and exists(select from jsonb_array_elements(coalesce(w.detail->'plans',jsonb_build_array(w.detail))) p
 where (select count(*) from request_bags x join bags b on b.id=x.bag where x.request_id=w.id and b.recipe=p->>'recipeId')<>(p->>'quantity')::int))
 or (w.state in ('RESERVED','PARTIAL') and not exists(select from credit_holds h where h.request_id=w.id))
 or exists(select from work_decisions e left join credit_deliveries d using(request_id,version)
 where e.request_id=w.id and (((e.state in ('PARTIAL','DELIVERED'))<>(d.invoice_id is not null) and not (e.state='PARTIAL' and exists(select from credit_allocations ca where ca.request_id=e.request_id and ca.version=e.version and ca.source like 'credit-topup:%')))
 or (e.state='DELIVERED' and d.invoice_id is distinct from e.invoice_id)))
 or exists(select from credit_remaining l where l.request_id=w.id and (remaining<0 or (w.state='DELIVERED' and remaining<>0)))
 or exists(select from credit_deliveries d join trade t on t.id=d.invoice_id join trade_lines l on l.trade_id=t.id
 left join lateral (select x from jsonb_array_elements(w.detail->'lines') x where x->>'skuId'=l.sku) agreed on true
 where d.request_id=w.id and (t.debtor,t.channel,t.authority,t.due_date,l.unit_paise,l.cost_paise)
 is distinct from (w.detail->>'debtor',w.detail->>'channel',w.detail->>'authority',(w.detail->>'dueDate')::date,
 (agreed.x->>'unitPaise')::bigint,(agreed.x->>'costPaise')::bigint))
 or exists(select from credit_allocations a left join moves m on m.source=a.source and m.sku=a.sku and m.loc=coalesce(w.detail->>'stockFrom','shop')
 where a.request_id=w.id and (m.units is distinct from 0 or m.held is distinct from a.quantity or (w.detail->>'channel'='ROUTED' and w.detail->>'stockFrom' is null)))
 or exists(select from credit_holds h join credit_picks l using(request_id)
 left join moves u on u.loc=coalesce(w.detail->>'stockFrom','shop') and u.sku=l.sku and u.source='credit-release:'||w.id
 where h.request_id=w.id and (l.available<0 or l.unallocated<0 or coalesce(u.units,0)<>0 or
 coalesce(u.held,0)<>case when w.state='RELEASED' then -l.available else 0 end))
 or exists(select from credit_holds h join credit_exceptions e on (e.request_id,e.version)=(h.request_id,h.exception_version)
 join work_decisions p on p.request_id=e.request_id and p.version=e.version
 left join work_decisions a on a.request_id=p.request_id and a.version=p.version+1
 where h.request_id=w.id and (a.state is distinct from 'CREDIT_APPROVED' or p.actor=a.actor or e.amount<h.excess or h.placed>=e.expires))
 or exists(select from work_decisions d where d.request_id=w.id and d.state='APPROVED' and d.actor=w.maker)) request_drift,
(select count(*) from requisition_status r
 left join requisition_events approval on approval.requisition=r.id and approval.version=2 and approval.state='APPROVED'
 left join procurement p on p.id=r.purchase_id left join consignments c on c.id=r.shipment_id
 left join purchase_costs pc on pc.purchase=r.purchase_id
 left join lateral (select sc.snapshot from purchase_amendments pa join supplier_changes sc on sc.id=pa.proposal
 where pa.purchase_id=p.id order by pa.revision desc limit 1) latest on true
 where (r.state in ('APPROVED','CONVERTED') and (approval.actor is null or approval.actor=r.maker))
 or (r.state='CONVERTED' and
  ((r.kind='PURCHASE' and (p.sku,p.quantity,p.destination,p.publisher,p.creator,p.approver,p.expected_at,p.reference)
   is distinct from (r.sku,coalesce(nullif((latest.snapshot#>>'{lines,0,quantity}')::int,0),(latest.snapshot#>>'{lines,0,previousQuantity}')::int,r.quantity),r.destination,r.publisher,r.maker,approval.actor,
      coalesce((latest.snapshot->>'expectedAt')::timestamptz,(latest.snapshot->>'previousExpectedAt')::timestamptz,r.expected_at),'REQ-'||r.number))
  or (r.kind='PURCHASE' and r.evidence ? 'pricing' and
   (pc.term,pc.quoted,pc.standard,pc.list_price,pc.quantity) is distinct from
   ((r.evidence#>>'{pricing,term}')::uuid,r.unit_cost,(r.evidence#>>'{pricing,standard}')::bigint,
     (r.evidence#>>'{pricing,list}')::bigint,r.quantity))
  or (r.kind='TRANSFER' and (c.sku,c.quantity,c.destination,c.origin,c.sender,c.expected_at,c.reference)
   is distinct from (r.sku,r.quantity,r.destination,'warehouse'::text,r.actor,r.expected_at,'REQ-'||r.number))))) requisition_drift,
(select count(*) from trade t where exists(select from delivery_cartons c where c.invoice_id=t.id)
 and (t.channel<>'WHOLESALE' or exists(select from
 (select l.sku,l.quantity from trade_lines l where l.trade_id=t.id) billed full join
 (select x->>'skuId' sku,sum((x->>'quantity')::int) quantity from delivery_cartons c
 cross join lateral jsonb_array_elements(c.lines) x where c.invoice_id=t.id group by 1) packed using(sku)
 where billed.quantity is distinct from packed.quantity))) carton_drift,
(select count(*) from trade t left join trade_totals x on x.trade_id=t.id
 where (t.quantity,t.invoice,t.cost) is distinct from (x.units,x.billed,x.costs)
 or exists(select from trade_lines l left join moves m on m.source=t.id::text and m.sku=l.sku and m.loc=coalesce(t.stock_from,'shop')
 where l.trade_id=t.id and (coalesce(m.units,0)<>case when t.confirmed_by is not null and (t.channel<>'ROUTED' or t.stock_from is not null) then -l.quantity else 0 end
 or coalesce(m.held,0)<>case when exists(select from credit_deliveries d join credit_holds h using(request_id) where d.invoice_id=t.id)
 then coalesce(m.units,0) else 0 end))) trade_line_drift,
(select count(*) from expense_corrections c join accounting_reviews r using(request_id) join journal j on j.id=c.original
 left join journal x on x.source='CORRECT:'||c.request_id where r.approved and
 (x.id is null or (x.loc,x.debit,x.credit,x.amount) is distinct from
 (j.loc,case when c.replacement>j.amount then 'Expense' else 'Accrued' end,
 case when c.replacement>j.amount then 'Accrued' else 'Expense' end,abs(c.replacement-j.amount)))) correction_drift,
(select count(*) from closed_periods p cross join lateral close_totals(p.ends) t
 where (p.entries,p.total,p.watermark) is distinct from (t.entries,t.total,t.watermark)) period_drift,
(select count(*) from accounting_requests q join accounting_reviews r on q.id=r.request_id
 left join lateral(select sum(eligible) net,sum(delta) posted from commission_activity where agreement=q.id) x on true
 where q.maker=r.reviewer or x.net is not null and (not r.approved or q.school is null or x.net<0
 or commission_due(x.net,q.bps,q.fixed,q.cap)<>x.posted)) agreement_drift,
(select count(*) from
 (select 'FEE:'||a.agreement||':'||a.source ref,i.loc school,sum(delta) fee from commission_activity a join invoices i on i.id=a.invoice group by 1,2) x
 full join (select source,loc,sum(case when debit='Commission' and credit='Accrued' then amount
 when debit='Accrued' and credit='Commission' then -amount end) fee from journal where source like 'FEE:%' group by source,loc) j
 on x.ref=j.source and x.school=j.loc where coalesce(x.fee,0)<>coalesce(j.fee,0) or x.ref is null) commission_drift,
(select count(*) from commission_transfers p left join journal j on j.id=p.journal_id
 where p.maker=p.reviewer or (p.state in ('AUTHORIZED','PAID','CANCELLED') and p.payee is distinct from (select payee from accounting_register where id=p.agreement)) or p.payee is null or p.actor<>p.maker
 or not exists(select from fee_versions v where v.id=p.agreement)
 or (p.state='PAID' and (j.source,j.debit,j.credit,j.amount,j.loc) is distinct from ('COMMISSION:'||p.id,'Accrued','Bank',p.amount,p.school)))
 + (select count(*) from journal j where j.source like 'COMMISSION:%' and not exists(select from commission_results where journal_id=j.id)) commission_payment_drift,
(select count(*) from fee_versions a join fee_versions b on a.id<b.id and array_prepend(a.school,a.additional) && array_prepend(b.school,b.additional)
 where a.starts<=a.effective_end and b.starts<=b.effective_end and a.starts<=b.effective_end and b.starts<=a.effective_end)
 + (select count(*) from fee_versions a left join fee_versions b on a.predecessor=b.id where a.predecessor is not null and
 (b.id is null or a.school<>b.school or a.ends<>b.ends or a.starts<>b.effective_end+1)) revision_drift,
(select count(*) from commission_amendments a left join journal j on j.id=a.entry left join journal t on t.id=a.replacement
 where a.maker=a.reviewer or a.approved and (
 (j.loc,j.source,j.debit,j.credit,j.amount) is distinct from (a.school,'FEECHANGE:'||a.id,case when a.kind='RECEIPT' then 'Accrued' else 'Bank' end,case when a.kind='RECEIPT' then 'Bank' else 'Accrued' end,case when a.kind='RECOVERY' then a.amount else a.previous end)
 or (a.kind<>'RECOVERY' and a.amount>0)<>(t.id is not null)
 or t.id is not null and (t.loc,t.source,t.debit,t.credit,t.amount) is distinct from (a.school,'FEEREPOST:'||a.id,case when a.kind='RECEIPT' then 'Bank' else 'Accrued' end,case when a.kind='RECEIPT' then 'Accrued' else 'Bank' end,a.amount)
 or a.proof is not null and not exists(select from commission_proofs where payment=a.payment and proof=a.proof)
 or a.kind<>'RECOVERY' and exists(select from live_bank_claims where journal_id in (a.original,a.entry))))
 + (select count(*) from commission_positions p where p.state='PAID' and (p.net<0 or p.net<>p.amount+
 (select coalesce(sum(case when a.kind='RECEIPT' then -1 else 1 end*(coalesce(t.amount,0)-j.amount)),0) from commission_amendments a join journal j on j.id=a.entry left join journal t on t.id=a.replacement where a.payment=p.id and a.approved)))
 + (select count(*) from journal j where (j.source like 'FEECHANGE:%' or j.source like 'FEEREPOST:%') and not exists(select from commission_decisions where j.id in (entry,replacement))) commission_change_drift,
(select count(*) from trade_links t join trade_link_reviews r on r.request=t.id where t.maker=r.reviewer or r.approved and
 t.revision<>(select count(*) from trade_links l join trade_link_reviews b on b.request=l.id where b.approved and l.debtor=t.debtor and l.invoice is not distinct from t.invoice and l.revision<=t.revision))
 + (select count(*) from school_invoices i join school_accounts a on a.id=i.debtor join school_directory d on d.event=i.event where i.code is distinct from a.code or i.code is distinct from d.code)
 + (select count(*) from (select journal_id from school_trade_entries group by journal_id having count(*)<>1) x)
 + (select count(*) from school_invoices i where i.event is not null and (select sum(amount) from school_trade_entries s where s.trade_id=i.id and s.source=i.id::text and s.kind='SALES') is distinct from i.invoice) trade_school_drift,
(select count(*) from school_links s join school_link_reviews r on r.request=s.id where r.reviewer=s.maker or r.approved and
 (exists(select from school_links b join school_link_reviews d on b.id=d.request where d.approved and b.id<>s.id and
 ((s.event=b.event and s.revision=b.revision) or (s.code=b.code and s.name<>b.name)))
 or s.revision<>(select count(*) from school_links k join school_link_reviews a on a.request=k.id where a.approved and k.event=s.event and k.revision<=s.revision))) school_link_drift,
(select coalesce(sum(-"balancePaise"),0) from accounting_register where "balancePaise"<0) commission_overpaid,
(select count(*) from bank_remaining where available<0 or available>amount) overclaimed,
(select count(*) from bank_changes c join bank_change_reviews r on r.request=c.id
 left join bank_fees f on f.row_id=c.row_id left join bank_reversals rv on rv.row_id=c.row_id
 left join journal prior on prior.id=coalesce(f.journal_id,rv.adjustment)
 left join journal j on j.id=r.adjustment
 where c.maker=r.reviewer or r.approved and ((prior.id is null)<>(j.id is null) or prior.id is not null and
 (j.amount,j.debit,j.credit,j.source) is distinct from (prior.amount,prior.credit,prior.debit,'BANKUNDO:'||c.id))) bank_undo_drift,
(select count(*) from bank_reversals r join bank_reviews v on v.row_id=r.original
 join bank_rows b on b.id=r.row_id join bank_rows o on o.id=r.original
 join bank_reviews own on own.row_id=b.id join bank_book j on j.id=own.journal_id
 left join bank_book prior on prior.id=r.prior_journal left join journal adj on adj.id=r.adjustment
 where not exists(select from bank_claims where row_id=o.id and journal_id=r.prior_journal)
 or b.reversal_of<>o.reference or j.reversal_of is distinct from prior.reference or j.amount>prior.amount
 or b.amount+r.refund<>j.amount or r.refund>v.fee or o.booked>b.booked or b.rail<>o.rail
 or (r.refund>0 and (adj.debit,adj.credit,adj.amount,adj.source) is distinct from ('Bank','BankFees',r.refund,'BANKREFUND:'||b.id))
 or (exists(select from live_bank_claims where row_id=b.id) and (not exists(select from live_bank_claims where row_id=o.id)
 or prior.amount is distinct from (select sum(amount) from live_bank_claims where journal_id=r.prior_journal)
 or v.fee<(select sum(x.refund) from bank_reversals x join live_bank_claims y on y.row_id=x.row_id where x.original=r.original)))) bank_reversal_drift,
(select count(*) from live_bank_claims c join bank_rows b on b.id=c.row_id join bank_batches h on h.id=b.batch_id
 left join current_routes m using(journal_id) where (m.account,m.rail) is distinct from (h.account,b.rail)) route_drift,
(select count(*) from bank_reviews r left join bank_fees f on f.row_id=r.row_id left join journal j on j.id=f.journal_id
 where (r.fee>0)<>(f.row_id is not null) or (r.fee>0 and (j.amount,j.source,j.debit,j.credit) is distinct from
 (r.fee,'BANKFEE:'||r.row_id,'BankFees','Bank'))) fee_drift,
(select count(*) from supplier_variances v full join supplier_change_totals a using(history,purchase)
 where coalesce(v.delta,0)<>coalesce(a.amount,0)) supplier_adjustment_drift,
(select count(*) from sale_cost_reviews r join sale_cost_requests q on q.id=r.request left join journal j on j.id=r.posting
 where r.reviewer=q.maker or (r.approved and q.line is null)<>(r.posting is not null)
 or (r.posting is not null and (j.source<>'REPAIR:'||q.id or j.loc<>q.evidence->'g'->>'loc' or
 (case when j.debit='COGS' and j.credit='Inventory' then j.amount when j.credit='COGS' and j.debit='Inventory' then -j.amount end) is distinct from (q.evidence->>'delta')::bigint))) repair_drift,
(select count(*) from (select source,sum(units::numeric*unit_cost) total from cost_history group by source) h
 where h.total<>coalesce((select sum(case when debit='COGS' then amount else -amount end) from journal j left join sale_cost_reviews sr on sr.posting=j.id left join sale_cost_requests sq on sq.id=sr.request where coalesce(sq.source,j.source)=h.source and (debit='COGS' or credit='COGS')),0)) historical_cost_drift,
(select count(*) from cost_history r left join cost_history o on o.id=r.original where r.units<0 and
 (r.invoice,r.sku,r.unit_cost) is distinct from (o.invoice,o.sku,o.unit_cost)) cost_return_drift,
(select count(*) from bank_reviews r join bank_rows b on r.row_id=b.id
 left join lateral(select count(*) n,sum(coalesce(c.portion,j.amount)) total,bool_and(j.direction=b.direction and j.reversal_of is null) valid
 from bank_claims c join bank_book j on j.id=c.journal_id where c.row_id=b.id) x on true
 where x.n<>cardinality(r.members)+num_nonnulls(r.journal_id) or
 ((cardinality(r.members)>0 or r.fee>0 or r.portions is not null) and (b.reversal_of is not null or not x.valid or b.amount<>x.total+case when b.direction='IN' then -r.fee else r.fee end))) settlement_drift,
(select count(*) from bank_reviews r join bank_rows b on b.id=r.row_id join bank_batches h on h.id=b.batch_id
 left join bank_book j on j.id=r.journal_id where r.reviewer=h.maker or
 (r.journal_id is not null and r.fee=0 and r.portions is null and
 ((b.reference,b.direction) is distinct from (j.reference,j.direction)
 or (b.reversal_of is null and (b.amount<>j.amount or j.reversal_of is not null))
 or (b.reversal_of is not null and not exists(select from bank_reversals where row_id=b.id))))) bank_match_drift,
(select count(*) from customer_action_status a join return_terms rt on rt.action_id=a.id
 left join return_policies p on p.id=rt.policy_id left join policy_reviews pr on pr.policy_id=p.id
 left join exchange_postings e on e.action_id=a.id left join trade t on t.id=e.trade_id
 left join trade original on original.id=a.invoice_id
 left join customer_balances d on d.id=e.application left join customer_splits s on s.document_id=d.id and s.trade_id=e.trade_id
 where (p.id is not null and (pr.approved is distinct from true or p.maker=pr.reviewer or
 ((a.created at time zone 'Asia/Kolkata')::date>rt.deadline and (not p.allow_exception or rt.exception is null))))
 or ((a.state='POSTED' and rt.replacement is not null)<>(e.action_id is not null))
 or (e.action_id is not null and (t.confirmed_by is null or t.reference is distinct from rt.replacement->>'reference'
 or (t.channel,t.stock_from) is distinct from (original.channel,original.stock_from)
 or (original.stock_from is not null and t.authority is distinct from original.authority)
 or t.invoice is distinct from (rt.replacement->>'invoice')::bigint or t.debtor is distinct from rt.replacement->>'debtor'
 or e.applied<>coalesce(s.amount,0) or (e.applied>0 and (d.source_id is distinct from a.credit_note or d.state is distinct from 'POSTED'))))) exchange_drift,
(select count(*) from customer_action_status a left join customer_documents d on d.id=a.document_id
 where a.reviewer=a.maker
 or (a.state in ('PENDING','DECLINED','AUTHORIZED','CANCELLED') and exists(select from journal j where j.source=a.id::text))
 or (a.state='PAID' and not exists(select from journal j where j.source=a.id::text and j.amount=a.amount and j.credit='Bank'
 and j.debit=case when d.kind='NOTE' then 'CustomerCredits' else 'CustomerFunds' end and j.loc='trade/'||d.debtor))
 or (a.kind='REVERSE' and a.state='POSTED' and (case when d.kind='RECEIPT' then
 not exists(select from journal where source=a.id::text and debit='CustomerFunds' and credit='Bank' and amount=a.amount and loc='trade/'||d.debtor)
 or (select coalesce(sum(amount),0) from reversal_splits where action_id=a.id)<>(select coalesce(sum(amount),0) from journal where source=a.id::text and debit='Receivable' and credit='CustomerFunds')
 or exists(select from reversal_totals where document_id=d.id and (principal>d.amount or unused<0))
 or exists(select from reversal_splits u join customer_reversals v on u.action_id=v.id left join customer_splits s on s.document_id=v.document_id and s.trade_id=u.trade_id where v.document_id=d.id group by u.trade_id,s.amount having sum(u.amount)>coalesce(s.amount,0))
 else a.amount<>d.amount or exists(select from posted_splits where document_id=d.id) or exists(select from journal old
 left join journal undo on undo.source=a.id::text and undo.debit=old.credit and undo.credit=old.debit
 where old.source=d.id::text and (undo.amount is distinct from old.amount or undo.loc is distinct from old.loc)) end))
 or (a.kind='RETURN' and a.state='POSTED' and (
 not exists(select from customer_balances n where n.id=a.credit_note and n.state='POSTED' and n.invoice_id=a.invoice_id and n.amount=a.amount)
 or exists(select from jsonb_array_elements(a.lines) x
 left join moves good on good.source=a.id::text and good.sku=x->>'skuId' and good.loc=coalesce((select stock_from from trade where id=a.invoice_id),'shop')
 left join moves bad on bad.source=a.id::text and bad.sku=x->>'skuId' and bad.loc=coalesce((select stock_from from trade where id=a.invoice_id),'shop')||'#inspection'
 where coalesce(good.units,0)<>(x->>'quantity')::int-(x->>'damaged')::int or coalesce(bad.units,0)<>(x->>'damaged')::int
 or not exists(select from customer_note_lines n where n.document_id=a.credit_note and n.sku=x->>'skuId' and n.amount=(x->>'amountPaise')::bigint))
 or not exists(select from journal j where j.source=a.id::text and j.debit='Inventory' and j.credit='COGS'
 and j.amount=(select sum(l.cost_paise*(x->>'quantity')::int) from jsonb_array_elements(a.lines) x join trade_lines l on l.trade_id=a.invoice_id and l.sku=x->>'skuId'))))) customer_action_drift,
(select count(*) from return_capacity where units<0 or "netPaise"<0) customer_return_drift,
(select count(*) from customer_balances d
 left join customer_balances src on src.id=d.source_id
 cross join lateral (select coalesce(sum(amount),0) applied from customer_splits where document_id=d.id) x
 cross join lateral (select case when coalesce(src.kind,d.kind)='NOTE' then 'CustomerCredits' else 'CustomerFunds' end liability) k
 where d.remaining<0 or d.maker=d.reviewer or x.applied>d.amount
 or (d.kind='APPLY' and (x.applied<>d.amount or src.kind='APPLY' or (d.state='POSTED' and src.state<>'POSTED') or src.debtor<>d.debtor))
 or (d.kind='NOTE' and (d.amount<>(select coalesce(sum(amount),0) from customer_note_lines where document_id=d.id)
 or not exists(select from trade where id=d.invoice_id and debtor=d.debtor and confirmed_by is not null)))
 or exists(select from customer_splits a join trade t on t.id=a.trade_id where a.document_id=d.id and
 (t.debtor<>d.debtor or t.confirmed_by is null or (d.kind='NOTE' and t.id<>d.invoice_id)))
 or (select count(*) from journal j where j.source=d.id::text)<>case when d.state in ('POSTED','REVERSED') then
 (d.kind<>'APPLY')::int+(x.applied>0)::int else 0 end
 or (d.state in ('POSTED','REVERSED') and d.kind<>'APPLY' and not exists(select from journal where source=d.id::text and loc='trade/'||d.debtor
 and debit=case when d.kind='NOTE' then 'SalesAllowances' else 'Bank' end and credit=k.liability and amount=d.amount))
 or (d.state in ('POSTED','REVERSED') and x.applied>0 and not exists(select from journal where source=d.id::text and loc='trade/'||d.debtor
 and debit=k.liability and credit='Receivable' and amount=x.applied))) customer_document_drift,
(select count(*) from exposure where outstanding<0) negative_receivables,
(select count(*) from (select d.invoice_id,n.sku from customer_note_lines n join customer_balances d on d.id=n.document_id
 left join trade_lines t on t.trade_id=d.invoice_id and t.sku=n.sku where d.state='POSTED'
 group by d.invoice_id,n.sku having sum(n.amount)>coalesce(max(t.unit_paise*t.quantity),0)) errors) customer_note_drift,
(select coalesce(sum(remaining) filter(where kind='RECEIPT'),0) from customer_balances)+(select coalesce(sum(a.amount),0) from customer_action_status a join customer_documents d on d.id=a.document_id where a.state='AUTHORIZED' and d.kind='RECEIPT') unapplied_bank,
(select coalesce(sum(remaining) filter(where kind='NOTE'),0) from customer_balances)+(select coalesce(sum(a.amount),0) from customer_action_status a join customer_documents d on d.id=a.document_id where a.state='AUTHORIZED' and d.kind='NOTE') unapplied_credit,
(select coalesce(sum(case when credit='CustomerFunds' then amount when debit='CustomerFunds' then -amount end),0) from journal) customer_funds_ledger,
(select coalesce(sum(case when credit='CustomerCredits' then amount when debit='CustomerCredits' then -amount end),0) from journal) customer_credit_ledger,
(select coalesce(sum(outstanding),0) from exposure where confirmed_by is not null)+(select coalesce(sum(balance),0) from opening_due where kind='AR') trade_debt,
(select coalesce(sum(custody),0) from exposure where confirmed_by is not null) agent_custody,
(select coalesce(sum(case when debit='Receivable' then amount when credit='Receivable' then -amount end),0) from journal) debt_ledger,
(select coalesce(sum(case when debit='Custody' then amount when credit='Custody' then -amount end),0) from journal) custody_ledger,
(select coalesce(sum(case when debit='Inventory' then amount when credit='Inventory' then -amount end),0) from journal) inventory_ledger,
(select coalesce(sum(units*cost),0) from stock join products using(sku)) inventory_value,
(select count(*) from sealed_transfers t
 left join sample_closures f on f.shipment=t.id
 left join sample_checks k on k.sample=f.sample and k.passed
 left join sealed_receipts r on r.transfer_id=t.id
 left join transfer_seal_checks a on a.shipment=t.id and a.stage='SEND'
 left join transfer_seal_checks b on b.shipment=t.id and b.stage='RECEIVE'
 where (t.seal_required and (k.seal is null or a.actor is distinct from t.sender or a.seal is distinct from k.seal
   or a.matched is not true or (r.receiver is null)<>(b.actor is null)))
 or (b.actor is not null and (b.actor is distinct from r.receiver or b.matched<>(k.seal is not null)
   or (k.seal is not null and b.seal<>k.seal)))) seal_check_drift,
(select count(*) from sealed_transfers t join bags b on b.id=t.bag left join sealed_receipts r on r.transfer_id=t.id
 left join delivery_returns w on w.transfer_id=t.id
 where (r.transfer_id is null and w.transfer_id is null) is distinct from (b.loc='sealed:'||t.id)
 or sender=receiver or exists(select from jsonb_array_elements(b.items) x left join stock s
 on s.loc='sealed:'||t.id||'#'||b.id and s.sku=x->>'skuId'
 where s.units is distinct from case when r.transfer_id is null and w.transfer_id is null then (x->>'quantity')::int else 0 end or s.held<>0)) seal_drift,
(select count(*) from sealed_transfers t where expected_at<now() and not exists(select from sealed_receipts where transfer_id=t.id)
 and not exists(select from delivery_returns where transfer_id=t.id)) overdue_bags,
(select count(*) from consignments c left join stock s on s.loc='transit:'||c.id::text and s.sku=c.sku where s.units is distinct from c.quantity-c.received or c.received<>coalesce((select sum(quantity) from receiving_notes where transfer_id=c.id),0)) transit_drift,
(select count(*) from procurement p where received<>coalesce((select sum(quantity) from receiving_notes where po_id=p.id),0) or (quantity>0 and matched_at is not null and not exists(select from current_splits where purchase_id=coalesce(p.parent_id,p.id))) is distinct from exists(select 1 from journal where source=p.id::text||case when p.invoice_generation=0 then '' else ':'||p.invoice_generation end and credit='Payable' and debit='GoodsClearing' and amount=p.quantity*p.unit_cost)) purchase_drift,
(select count(*) from split_invoices s left join split_matches m on m.invoice_id=s.id
 where (m.invoice_id is not null) is distinct from exists(select from journal j where source='SPLIT:'||s.id and j.amount=s.amount and debit='GoodsClearing' and credit='Payable')
 or s.amount<>(select sum((x->>'quantity')::bigint*(x->>'unitPaise')::bigint) from jsonb_array_elements(s.lines) x)
 or exists(select from current_splits where id=s.id) and (m.invoice_id is not null) is distinct from not exists(select from jsonb_array_elements(s.lines) x left join procurement p
 on coalesce(p.parent_id,p.id)=s.purchase_id and p.sku=x->>'skuId' where p.id is null or p.received<(x->>'through')::int)) split_drift,
(select count(*) from (select distinct on (loc) state from seal_status order by loc,created desc) latest where state<>'MATCHED') unresolved_seals,
(select count(*) from physical_counts c left join count_decisions d on d.count_id=c.id
 where (c.state in ('ADJUSTED','RECOUNT')) is distinct from (d.count_id is not null)
 or d.outcome<>c.state or d.actor in (c.counter,c.reviewer)
 or (d.outcome='ADJUSTED' and (c.counted<>c.recount or d.delta<>c.counted-c.expected
 or not exists(select from moves where source='COUNT:'||c.id and loc=c.loc and sku=c.sku and units=d.delta and held=0)
 or not exists(select from journal where source='COUNT:'||c.id and loc=c.loc and amount=abs(d.delta)*d.cost
 and debit=case when d.delta>0 then 'Inventory' else 'StockVariance' end
 and credit=case when d.delta>0 then 'StockVariance' else 'Inventory' end)))) variance_drift,
(select count(*) from supplier_disposals z join inspection_status c on c.id=z.case_id
 join supplier_changes q on q.id=z.proposal left join supplier_change_reviews d on d.request_id=q.id
 where d.approved is distinct from true or d.reviewer=q.proposer or q.snapshot->>'kind'<>'DISPOSAL'
 or z.case_id<>q.case_id or z.quantity<>(q.snapshot->>'quantity')::int or z.cost<>c.cost or z.publisher<>c.publisher
 or not exists(select from journal j where j.source='DISPOSAL:'||z.proposal and j.loc=c.loc
   and j.debit='Damage' and j.credit='Inventory' and j.amount=z.quantity*z.cost)
 or not exists(select from moves m where m.source='DISPOSAL:'||z.proposal and m.loc='publisher:'||c.id
   and m.sku=c.sku and m.units=-z.quantity and m.held=0)) disposal_drift,
(select count(*) from sample_status s where s.state in ('PENDING','INVESTIGATE')) pending_openings,
(select count(*) from sample_status s left join sample_closures f on f.sample=s.id
 left join sealed_transfers t on t.id=f.shipment
 where s.reviewer=s.requester or not exists(select from sample_members where sample=s.id and bag=s.selected)
 or (s.state='SENT' and (s.stage<>'DISPATCH' or t.origin<>s.loc or t.destination<>s.destination
 or t.bag<>s.selected or t.sender<>s.requester or s.seal is null))
 or exists(select from blocked_seals h join bags b on b.id=h.bag where h.id=s.id and (b.consumed is not null or b.loc<>s.loc))) opening_drift,
(select count(*) from inspection_status c
 left join stock i on i.loc='inspection:'||c.id and i.sku=c.sku
 left join stock t on t.loc='publisher:'||c.id and t.sku=c.sku
 where coalesce(i.units,0)<>case when c.state in ('INSPECTION','RETURN_APPROVED') then c.quantity else 0 end
 or coalesce(t.units,0)<>case when c.dispatch_reference is not null then c.quantity-c.credited-c.replaced-c.checking-c.returned-c.disposed else 0 end
 or c.outstanding<0 or (c.rejected is not null and c.quantity<>c.credited+c.replaced+c.rejected)
 or c.credited+c.replaced+c.checking+c.disposed+c.returned>c.quantity
 or (c.outcome='RETURN' and not exists(select from procurement p where p.id=c.purchase_line
      and p.sku=c.sku and p.destination=c.loc and p.matched_at is not null and p.valuation_cost=c.cost))
 or (c.dispatch_reference is not null and (
   not exists(select from moves where source='SEND:'||c.id and sku=c.sku and loc='inspection:'||c.id and units=-c.quantity and held=0)
   or not exists(select from moves where source='SEND:'||c.id and sku=c.sku and loc='publisher:'||c.id and units=c.quantity and held=0)))
 or exists(select from publisher_credits k where k.case_id=c.id and (k.publisher<>c.publisher
   or k.verified_by in (c.reviewer,c.sender,c.reported_by) or not exists(select from moves m
    where m.source='CREDIT:'||c.id||case when k.seq=1 then '' else ':'||k.seq end
     and m.sku=c.sku and m.loc='publisher:'||c.id and m.units=-coalesce(k.units,c.quantity) and m.held=0)))
 or (c.state='WRITTEN_OFF') is distinct from exists(select from journal j where source='DECISION:'||c.id and j.loc=c.loc and debit='Damage' and credit='Inventory' and j.amount=c.cost*c.quantity)
 or exists(select from publisher_credits k where k.case_id=c.id and not exists(select from journal j
 where j.source='CREDIT:'||c.id||case when k.seq=1 then '' else ':'||k.seq end and j.loc=c.loc and debit='Payable' and credit='Inventory' and j.amount=c.cost*coalesce(k.units,c.quantity)))
 or exists(select from publisher_credits k where k.case_id=c.id and (
   (select sum(case when debit='Payable' then amount when credit='Payable' then -amount else 0 end) from journal
    where source='CREDIT:'||c.id||case when k.seq=1 then '' else ':'||k.seq end) is distinct from k.amount
   or (k.amount<>coalesce(k.units,c.quantity)*c.cost and not exists(select from supplier_changes q join supplier_change_reviews d
     on q.id=d.request_id where q.id=k.adjustment and q.case_id=c.id and d.approved and (snapshot->>'creditPaise')::bigint=k.amount))))
 or c.credited>c.quantity ) inspection_drift,
(select count(*) from publisher_replacements r join inspection_status c on c.id=r.case_id
 left join replacement_reviews v on v.receipt=r.id left join replacement_resends s on s.receipt=r.id
 left join stock b on b.sku=c.sku and b.loc='replacement:'||r.id
 where r.publisher<>c.publisher or v.reviewer in (r.receiver,c.sender,c.reported_by,c.reviewer)
 or (s.receipt is not null and v.approved is distinct from false)
 or coalesce(b.units,0)<>case when v.approved or s.receipt is not null then 0 else r.quantity end
 or not exists(select from moves where source='EXCHANGE:'||r.id and sku=c.sku and loc='publisher:'||c.id and units=-r.quantity and held=0)
 or not exists(select from moves where source='EXCHANGE:'||r.id and sku=c.sku and loc='replacement:'||r.id and units=r.quantity and held=0)
 or exists(select from (values ('ACCEPT-EXCHANGE:'||r.id, c.loc, v.approved is true),
    ('RESEND-EXCHANGE:'||r.id, 'publisher:'||c.id, s.receipt is not null)) x(src,dest,posted)
   where x.posted<>exists(select from moves where source=x.src and loc=x.dest and sku=c.sku and units=r.quantity and held=0)
   or x.posted<>exists(select from moves where source=x.src and loc='replacement:'||r.id and sku=c.sku and units=-r.quantity and held=0))
 or exists(select from journal where source in ('EXCHANGE:'||r.id,'ACCEPT-EXCHANGE:'||r.id,'RESEND-EXCHANGE:'||r.id))
) publisher_replacement_drift,
(select count(*) from supplier_changes q left join supplier_change_reviews d on q.id=d.request_id
 where q.proposer=d.reviewer or (coalesce(d.approved,false) and q.snapshot->>'kind'='REVERSAL' and (snapshot->>'matched')::boolean)
 is distinct from exists(select from journal where source='REVERSAL:'||q.id and debit='Payable' and credit='GoodsClearing'
 and amount=(q.snapshot->>'valuePaise')::bigint)
 or (coalesce(d.approved,false) and q.snapshot->>'kind'='DISPOSAL') is distinct from exists(
 select from supplier_disposals z join inspection_cases i on i.id=z.case_id
 join journal j on j.source='DISPOSAL:'||z.proposal and j.loc=i.loc and debit='Damage' and credit='Inventory'
 join moves m on m.source=j.source and m.loc='publisher:'||z.case_id and m.sku=i.sku
 where z.proposal=q.id and z.case_id=q.case_id and z.quantity=(q.snapshot->>'quantity')::int and z.cost=i.cost
 and j.amount=z.quantity*z.cost and m.units=-z.quantity and m.held=0)
 or (coalesce(d.approved,false) and q.snapshot->>'kind'='DISPOSAL') is distinct from exists(select from supplier_disposals where proposal=q.id)
 or (coalesce(d.approved,false) and q.snapshot->>'kind'='REJECTION') is distinct from exists(select from claim_rejections where proposal=q.id and case_id=q.case_id and quantity=(snapshot->>'quantity')::int)
 or (coalesce(d.approved,false) and q.snapshot->>'kind'='CREDIT') is distinct from exists(select from publisher_credits where adjustment=q.id)) adjustment_drift,
(select count(*) from procurement p left join (
 select split_part(source,':',2) line,sum(case when debit='PurchaseVariance' then amount else -amount end) variance
 from journal where (source like 'GRV:%' or source like 'RATE:%') and (debit='PurchaseVariance' or credit='PurchaseVariance')
 group by 1) v on v.line=p.id::text where coalesce(v.variance,0)<>p.received*(p.unit_cost-p.valuation_cost)) rate_drift,
(select count(*) from inspection_status where state in ('INSPECTION','DISPATCHED','RETURN_APPROVED','RETURN_DUE','REPLACEMENT_REVIEW','REPLACEMENT_REJECTED')) pending_inspections,
(select count(*) from supplier_entries e left join supplier_decisions d on d.entry=e.id
 left join procurement p on p.id=e.purchase_id left join available_advances a on a.id=e.advance_id
 where d.reviewer=e.proposer or (d.approved and (p.creator=d.reviewer or p.publisher<>e.publisher or
 (e.kind='ALLOCATE' and (a.id is null or a.publisher<>e.publisher))))
 or coalesce(d.approved,false) is distinct from exists(select from journal j where j.source='SUPPLIER:'||e.id
 and j.loc=e.loc and j.amount=e.amount and j.debit=case when e.kind='ADVANCE' then 'SupplierAdvances' else 'Payable' end
 and j.credit=case when e.kind='ALLOCATE' then 'SupplierAdvances' else 'Bank' end)) supplier_drift,
(select coalesce(sum(balance),0) from purchase_balances)+(select coalesce(sum(balance),0) from opening_due where kind='AP') purchase_payable,
(select coalesce(sum(case when credit='Payable' then amount else -amount end),0) from journal
 where (credit='Payable' or debit='Payable') and (debit='GoodsClearing' or source like 'SUPPLIER:%'
 or source like 'OPENITEM:%' or source like 'OPENPAY:%' or source like 'OPENVOID:%' or source like 'OPENREV:%' or source like 'ADVANCE:%' or source like 'ADVVOID:%' or source like 'CREDIT:%' or source like 'REVERSAL:%')) purchase_ledger,
(select coalesce(sum(balance),0) from available_advances) supplier_advances,
(select coalesce(sum(case when debit='SupplierAdvances' then amount when credit='SupplierAdvances' then -amount else 0 end),0) from journal) supplier_ledger,
(select count(*) from available_advances where balance<0) overallocated_advances,
(select count(*) from bank_rows b
 where not exists(select from bank_reviews r where r.row_id=b.id)) open_merchant_statements,
-- A reviewed supplier debit covers that exact journal. A partly allocated
-- merchant entry still has a residual even if the supplier desk matched it.
(select count(*) from bank_remaining j
 where j.available>0 and not exists(
   select from supplier_bank_status s
    where j.available=j.amount and s.state='MATCHED' and s.journal_id=j.id
 )) unmatched_bank_entries,
(select statement_paise from supplier_bank_control) supplier_statement_paise,
(select bank_paise from supplier_bank_control) supplier_bank_paise,
(select statement_paise-bank_paise from supplier_bank_control) supplier_bank_difference_paise,
(select matched from supplier_bank_control) bank_matches,
(select open_debits from supplier_bank_control) unresolved_bank_debits,
(select open_payments from supplier_bank_control) unreconciled_supplier_payments,
(select invalid from supplier_bank_control) supplier_bank_drift,
(select count(*) from purchase_balances where balance<0) supplier_credits_due,
(select count(*) from procurement where invoice is not null and matched_at is null) disputed_invoices,
(select count(*) from physical_counts c where state in ('REVIEW','INVESTIGATE') or (state='OPEN' and exists(select 1 from count_decisions d where d.replacement=c.id))) unresolved_counts,
(select count(*) from consignments where received<quantity and expected_at<now()) overdue_transfers,
(select max(id) from moves) watermark,
(select count(*) from invoices) invoices,
(select count(*) from invoices i where i.items->0 ? 'items'
 and i.total is distinct from (
 select sum((line->>'pricePaise')::bigint*(line->>'quantity')::int-coalesce((line->>'discountPaise')::bigint,0))
 from jsonb_array_elements(i.items) g cross join lateral jsonb_array_elements(g->'items') line
 where line->>'disposition' in ('HAND_OVER','LATER'))) price_drift,
(select count(*) from counter_exchanges x join refunds f on f.id=x.request
 left join counter_reviews v on v.request=x.request left join counter_replacements p on p.request=x.request
 left join invoices i on i.id=p.invoice left join quotes q on q.id=x.quote
 where (f.approved is null)<>(p.invoice is null) or f.uid=v.reviewer
 or (p.invoice is not null and (v.approved is not true or v.reviewer is distinct from f.approved
 or i.intent is distinct from q.intent or i.total<>x.total or p.difference<>x.total-f.amount or i.shift<>f.paying_shift
 or i.uid<>f.uid or i.items#>>'{0,items,0,skuId}' is distinct from x.replacement))) counter_exchange_drift,
(select count(*) from (select f.*,coalesce(lag(amount) over(partition by kind,code order by revision),0) prior,
 row_number() over(partition by kind,code order by revision) seq from treasury_openings f) t
 join control_reviews r on r.batch=t.batch join control_batches b on b.id=t.batch
 where not r.approved or r.reviewer=b.maker or t.revision<>t.seq or t.amount-t.prior<>t.delta
 or 1<>(select count(*) from journal j where j.source='OPENFUND:'||t.reference and j.loc=t.loc and j.amount=abs(t.delta)
 and j.debit=case when t.delta>0 then initcap(t.kind) else 'Opening' end
 and j.credit=case when t.delta<0 then initcap(t.kind) else 'Opening' end)) treasury_drift,
(select count(*) from legacy_advance_entries a where a.balance<0 or a.balance>a.amount
 or not exists(select from journal j where j.source='ADVANCE:'||a.reference and (j.debit,j.credit,j.loc,j.amount)=(a.debit,a.credit,a.loc,a.amount))
 or (a.cancellation is not null and not exists(select from journal j where j.source='ADVVOID:'||a.cancellation and (j.debit,j.credit,j.loc,j.amount)=(a.credit,a.debit,a.loc,a.amount)))
 or (a.kind='APPLY_INVOICE' and not exists(
  select from advance_applications p left join trade t on t.id=p.trade_id left join procurement b on b.id=p.purchase_id
  where p.reference=a.reference and ((a.credit='Receivable' and t.debtor=a.code and t.confirmed_by is not null
    and coalesce(t.stock_from,case when t.channel='ROUTED' then 'trade' else 'shop' end)=a.loc)
   or (a.debit='Payable' and b.publisher=a.code and b.destination=a.loc
    and (a.cancellation is not null or exists(select from purchase_balances pb where pb.id=b.id))))))
 or (a.kind='APPLY_ADVANCE' and not exists(select from opening_due d where d.reference=a.item and d.loc=a.loc and d.code=a.code and d.kind=case a.credit when 'Receivable' then 'AR' else 'AP' end)))
 + (select count(*) from (values ('CustomerDeposit','CUSTOMER_ADVANCE',1),('SupplierPrepayment','SUPPLIER_ADVANCE',-1)) t(ledger,kind,signum)
 where coalesce((select sum(balance) from legacy_advance_balances a where a.kind=t.kind),0)
 <> t.signum*coalesce((select sum(case when credit=t.ledger then amount when debit=t.ledger then -amount end) from journal),0)) advance_drift,
(select count(*) from opening_due where balance<0 or balance>amount) opening_balance_drift,
(select count(*) from (select a.*,lag(a.amount,1,i.amount) over(partition by a.item order by a.revision) prior,
 row_number() over(partition by a.item order by a.revision) seq,i.loc,i.kind
 from opening_revisions a join opening_items i on i.reference=a.item) x
 join control_batches b on x.batch=b.id join control_reviews d on d.batch=x.batch
 where not d.approved or b.maker=d.reviewer or x.kind not in ('AR','AP') or x.revision<>seq or x.amount-prior<>delta
 or 1<>(select count(*) from journal j where j.source='OPENREV:'||x.reference and j.loc=x.loc and j.amount=abs(delta)
 and (j.debit,j.credit)=case
 when x.kind='AR' and delta>0 then row('Receivable'::text,'Opening'::text)
 when x.kind='AR' then row('Opening'::text,'Receivable'::text)
 when delta>0 then row('Opening'::text,'Payable'::text)
 else row('Payable'::text,'Opening'::text) end)) opening_revision_drift,
(select count(*) from opening_payments p left join opening_settlements s using(reference)
 where s.journal_id is null) opening_payment_drift,
(select count(*) from opening_payment_voids v join control_reviews r on r.batch=v.batch join control_batches b on b.id=v.batch
 join journal o on o.id=v.original join journal j on j.id=v.adjustment join opening_payments p on p.reference=v.payment
 where not r.approved or r.reviewer=b.maker or o.source<>'OPENPAY:'||p.reference
 or (j.source,j.amount,j.loc,j.debit,j.credit) is distinct from ('OPENVOID:'||v.reference,o.amount,o.loc,o.credit,o.debit)
 or exists(select from live_bank_claims c where c.journal_id in(v.original,v.adjustment))
 or exists(select from mapped_book m where m.id in(v.original,v.adjustment))) opening_void_drift,
(select count(*) from counter_claim_status where approved is not true) unverified_claims,
(select count(*) from counter_claim_status c where
 c.maker=c.reviewer or (c.approved and c.action='DUPLICATE' and not exists(select from counter_claim_status s
 where s.id=c.related and s.reference=c.reference and s."amountPaise"=c."amountPaise" and s.approved and s.action<>'DUPLICATE'))
 or exists(select from journal j where j.source=c.id::text)
 or exists(select from receipts r where r.intent=c.id::text)) claim_drift,
(select count(*) from payment_cases c join payment_decisions d on d.case_id=c.id
 left join payment_return_checks rc on rc.case_id=c.id
 where (c.action='EXTERNAL_RETURN' and d.approved and
 (rc.amount is distinct from (c.snapshot->>'amount')::bigint or rc.amount is distinct from (c.snapshot->>'returnedPaise')::bigint
 or rc.independent_proof=upper(c.reference)
 or case when c.snapshot ? 'recheckOf' then d.bank_proof is not null or not exists(
 select from payment_cases prior_case join payment_decisions pd on pd.case_id=prior_case.id and pd.approved
 join payment_return_checks pr on pr.case_id=pd.case_id and pr.amount=rc.amount
 where prior_case.id::text=c.snapshot->>'recheckOf' and prior_case.payment_id=c.payment_id
 and prior_case.action='EXTERNAL_RETURN' and pd.bank_proof=upper(c.reference)
 and prior_case.snapshot->>'order_id'=c.snapshot->>'order_id')
 else d.bank_proof is distinct from upper(c.reference) end))
 or (rc.case_id is not null and (not d.approved or c.action<>'EXTERNAL_RETURN'))
 or c.maker=d.reviewer or (c.snapshot ? 'members' and
 (jsonb_array_length(c.snapshot->'members')<>1+(select count(*) from payment_batch_members m where m.case_id=c.id)
 or (select sum((v->>'amount')::bigint) from jsonb_array_elements(c.snapshot->'members') v)<>c.net+c.fee
 or exists(select from payment_batch_members m where m.case_id=c.id and not (c.snapshot->'members' @>
 jsonb_build_array(jsonb_build_object('paymentId',m.payment_id,'amount',m.amount::text,'fingerprint',m.fingerprint))))))
 or (c.action='BANK_MATCHED' and (c.net+c.fee<>(c.snapshot->>'amount')::bigint
 or d.approved and d.bank_proof is distinct from upper(c.reference)))) payment_review_drift,
(select count(*) from counter_pending p where remaining<0 or exists(
 select from counter_inspections x join inspection_cases c on c.id=x.inspection where x.request=p.request
 and (c.sku<>p.sku or c.loc<>p.loc or c.origin<>'CUSTOMER_RETURN'))
 or (select sum(remaining) from counter_pending where loc=p.loc and sku=p.sku)>coalesce((select units-held from stock where loc=p.loc||'#inspection' and sku=p.sku),0)) counter_intake_drift,
(select coalesce(sum(remaining),0) from counter_pending) awaiting_counter_inspection,
(select count(*) from counter_terms t join refunds f on f.id=t.request join invoices i on i.id=f.invoice
 left join lateral counter_window_at(i.loc,i.at,t.received) a on true
 left join counter_waivers w on w.request=t.request left join counter_reviews d on d.request=t.request
 where (a.policy,a.deadline,a.late) is distinct from (t.policy,t.deadline,t.late)
 or (t.late and a.mode='BLOCK') or (w.request is not null and
 (not t.late or w.reviewer=f.uid or w.reviewer is distinct from coalesce(f.approved,d.reviewer)))
 or (t.late and (f.approved is not null or d.approved) and w.request is null)) return_window_drift,
(select count(*) from counter_route_exceptions e join refunds f on f.id=e.request
 join invoices i on i.id=f.invoice join receipts r on r.id=e.receipt
 left join counter_exchanges x on x.request=f.id left join counter_reviews d on d.request=f.id
 where r.intent<>i.intent or r.card=0 or e.reviewer=f.uid or x.total>=f.amount
 or e.reviewer is distinct from coalesce(f.approved,d.reviewer)) route_exception_drift,
(select count(*) from (
 select f.invoice,f.sku,sum(f.qty) units,sum(f.amount) paid from refunds f join pos_pickups p using(invoice)
 where f.approved is not null and not exists(select from pickup_invoice_basis b where b.invoice=f.invoice)
 group by f.invoice,f.sku) returned
 cross join lateral (select sum((i->>'quantity')::int) issued,
 sum(coalesce((i->>'netPaise')::bigint,(i->>'quantity')::bigint*(i->>'pricePaise')::bigint)) net
 from pos_releases r cross join lateral jsonb_array_elements(r.items) g cross join lateral jsonb_array_elements(g->'items') i
 where r.invoice=returned.invoice and i->>'skuId'=returned.sku and i->>'disposition'<>'EXCLUDE') x
 where returned.units>coalesce(x.issued,0) or returned.paid>coalesce(x.net,0)
 or (returned.units=x.issued and returned.paid<>x.net)) pickup_return_drift,
(select count(*) from pos_cancellations c join invoices i on i.id=c.invoice join receipts t using(intent)
 left join pickup_card_exceptions e on e.request=c.request
 where t.card>0 and not exists(select from previous_pickup_cancellations h where h.invoice=c.invoice)
 and (e.receipt is distinct from t.id or e.reviewer=c.cancelled_by or exists(select from counter_route_exceptions x where x.proof=e.proof)
 or exists(select from receipt_tenders s where upper(s.reference)=e.proof))) pickup_card_drift,
(select count(*) from counter_withdrawals w join refunds f on f.id=w.request
 left join counter_reviews r on r.request=f.id where f.approved is not null or f.expires>w.withdrawn or f.uid<>w.cashier or r.approved=false
 or exists(select from counter_intake where request=f.id) or exists(select from counter_replacements where request=f.id)) withdrawal_drift,
 (select count(*) from (
    select revision from (select *, lag(mode,1,'OPEN') over(order by revision) prev,
      lag(actor) over(order by revision) maker,lag(action) over(order by revision) request,
      row_number() over(order by revision)+1 expected from service_gate_log) g
    where revision<>expected or prior_mode<>prev
    or (action='STOP' and mode<>'HOLD')
    or (action in ('ACCEPT','DECLINE') and (maker is null or maker=actor or request not in ('REQUEST_OPEN','REQUEST_PICKUP')))
    or (action='ACCEPT' and (mode<>case request when 'REQUEST_OPEN' then 'OPEN' else 'PICKUP_ONLY' end
       or not reconciled or (jsonb_array_length(devices)>0 and not devices_checked)))
    or (action not in ('STOP','ACCEPT') and mode<>prior_mode)
    union all select 0 where not exists(select from service_gate s
      left join (select * from service_gate_log order by revision desc limit 1) l on true
      where s.revision=coalesce(l.revision,1) and s.mode=coalesce(l.mode,'OPEN')
      and s.proposed is not distinct from case l.action when 'REQUEST_OPEN' then 'OPEN' when 'REQUEST_PICKUP' then 'PICKUP_ONLY' end
      and s.proposer is not distinct from case when l.action in ('REQUEST_OPEN','REQUEST_PICKUP') then l.actor end)
 ) incidents) gate_drift,
(select count(*) from exchange_tenders e join counter_replacements p using(request) where e.tendered-e.returned<>p.difference) exchange_tender_drift,
(select count(*) from counter_payment_proofs h join refunds f on f.id=h.request
 left join payout_attestations a on a.id=h.attestation left join payout_decisions d on d.proposal=a.id
 where (h.attestation is not null and (d.approved is not true or a.request<>h.request or a.reference<>h.reference or a.amount<>f.amount or a.proposer=d.reviewer or d.evidence=h.reference))
 or f.approved is null or f.uid<>h.cashier or exists(select from counter_exchanges x where x.request=h.request
 and (h.attestation is not null or not exists(select from counter_replacements p where p.request=h.request and p.difference<0)))) return_proof_drift,
(select count(*) from counter_replacements p left join exchange_tenders e using(request) left join counter_payment_proofs h using(request)
 where p.require_cash_record and ((p.difference>0)<>(e.request is not null) or (p.difference<0)<>(h.request is not null)
 or exists(select from guest_refunds g where upper(g.proof)=h.reference))) exchange_cash_drift,
(select count(*) from orders o where state='APPROVED' and deadline<=now() and outstanding_payment(id,deadline)) overdue_payment_holds,
(select count(*) from guest_disputes g join orders o on o.id=g.order_id left join guest_resolutions d on d.dispute=g.id
 where d.reviewer=g.reporter or d.reviewer=o.cashier or (d.dispute is null and
 (o.detail#>>'{dispute,id}' is distinct from g.id::text or o.state<>g.prior_state or o.proof is not null))
 or (d.dispute is not null and o.detail#>>'{dispute,id}'=g.id::text)) dispute_drift,
(select count(*) from guest_disputes g where not exists(select from guest_resolutions d where d.dispute=g.id)) open_guest_disputes,
(select count(*) from counter_return_status where state='POSTED') awaiting_cash_confirmation,
(select count(*) from refunds f where f.approved is not null and not exists
 (select 1 from journal j where j.source=f.id::text and j.debit='Sales' and j.credit='Cash' and j.amount=f.amount)) refund_drift,
(select count(*) from receipts) receipts,
(select coalesce(sum(amount-card),0) from receipts) cash,
(select coalesce(sum(card),0) from receipts) card_receipts,
(select coalesce(sum(j.amount),0) from journal j join invoices i on i.id::text=j.source join receipts r on r.intent=i.intent where r.card>0 and j.debit='Bank' and j.credit in ('Sales','Advances')) card_journal,
(select count(*) from receipts r left join lateral (
  select coalesce(sum(amount),0) total, coalesce(sum(amount) filter(where kind='CARD'),0) card,
    count(*) n, count(distinct kind) kinds
  from receipt_tenders where receipt=r.id
) t on true
 where t.n=0 or t.kinds<>t.n or t.total<>r.tender or t.card<>r.card
) tender_drift,
(select coalesce(sum(total),0) from invoices) billed,
(select count(*) from stock full join (select loc,sku,sum(units) u,sum(held) h from moves group by loc,sku) m using(loc,sku) where stock.units is distinct from u or stock.held is distinct from h) stock_drift,
(${familyQuoteDriftSQL}) family_quote_drift,
(${familyAccessDriftSQL}) family_access_drift,
(${openGuestAccessSQL}) open_guest_access_reviews,
(select count(*) from (${siblingReviewSQL}) unassigned) unassigned_sibling_issues,
(select count(*) from invoices i left join receipts r using(intent) where r.amount is distinct from i.total) missing_receipts,
(select count(*) from receipts r left join invoices i using(intent) left join orders o on o.id::text=r.intent where i.id is null and o.state is distinct from 'FUNDED' and not exists(select from guest_refunds f where f.receipt=r.id)) unmatched,
(select count(*) from guest_refunds f join guest_refund_codes t on t.id=f.code_id
 where f.case_id<>t.case_id or f.paid<t.issued or f.paid>=t.expires) refund_code_drift,
(select count(*) from guest_refunds f join guest_cases c on c.id=f.case_id join orders o on o.id=c.order_id
 left join journal j on j.source=f.case_id::text and j.debit='Advances' and j.credit='Cash'
 where (o.state<>'REFUNDED' and not exists(select from jsonb_array_elements(o.detail->'refundHistory') h where h->>'id'=c.id::text and (h->>'amountPaise')::bigint=f.amount)) or f.receipt<>c.receipt or c.amount<>f.amount or j.amount is distinct from f.amount) guest_refund_drift,
(select count(*) from receipts r left join invoices i using(intent) where
 (r.amount-r.card>0 and not exists(select 1 from journal where debit='Cash' and amount=r.amount-r.card and source in (r.intent,i.id::text)))
 or (r.card>0 and not exists(select 1 from journal where debit='Bank' and amount=r.card and credit in ('Sales','Advances') and source in (r.intent,i.id::text)))) missing_journals,
(select coalesce(sum(amount),0) from journal j where debit='Cash' and not exists(select from deposit_decisions d where d.adjustment=j.id) and not exists(select from treasury_openings t where t.kind='CASH' and j.source='OPENFUND:'||t.reference and j.credit='Opening' and j.amount=t.delta)) journal_cash,
(select coalesce(sum(case when credit='Advances' then amount when debit='Advances' then -amount end),0) from journal) advances,
(select coalesce(sum(((i->>'quantity')::int-coalesce((i->>'issuedQuantity')::int,0)-coalesce((i->>'refundedQuantity')::int,0))*(i->>'pricePaise')::bigint),0) from orders o cross join lateral jsonb_array_elements(o.detail->'items') i where state in ('FUNDED','PART_RELEASED') and i->>'released' is null)
 + (select coalesce(sum(outstanding),0) from pickup_balances) owed,
(select count(*) from pickup_balances b join invoices i on i.id=b.invoice join pos_pickups p using(invoice)
where b.outstanding<0 or not exists(select from pos_reservations where invoice=b.invoice)
or not exists(select from invoices ii join receipts r using(intent) where ii.id=b.invoice and (r.card=ii.total or exists(select from journal where source=b.invoice::text and debit='Cash' and credit='Advances' and amount=ii.total-r.card)) and (r.card=0 or exists(select from journal where source=b.invoice::text and debit='Bank' and credit='Advances' and amount=r.card)))
or exists(select from (select loc,sku,sum(units) n from pos_reservations where invoice=b.invoice and not backorder group by loc,sku) r
 left join moves m on m.loc=r.loc and m.sku=r.sku and m.source='reserve:'||b.invoice
 where m.held is distinct from r.n or m.units is distinct from 0)
or (b.complete and not b.cancelled and not exists(select from pos_releases where invoice=b.invoice) and
 (not exists(select from journal where source='issue:'||b.invoice and debit='Advances' and credit='Sales' and amount=i.total)
 or exists(select from (select loc,sku,sum(units) n from pos_reservations where invoice=b.invoice group by loc,sku) r
 left join moves m on m.loc=r.loc and m.sku=r.sku and m.source='issue:'||b.invoice where m.units is distinct from -r.n or m.held is distinct from -r.n)))
or (exists(select from pos_releases where invoice=b.invoice) and (
 b.complete is distinct from (b.cancelled or exists(select from pos_releases where invoice=b.invoice group by invoice,i.total having sum(amount)=i.total))
 or (b.complete and not b.cancelled and (select sum(cost) from pos_releases where invoice=b.invoice)<>p.cost)
 or exists(select from pos_reservations r where r.invoice=b.invoice and
 (select coalesce(sum(l.units),0) from pos_release_lines l where l.invoice=r.invoice and l.line_no=r.line_no) > r.units)
 or exists(select from pos_releases x where x.invoice=b.invoice and (
 x.remaining<>i.total-(select sum(amount) from pos_releases where invoice=b.invoice and version<=x.version)
 or not exists(select from journal where source=x.source and debit='Advances' and credit='Sales' and amount=x.amount)
 or (x.cost>0 and x.cost<>coalesce((select sum(case when j.debit='COGS' then j.amount else -j.amount end)
 from journal j left join sale_cost_reviews r on r.posting=j.id left join sale_cost_requests q on q.id=r.request
 where coalesce(q.source,j.source)=x.source and ((j.debit='COGS' and j.credit='Inventory') or (j.credit='COGS' and j.debit='Inventory'))),0))
 or not exists(select from pos_release_lines where invoice=b.invoice and version=x.version)
 or exists(select from (select r.loc,r.sku,sum(l.units) n from pos_release_lines l join pos_reservations r using(invoice,line_no)
 where l.invoice=b.invoice and l.version=x.version group by r.loc,r.sku) z
 left join moves m on m.loc=z.loc and m.sku=z.sku and m.source=x.source where m.units is distinct from -z.n or m.held is distinct from -z.n)
 ))))) pickup_drift,
(select count(*) from pos_cancellations c join invoices i on i.id=c.invoice join pos_pickups p using(invoice)
where c.version<>p.version or not exists(select from shifts s where s.id=c.shift and s.uid=c.cancelled_by and s.loc=i.loc and c.cancelled_at>=s.started and (s.closed is null or c.cancelled_at<=s.closed)) or c.cancelled_by<>i.uid
 or not exists(select 1 from pickup_refund_requests r join pickup_refund_decisions d on d.request=r.id
  where r.id=c.request and r.invoice=c.invoice and r.version=c.version and r.amount=c.amount
  and coalesce(r.paying_shift,i.shift)=c.shift and r.requested_by=c.cancelled_by and r.reason=c.reason and d.approved and d.reviewer<>r.requested_by)
 or c.amount<>i.total-coalesce((select sum(amount) from pos_releases where invoice=c.invoice),0)
 or exists(select from pos_issues where invoice=c.invoice)
 or not exists(select from journal where source='cancel:'||c.invoice and debit='Advances' and credit='Cash' and amount=c.amount)
 or exists(select from (
  select loc,sku,sum(units) units,sum(held) held from moves where source='cancel:'||c.invoice group by loc,sku
 ) m full join (
  select loc,sku,sum(units) units,sum(held) held from (
   select r.loc,r.sku,case when r.loc like '%#%' then -(r.units-r.issued) else 0 end units,-(r.allocated-r.issued) held
   from pickup_readiness r where r.invoice=c.invoice and r.units>r.issued
   union all
   select i.loc,r.sku,r.units-r.issued,0
   from pickup_readiness r where r.invoice=c.invoice and r.loc like '%#%' and r.units>r.issued
  ) x group by loc,sku
 ) e using(loc,sku)
 where coalesce(m.units,0)<>coalesce(e.units,0) or coalesce(m.held,0)<>coalesce(e.held,0))) cancellation_drift,
(select count(*) from pickup_balances where not complete) pending_pickups,
(select count(*) from pending_pickup_refunds) refunds_in_review,
(select coalesce(sum(amount),0) from pos_cancellations) pickup_refunds,
(select coalesce(sum(waiting),0) from backorder_demand) prepaid_waiting,
(select count(*) from pickup_readiness r where r.backorder and (r.allocated<r.issued or r.allocated>r.units or exists(
select from pos_allocations a left join moves m on m.loc=r.loc and m.sku=r.sku and m.source='allocate:'||a.id
where a.invoice=r.invoice and a.line_no=r.line_no and (m.units is distinct from 0 or m.held is distinct from a.units)))) allocation_drift,
(select count(*) from offline_grants where state='QUARANTINED') quarantined_grants,
(select count(*) from offline_conflicts c where not exists(select from offline_resolutions r where r.conflict=c.id)) open_offline_conflicts,
(select count(*) from offline_grants g
 left join lateral (
   select count(*) n,coalesce(max(seq),0) highest,coalesce(sum(quantity),0) sold
   from offline_sales where grant_id=g.id
 ) a on true
 left join moves lease on lease.loc=g.loc and lease.sku=g.sku and lease.source='lease:'||g.id
 left join moves returned on returned.loc=g.loc and returned.sku=g.sku and returned.source='return:'||g.id
 where g.next_seq<>a.n+1 or a.highest<>a.n or a.sold>g.quantity
 or (g.lines is not null and (exists(select from offline_component_errors e where e.id=g.id) or g.quantity<>(select sum(units) from offline_components where id=g.id)))
 or (g.lines is null and (lease.units is distinct from 0 or lease.held is distinct from g.quantity))
 or (g.state='CLOSED') is distinct from (g.closed_at is not null)
 or (g.state='CLOSED' and (g.remaining<>0 or (g.lines is null and coalesce(returned.held,0)<>a.sold-g.quantity) or coalesce(returned.units,0)<>0))
 or (g.state<>'CLOSED' and (returned.id is not null or g.remaining<>g.quantity-a.sold))
 or exists(select from offline_sales s join invoices i on i.id=s.invoice
  left join receipts r on r.intent=s.intent::text
  left join moves m on m.loc=g.loc and m.sku=g.sku and m.source=i.id::text
  where s.grant_id=g.id and (s.sold_at<g.issued or s.sold_at>=g.expires or i.intent<>s.intent::text
    or i.uid<>g.uid or i.loc<>g.loc or i.shift<>g.shift or (g.lines is null and i.total<>g.price*s.quantity)
    or r.amount is distinct from i.total or r.shift is distinct from g.shift
    or (g.lines is null and (m.units is distinct from -s.quantity or m.held is distinct from -s.quantity))))) offline_drift,
 (select count(*) from school_route_drift) school_route_drift,
 (select count(*) from blind_count_drift) blind_count_drift,
 (select count(*) from offline_return_drift) offline_return_drift,
 (select count(*) from offline_return_checks where sample is not null) offline_seal_matches,
 (select count(*) from offline_return_checks where sample is null) offline_bag_only,
(select count(*) from outbox where done is null) pending,
(select count(*) from offline_escalations e join offline_conflicts c on c.id=e.conflict
 join offline_grants g on g.id=c.grant_id left join offline_resolutions r on r.conflict=e.conflict
 where e.maker=g.uid or e.maker=r.reviewer or r.resolved<e.raised) escalation_drift,
(select count(*) from edition_observations o left join edition_decisions d on d.observation=o.id
 where d.reviewer=o.maker or d.decided<o.recorded or (d.accepted and o.outcome<>'MATCH')
 or (o.outcome='MATCH') is distinct from (cardinality(o.differences)=0)
 or not exists(select 1 from recipes r cross join lateral jsonb_array_elements(r.detail->'items') x
  where r.id=o.recipe and x->>'skuId'=o.sku and x @> jsonb_strip_nulls(o.snapshot)
    and x->>'edition' is not distinct from o.snapshot->>'edition')) edition_drift,
(select count(*) from statement_snapshots s left join statement_verifications v using(id)
 where s.maker=v.reviewer or v.decided<s.captured
 or (v.approved and (v.opening is distinct from (s.report->>'opening')::bigint
    or v.closing is distinct from (s.report->>'closing')::bigint))
 or (s.report->>'closing')::numeric is distinct from (s.report->>'opening')::numeric
    + coalesce((select sum((x->>'change')::numeric) from jsonb_array_elements(s.report->'entries') x),0)
 ) statement_drift,
(select count(*) from deposit_register d where d.maker=d.reviewer or
 d.amount is distinct from (select sum(amount) from cash_handover where id=any(d.members) and accepted and recipient is null and loc=d.loc)
 or (d.approved is not false and not exists(select from deposit_changes where deposit=d.id and approved) and exists(select from deposit_members m left join deposit_reviews r using(deposit)
 where m.deposit<>d.id and r.approved is not false and not exists(select from deposit_changes where deposit=m.deposit and approved) and m.move_id=any(d.members)))
 or (d.approved and not exists(select from journal where id=d."journalId"::bigint and debit='Bank' and credit='Cash' and amount=d.amount and loc=d.loc and source='DEPOSIT-'||d.reference))) deposit_drift,
(select count(*) from cash_handover h join shifts s on s.id=h.sender left join shifts t on t.id=h.recipient
 where (h.accepted and (h.signer=h.maker or (h.recipient is not null and h.signer<>t.uid)))
 or (h.accepted is null and (s.closed is not null or t.closed is not null)) or s.loc<>t.loc) cash_handover_drift,
(select count(*) from drawer_counts c join shifts s on s.id=c.shift where (c.actor<>s.uid and not exists(select from recovery_requests r join recovery_decisions d on d.request=r.id
 join offline_grants g on g.id=r.grant_id where g.shift=s.id and d.approved and r.proposer=c.actor and r.evidence->'pieces'=c.pieces and c.attempt=1)) or s.closed is null
 or (attempt=1 and total<>s.counted) or total<>(select coalesce(sum((x->>'valuePaise')::bigint*(x->>'quantity')::bigint),0) from jsonb_array_elements(c.pieces)x)) drawer_count_drift,
(select count(*) from cost_vouchers b join voucher_reviews r on b.id=r.voucher
 left join journal j on j.id=r.journal_id where b.maker=r.reviewer or r.approved and
 (j.source<>'COSTBILL:'||b.id or j.debit<>'Expense' or j.credit<>'Accrued' or j.amount<>b.amount
 or not exists(select from expense_proofs where proof=upper(b.proof))))
 + (select count(*) from journal j where source like 'COSTBILL:%' and not exists(select from voucher_reviews where journal_id=j.id)) bill_drift,
(select count(*) from credited_goods g left join procurement p on p.id=g.purchase
 where p.id is null or p.sku<>g.sku or p.publisher<>g.publisher
 or g.amount is distinct from (select sum(case when debit='Payable' then amount when credit='Payable' then -amount else 0 end) from journal where source=g.source)
 or g.inventory is distinct from (select sum(amount) from journal where source=g.source and credit='Inventory')) credit_attribution_drift,
(select count(*) from cost_plans p join cost_reviews r on p.id=r.plan
 left join lateral(select coalesce(sum(amount),0) assigned from cost_parts where plan=p.id) a on true
 where p.maker=r.reviewer or a.assigned>p.source_amount or p.basis<>'MANUAL' and a.assigned<>p.source_amount)
 + (select count(*) from expense_pool e where remaining<0 or assigned+remaining<>amount)
 + (select count(*) from current_parts c join expense_pool e on c.journal_id=e.id join cost_plans p on c.plan=p.id where p.source_amount<>e.amount)
 + (select count(*) from (select estimate from current_parts where estimate is not null group by estimate having count(*)>1) d)
 + (select count(*) from (select journal_id,revision from cost_plans join cost_reviews on plan=id where approved group by journal_id,revision having count(*)>1) d) cost_plan_drift,
(select coalesce(sum(remaining),0) from expense_pool) unallocated_expenses,
(select count(*) from deposit_changes c join safe_deposits d on d.id=c.deposit
 left join journal j on j.id=c.adjustment::bigint where c.reviewer=c.maker
 or (c.approved and (j.debit,j.credit,j.loc,j.amount,j.source) is distinct from ('Cash','Bank',d.loc,d.amount,'DEPOSIT-UNDO-'||c.id))
 or (c.approved is not false and (exists(select from live_bank_claims where journal_id=c.journal_id)
 or exists(select from deposit_changes x where x.deposit=c.deposit and x.id<>c.id and x.approved is not false)))) deposit_correction_drift,
(select count(*) from payout_register p join shifts s on s.id=p.shift left join journal j on j.id=p."journalId"::bigint
 where p.uid=p.reviewer or (p.paid and (p.actor<>p.uid or (j.loc,j.source,j.debit,j.credit,j.amount)
 is distinct from (p.loc,'PAYOUT-'||p.id,'Expense','Cash',p.amount)))
 or (p.state in ('PENDING','AUTHORIZED') and s.closed is not null)
 or (p.state<>'PAID' and exists(select from journal where source='PAYOUT-'||p.id))) payout_drift,
(select count(*) from shift_control s where status='SIGNED' and
 (cardinality(unmatched)>0 or not exists(select from shift_reviews r where r.shift=s.id and r.action='SIGN'
 and r.revision=s.version-s.attempt-1 and r.expected=s.expected and r.counted=s.latest and r.actor<>s.uid
 and r.actor is distinct from s.investigator and (not s.discrepancy or exists(select from shift_reviews f
 where f.shift=s.id and f.revision=r.revision-1 and f.action='FINDING' and f.attempt=s.attempt))))) signoff_drift,
(select count(*) from shift_control where counted<>expected) first_count_differences,
(select count(*) from shift_control where discrepancy and status<>'SIGNED') open_investigations,
(select count(*) from shift_control where status<>'SIGNED') unsigned_shifts,
(select count(*) from shift_control where status='SIGNED' and latest<>expected) signed_variances,
(select count(*) from shift_control where latest<>expected) cash_differences`);
  const bank_reconciled = Number(r.supplier_bank_drift)===0 && Number(r.bank_match_drift)===0 &&
    Number(r.unresolved_bank_debits)===0 && Number(r.unreconciled_supplier_payments)===0 &&
    Number(r.open_merchant_statements)===0 && Number(r.unmatched_bank_entries)===0 &&
    r.supplier_statement_paise===r.supplier_bank_paise;
  const [physical] = await q("select * from physical_control");
  const ok = physical.consistentCounts && Number(r.supplier_bank_drift)===0 && Number(r.bank_match_drift)===0 &&
    (!process.argv.includes("--require-bank-match") || bank_reconciled) &&
    (!process.argv.includes("--require-dock-clear") || physical.dockClear) &&
    (!process.argv.includes("--require-school-clear") || (physical.handoverComplete && physical.returnsClear)) &&
    [
      "dock_issue_drift","school_route_drift","blind_count_drift",
      "dock_sort_drift",
      "pickup_drift","cancellation_drift","allocation_drift","offline_drift","offline_return_drift",
      "price_drift",
      "family_quote_drift","family_access_drift",
      "refund_drift","return_window_drift","route_exception_drift","return_proof_drift","exchange_tender_drift","withdrawal_drift","gate_drift","exchange_cash_drift","pickup_card_drift","pickup_return_drift","refund_code_drift","counter_intake_drift","counter_exchange_drift","payment_review_drift","claim_drift","advance_drift","opening_balance_drift","opening_revision_drift","opening_payment_drift","opening_void_drift","treasury_drift",
      "stock_drift",
      "transit_drift","seal_drift","seal_check_drift","return_drift","orphan_return_inspections",
      "purchase_drift","split_drift","adjustment_drift","rate_drift","disposal_drift","pending_openings","opening_drift","variance_drift","inspection_drift","publisher_replacement_drift","supplier_drift","overallocated_advances",
      "disputed_invoices",
      "unresolved_counts","unresolved_seals",
      "overdue_transfers","overdue_bags",
      "missing_receipts",
      "unmatched",
      "missing_journals",
      "tender_drift",
      "cash_differences",
      "pending",
    ].every((k) => r[k] === "0") &&
    Number(r.publisher_offset_drift)===0 && Number(r.collection_reversal_drift)===0 && Number(r.collection_balance_drift)===0 && Number(r.amendment_drift)===0 &&
    Number(r.carton_drift)===0 &&
    Number(r.credit_limit_drift)===0 &&
    Number(r.request_drift)===0 &&
    Number(r.requisition_drift)===0 &&
    r.escalation_drift==="0" && r.edition_drift==="0" && r.statement_drift==="0" && Number(r.trade_line_drift)===0 &&
    Number(r.correction_drift)===0 && Number(r.period_drift)===0 && Number(r.commission_change_drift)===0 && Number(r.trade_school_drift)===0 && Number(r.school_link_drift)===0 && Number(r.commission_payment_drift)===0 && Number(r.revision_drift)===0 && Number(r.commission_drift)===0 && Number(r.agreement_drift)===0 && Number(r.settlement_drift)===0 &&
    Number(r.bill_drift)===0 && Number(r.credit_attribution_drift)===0 && Number(r.cost_plan_drift)===0 && Number(r.deposit_correction_drift)===0 && Number(r.payout_drift)===0 && Number(r.signoff_drift)===0 && Number(r.deposit_drift)===0 && Number(r.cash_handover_drift)===0 && Number(r.drawer_count_drift)===0 && Number(r.overclaimed)===0 && Number(r.bank_undo_drift)===0 && Number(r.bank_reversal_drift)===0 && Number(r.route_drift)===0 && Number(r.fee_drift)===0 && Number(r.supplier_adjustment_drift)===0 && Number(r.repair_drift)===0 && Number(r.historical_cost_drift)===0 && Number(r.cost_return_drift)===0 && Number(r.bank_match_drift)===0 && Number(r.exchange_drift)===0 &&
    Number(r.customer_action_drift)===0 && Number(r.customer_return_drift)===0 &&
    r.customer_document_drift==="0" && r.negative_receivables==="0" && r.customer_note_drift==="0" &&
    r.unapplied_bank===r.customer_funds_ledger && r.unapplied_credit===r.customer_credit_ledger &&
    r.trade_debt === r.debt_ledger &&
    r.agent_custody === r.custody_ledger &&
    r.purchase_payable === r.purchase_ledger &&
    r.supplier_advances === r.supplier_ledger &&
    r.inventory_value === r.inventory_ledger &&
    r.cash === r.journal_cash &&
    r.card_receipts === r.card_journal &&
    r.dispute_drift==="0" && r.guest_refund_drift==="0" && r.advances === r.owed;
  const expected = process.env.NBBH_SOURCE_CONTROL_SHA256;
  if (cutover || expected !== undefined || process.env.NBBH_RECOVERY_CONTROLS === "1") {
    if (expected !== undefined && !/^[a-f0-9]{64}$/.test(expected)) throw Error("Invalid recovery control");
    const { recoveryDigest } = await import("./recovery-controls.mjs");
    if (cutover) {
      const [counts] = await q(`select
        (select count(*) from guest_cases g
          left join guest_decisions d on d.case_id=g.id
          left join guest_refunds f on f.case_id=g.id
          where d.approved is not false and f.case_id is null) open_guest_refunds,
        (select count(*) from payout_history where state in ('POSTED','AUTHORIZED','REVIEW')) open_counter_returns,
        (select count(*) from payment_status s left join lateral
          (select * from payment_findings where member=s.payment_id and member_version=s.fingerprint
           order by created desc limit 1) f on true
          left join payment_decisions d on d.case_id=f.id
          where d.approved is not true or f.action='ESCALATE') open_payment_reviews,
        (select count(*) from orders o where state='APPROVED' and outstanding_payment(o.id)) protected_payment_holds,
        (select count(*) from offline_grants where state='OPEN') open_grants,
        (select count(*) from shifts where closed is null or counted is null) open_shifts`);
      Object.assign(r, counts);
    }
    r.controlDigest = await recoveryDigest(c, cutover ? {...r, physical} : r);
    if (expected !== undefined && r.controlDigest !== expected) throw Error("Recovery control mismatch");
  }
  const report = { ...r, physical, bank_reconciled, ok };
  let output = report;
  if (cutover) {
    const [snapshot] = await q("select transaction_timestamp() as cutoff");
    output = closeRecord(report, snapshot.cutoff.toISOString(), process.env);
  }
  await c.query("commit");
  console.log(JSON.stringify(output));
  if (!ok || (cutover && !output.cleared)) process.exitCode = 1;
} finally {
  await c.end();
}
