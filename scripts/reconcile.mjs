import pg from "pg";
import { target } from "../database/target.mjs";
const flags = new Set(["--require-bank-match","--require-dock-clear","--require-school-clear"]);
if (process.argv.slice(2).some(arg => !flags.has(arg))) throw Error("Unknown reconciliation option");
const managed = ["staging", "production"].includes(process.env.APP_ENV);
if (managed && process.env.DB_ROLE !== "report") throw Error("Invalid report role");
const c = new pg.Client(target().config);
await c.connect();
try {
  await c.query("begin isolation level repeatable read read only");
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
(select coalesce(sum(outstanding),0) from exposure where confirmed_by is not null) trade_debt,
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
(select count(*) from procurement p where received<>coalesce((select sum(quantity) from receiving_notes where po_id=p.id),0) or (matched_at is not null and not exists(select from current_splits where purchase_id=coalesce(p.parent_id,p.id))) is distinct from exists(select 1 from journal where source=p.id::text||case when p.invoice_generation=0 then '' else ':'||p.invoice_generation end and credit='Payable' and debit='GoodsClearing' and amount=p.quantity*p.unit_cost)) purchase_drift,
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
(select coalesce(sum(balance),0) from purchase_balances) purchase_payable,
(select coalesce(sum(case when credit='Payable' then amount else -amount end),0) from journal
 where (credit='Payable' or debit='Payable') and (debit='GoodsClearing' or source like 'SUPPLIER:%'
 or source like 'CREDIT:%' or source like 'REVERSAL:%')) purchase_ledger,
(select coalesce(sum(balance),0) from available_advances) supplier_advances,
(select coalesce(sum(case when debit='SupplierAdvances' then amount when credit='SupplierAdvances' then -amount else 0 end),0) from journal) supplier_ledger,
(select count(*) from available_advances where balance<0) overallocated_advances,
(select statement_paise from supplier_bank_control) supplier_statement_paise,
(select bank_paise from supplier_bank_control) supplier_bank_paise,
(select statement_paise-bank_paise from supplier_bank_control) supplier_bank_difference_paise,
(select matched from supplier_bank_control) bank_matches,
(select open_debits from supplier_bank_control) unresolved_bank_debits,
(select open_payments from supplier_bank_control) unreconciled_supplier_payments,
(select invalid from supplier_bank_control) bank_match_drift,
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
(select count(*) from invoices i left join receipts r using(intent) where r.amount is distinct from i.total) missing_receipts,
(select count(*) from receipts r left join invoices i using(intent) left join orders o on o.id::text=r.intent where i.id is null and o.state is distinct from 'FUNDED') unmatched,
(select count(*) from receipts r left join invoices i using(intent) where
 (r.amount-r.card>0 and not exists(select 1 from journal where debit='Cash' and amount=r.amount-r.card and source in (r.intent,i.id::text)))
 or (r.card>0 and not exists(select 1 from journal where debit='Bank' and amount=r.card and credit in ('Sales','Advances') and source in (r.intent,i.id::text)))) missing_journals,
(select coalesce(sum(amount),0) from journal where debit='Cash') journal_cash,
(select coalesce(sum(case when credit='Advances' then amount when debit='Advances' then -amount end),0) from journal) advances,
(select coalesce(sum((i->>'quantity')::int*(i->>'pricePaise')::bigint),0) from orders o cross join lateral jsonb_array_elements(o.detail->'items') i where state in ('FUNDED','PART_RELEASED') and i->>'released' is null)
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
 or (x.cost>0 and not exists(select from journal where source=x.source and debit='COGS' and credit='Inventory' and amount=x.cost))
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
(select count(*) from shifts s where counted is not null and counted<>opening+coalesce((select sum(amount-card) from receipts where shift=s.id),0)-coalesce((select sum(f.amount) from return_drawers f where f.refund_shift=s.id and f.approved is not null),0)-coalesce((select sum(c.amount) from pos_cancellations c where c.shift=s.id),0)) cash_differences`);
  const bank_reconciled = Number(r.bank_match_drift)===0 &&
    Number(r.unresolved_bank_debits)===0 && Number(r.unreconciled_supplier_payments)===0 &&
    r.supplier_statement_paise===r.supplier_bank_paise;
  const [physical] = await q("select * from physical_control");
  const ok = physical.consistentCounts && Number(r.bank_match_drift)===0 &&
    (!process.argv.includes("--require-bank-match") || bank_reconciled) &&
    (!process.argv.includes("--require-dock-clear") || physical.dockClear) &&
    (!process.argv.includes("--require-school-clear") || (physical.handoverComplete && physical.returnsClear)) &&
    [
      "dock_issue_drift","school_route_drift","blind_count_drift",
      "dock_sort_drift",
      "pickup_drift","cancellation_drift","allocation_drift","offline_drift","offline_return_drift",
      "price_drift",
      "refund_drift",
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
    r.trade_debt === r.debt_ledger &&
    r.agent_custody === r.custody_ledger &&
    r.purchase_payable === r.purchase_ledger &&
    r.supplier_advances === r.supplier_ledger &&
    r.inventory_value === r.inventory_ledger &&
    r.cash === r.journal_cash &&
    r.card_receipts === r.card_journal &&
    r.advances === r.owed;
  console.log(JSON.stringify({ ...r, physical, bank_reconciled, ok }));
  if (!ok) process.exitCode = 1;
  await c.query("commit");
} finally {
  await c.end();
}
