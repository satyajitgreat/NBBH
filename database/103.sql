-- A carried advance can reduce an opening item or a current document.
-- Keep the original application and reversal ledgers as the only source of usage.
alter table advance_applications alter column item drop not null,
 add column trade_id uuid references trade,
 add column purchase_id uuid references procurement,
 add constraint one_advance_target check(num_nonnulls(item,trade_id,purchase_id)=1);
create index applied_to_trade on advance_applications(trade_id) where trade_id is not null;
create index applied_to_purchase on advance_applications(purchase_id) where purchase_id is not null;
create view active_invoice_advances as
 select p.* from advance_applications p where p.item is null
 and not exists(select from advance_reversals r where r.application=p.reference);
create or replace view legacy_advance_entries as
 select a.reference,a.loc,a.code,a.kind,a.amount,a.balance,a.cancellation,null::text advance,null::text item,a.recorded,
 case a.kind when 'CUSTOMER_ADVANCE' then 'Opening' else 'SupplierPrepayment' end debit,
 case a.kind when 'CUSTOMER_ADVANCE' then 'CustomerDeposit' else 'Opening' end credit
 from legacy_advance_balances a
 union all
 select p.reference,a.loc,a.code,case when p.item is null then 'APPLY_INVOICE' else 'APPLY_ADVANCE' end,p.amount,null,r.reference,p.advance,coalesce(p.item,t.reference,b.reference),p.recorded,
 case a.kind when 'CUSTOMER_ADVANCE' then 'CustomerDeposit' else 'Payable' end,
 case a.kind when 'CUSTOMER_ADVANCE' then 'Receivable' else 'SupplierPrepayment' end
 from advance_applications p join legacy_advances a on p.advance=a.reference left join advance_reversals r on r.application=p.reference
 left join trade t on t.id=p.trade_id left join procurement b on b.id=p.purchase_id;
create or replace view exposure as
 select t.id,t.reference,t.debtor,t.channel,t.sku,t.quantity,t.invoice,t.cost,t.due_date,t.version,t.proof,t.authority,t.created_by,t.confirmed_by,
 t.invoice-coalesce(sum(c.amount) filter(where c.kind in ('COLLECT','BANK')),0)
 -coalesce((select sum(s.amount) from posted_splits s where s.trade_id=t.id),0)
 -coalesce((select sum(p.amount) from active_invoice_advances p where p.trade_id=t.id),0) outstanding,
 coalesce(sum(case c.kind when 'COLLECT' then c.amount when 'REMIT' then -c.amount when 'SETOFF' then -c.amount else 0 end),0) custody,
 coalesce(sum(c.amount) filter(where c.kind='REMIT'),0) remitted,
 coalesce(sum(c.amount) filter(where c.kind='SETOFF'),0) offset_amount from trade t left join collection_events c
 on c.trade_id=t.id and c.verifier is not null group by t.id;
create or replace view purchase_balances as
 with totals as (
 select coalesce(parent_id,id) id,sum(unit_cost*quantity)::bigint billed,null::text documents from procurement p
 where matched_at is not null and not exists(select from current_splits where purchase_id=coalesce(p.parent_id,p.id)) group by 1
 union all
 select purchase_id,sum(amount)::bigint,string_agg(reference,', ' order by created) from current_splits
 join split_matches on invoice_id=id group by purchase_id),
 credits as (
 select coalesce(p.parent_id,p.id) id,sum(s.amount)::bigint credited from inspection_status s
 join procurement p on p.id=s.purchase_line where s.amount is not null group by 1),
 payments as (
 select purchase_id id,sum(amount)::bigint paid from (
  select purchase_id,amount from posted_supplier_entries where purchase_id is not null
  union all select purchase_id,amount from active_invoice_advances where purchase_id is not null
 ) s group by 1)
 select h.id,h.reference,h.publisher,coalesce(h.invoice,t.documents) invoice,h.destination,h.creator,h.approver,t.billed,
 coalesce(c.credited,0) credited,coalesce(m.paid,0) paid,t.billed-coalesce(c.credited,0)-coalesce(m.paid,0) balance
 from procurement h join totals t on t.id=h.id left join credits c on c.id=h.id left join payments m on m.id=h.id;
