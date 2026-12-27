-- Carried deposits are not current-period sales or new bank receipts.
create table legacy_advances(
 reference text primary key,batch uuid not null references control_reviews,
 kind text not null check(kind in ('CUSTOMER_ADVANCE','SUPPLIER_ADVANCE')),
 code text not null,loc text not null,amount bigint not null check(amount>0),
 recorded timestamptz not null default clock_timestamp()
);
create table advance_applications(
 reference text primary key,batch uuid not null references control_reviews,
 advance text not null references legacy_advances,item text not null references opening_items,
 amount bigint not null check(amount>0),recorded timestamptz not null default clock_timestamp()
);
create index advance_by_item on advance_applications(item);
create index advance_by_source on advance_applications(advance);
create table advance_reversals(
 reference text primary key,batch uuid not null references control_reviews,
 advance text unique references legacy_advances,application text unique references advance_applications,
 recorded timestamptz not null default clock_timestamp(),check(num_nonnulls(advance,application)=1)
);
do $$ declare t text; begin
 foreach t in array array['legacy_advances','advance_applications','advance_reversals'] loop
 execute format('create trigger preserve_advance before update or delete on %I for each row execute function immutable_record()',t);
 end loop;
end $$;
create view legacy_advance_balances as
 select a.*,r.reference cancellation,
 case when r.reference is not null then 0 else a.amount-coalesce((select sum(p.amount) from advance_applications p
 where p.advance=a.reference and not exists(select from advance_reversals c where c.application=p.reference)),0) end balance
 from legacy_advances a left join advance_reversals r on r.advance=a.reference;
create or replace view opening_due as
 select i.reference,i.batch,i.kind,i.code,i.loc,i.quantity,coalesce(r.amount,i.amount) amount,
 coalesce(r.amount,i.amount)-coalesce((select sum(p.amount) from opening_payments p
 where p.item=i.reference and not exists(select from opening_payment_voids v where v.payment=p.reference)),0)
 -coalesce((select sum(a.amount) from advance_applications a where a.item=i.reference
 and not exists(select from advance_reversals v where v.application=a.reference)),0) balance,
 coalesce(r.revision,0) revision,i.amount initial
 from opening_items i left join lateral(select * from opening_revisions a where a.item=i.reference order by revision desc limit 1) r on true
 where i.kind in ('AR','AP');
create view legacy_advance_entries as
 select a.reference,a.loc,a.code,a.kind,a.amount,a.balance,a.cancellation,null::text advance,null::text item,a.recorded,
 case a.kind when 'CUSTOMER_ADVANCE' then 'Opening' else 'SupplierPrepayment' end debit,
 case a.kind when 'CUSTOMER_ADVANCE' then 'CustomerDeposit' else 'Opening' end credit
 from legacy_advance_balances a
 union all
 select p.reference,a.loc,a.code,'APPLY_ADVANCE',p.amount,null,r.reference,p.advance,p.item,p.recorded,
 case a.kind when 'CUSTOMER_ADVANCE' then 'CustomerDeposit' else 'Payable' end,
 case a.kind when 'CUSTOMER_ADVANCE' then 'Receivable' else 'SupplierPrepayment' end
 from advance_applications p join legacy_advances a on p.advance=a.reference left join advance_reversals r on r.application=p.reference;
create view opening_document_ids as
 select upper(reference) ref from opening_items union all select upper(reference) from treasury_openings
 union all select upper(reference) from opening_revisions union all select upper(reference) from opening_payments
 union all select upper(reference) from opening_payment_voids union all select upper(reference) from legacy_advances
 union all select upper(reference) from advance_applications union all select upper(reference) from advance_reversals;
