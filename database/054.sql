-- The predecessor remains immutable. Approval alone shortens its effective range.
alter table accounting_requests add column predecessor uuid references accounting_requests,
 add column payee text check(length(trim(payee)) between 2 and 100);
create index commission_predecessor on accounting_requests(predecessor);
create view fee_versions as
 select q.*,coalesce(n.starts-1,q.ends) effective_end,n.reference successor
 from accounting_requests q join accounting_reviews r on r.request_id=q.id and r.approved
 left join (select p.* from accounting_requests p join accounting_reviews a on a.request_id=p.id where a.approved)n on n.predecessor=q.id
 where q.school is not null;
create table commission_payments(
 id uuid primary key,agreement uuid not null references accounting_requests,reference text not null unique,
 maker text not null references users,payee text not null check(length(trim(payee)) between 2 and 100),amount bigint not null check(amount>0),reason text not null,created timestamptz not null default now()
);
create index payment_agreement on commission_payments(agreement);
create table commission_authorizations(
 payment uuid primary key references commission_payments,reviewer text not null references users,
 approved boolean not null,reason text not null,reviewed timestamptz not null default now()
);
create table commission_results(
 payment uuid primary key references commission_authorizations,actor text not null references users,
 paid boolean not null,proof text unique,journal_id bigint unique references journal,reason text not null,completed timestamptz not null default now(),
 check(paid=(proof is not null) and paid=(journal_id is not null))
);
do $$declare t text;begin foreach t in array array['commission_payments','commission_authorizations','commission_results'] loop
 execute format('create trigger keep_%I before update or delete on %I for each row execute function immutable_record()',t,t);
end loop;end$$;
create view commission_transfers as
 select p.*,q.reference contract,q.school,r.reviewer,r.reason decision,r.reviewed,f.actor,f.reason outcome,f.completed,f.proof,f.journal_id,
 case when f.paid then 'PAID' when not f.paid then 'CANCELLED' when r.approved then 'AUTHORIZED' when not r.approved then 'DECLINED' else 'PENDING' end state,
 1+(r.payment is not null)::int+(f.payment is not null)::int version
 from commission_payments p join accounting_requests q on q.id=p.agreement
 left join commission_authorizations r on r.payment=p.id left join commission_results f on f.payment=p.id;
alter view accounting_register rename to accounting_base;
create view accounting_register as
 select b.*,coalesce(q.payee,x.confirmed) payee,q.predecessor,prev.reference "previousReference",v.successor,v.effective_end::text "effectiveEnd",
 x.paid::float8 "paidPaise",x.held::float8 "reservedPaise",b."commissionPaise"-x.paid::float8 "balancePaise"
 from accounting_base b join accounting_requests q on q.id=b.id
 left join accounting_requests prev on prev.id=q.predecessor left join fee_versions v on v.id=q.id
 cross join lateral(select min(payee) filter(where state in ('AUTHORIZED','PAID','CANCELLED')) confirmed,coalesce(sum(amount) filter(where state='PAID'),0) paid,
 coalesce(sum(amount) filter(where state in ('PENDING','AUTHORIZED')),0) held from commission_transfers where agreement=q.id)x;

create or replace view bank_book as
 select j.id,j.source,j.amount,(j.at at time zone 'Asia/Kolkata')::date::text booked,
 case when j.debit='Bank' then 'IN' else 'OUT' end direction,
 upper(coalesce(d.reference,c.reference,s.reference,f.reference,v.reference,card.reference,p.proof,j.source)) reference,
 upper(prior.reference) reversal_of
 from journal j left join commission_results p on p.journal_id=j.id
 left join customer_documents d on d.id::text=j.source
 left join collections c on c.id::text=j.source
 left join supplier_entries s on 'SUPPLIER:'||s.id=j.source
 left join refund_results f on f.action_id::text=j.source and f.paid
 left join customer_reversals v on v.id::text=j.source
 left join customer_documents prior on prior.id=v.document_id
 left join invoices i on i.id::text=j.source
 left join receipts r on r.intent=i.intent
 left join receipt_tenders card on card.receipt=r.id and card.kind='CARD'
 where j.debit='Bank' or j.credit='Bank';
create index if not exists cost_source_detail on cost_history(source,id);
-- Accruals belong to their posting day. Reviewed expense splits restate the original expense day.
create view profitability_entries as
 select j.loc,j.at,j.id journal_id,j.source,
 case when j.credit='Sales' or j.debit='Sales' then 'SALES'
 when j.credit='COGS' or j.debit='COGS' then 'COGS'
 when j.credit='Commission' or j.debit='Commission' then 'COMMISSION' else 'FEES' end kind,
 case when j.debit='Sales' or j.credit in ('COGS','Commission','BankFees') then -j.amount else j.amount end amount,
 null::text allocation,null::text category
 from journal j join events e on e.id=j.loc where j.debit in ('Sales','COGS','BankFees','Commission') or j.credit in ('Sales','COGS','BankFees','Commission')
 union all select loc,at,id,source,'ESTIMATE',amount,null,null from school_estimates where assigned is null
 union all select x.loc,x.at,x.id,x.source,'DIRECT',x.amount,null,null from expense_pool x join events e on e.id=x.loc where x.plan is null
 union all select c.event,j.at,j.id,j.source,c.kind,c.amount,c.reference,c.category from current_parts c join journal j on j.id=c.journal_id where c.event is not null;
