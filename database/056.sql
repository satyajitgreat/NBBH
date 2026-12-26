-- A receipt correction reverses the current incoming entry. Each proposal names the original recovery.
alter table commission_changes drop constraint commission_changes_kind_check, drop constraint commission_changes_check,
 add check((amount>0)=(proof is not null) and (kind<>'RECOVERY' or amount>0)),
 add column recovery uuid references commission_changes,
 add check(kind in ('RECOVERY','CORRECTION','RECEIPT')),
 add check((kind='RECEIPT')=(recovery is not null));
create index receipt_target on commission_changes(recovery,revision);
create view commission_receipts as
 select a.id,a.payment,a.reference,coalesce(r.amount,a.amount) amount,
 case when r.id is null then a.entry else r.replacement end journal_id,
 case when r.id is null then a.proof else r.proof end proof
 from commission_amendments a left join lateral(
 select c.id,c.amount,c.proof,d.replacement from commission_changes c join commission_decisions d on d.request=c.id
 where c.recovery=a.id and d.approved order by c.revision desc limit 1)r on true
 where a.approved and a.kind='RECOVERY';
create or replace view commission_positions as
 select p.*,coalesce(x.amount,p.amount) gross,coalesce(y.recovered,0)::bigint recovered,
 (coalesce(x.amount,p.amount)-coalesce(y.recovered,0))::bigint net,
 case when x.id is null then p.journal_id else x.replacement end active_entry,
 case when x.id is null then p.proof else x.proof end active_proof,
 p.version+y.applied::int revision,y.pending
 from commission_transfers p
 left join lateral(select c.id,c.amount,c.proof,d.replacement from commission_changes c join commission_decisions d on c.id=d.request
 where c.payment=p.id and d.approved and c.kind='CORRECTION' order by c.revision desc limit 1)x on true
 cross join lateral(select sum(case when c.kind='RECOVERY' then c.amount when c.kind='RECEIPT' then c.amount-j.amount else 0 end) filter(where d.approved) recovered,count(*) filter(where d.approved) applied,
 count(*) filter(where d.request is null)>0 pending from commission_changes c join journal j on j.id=c.original left join commission_decisions d on c.id=d.request where c.payment=p.id)y;
create or replace view mapped_book as select j.*,r.account,r.rail from bank_book j left join current_routes r on r.journal_id=j.id
 where not exists(select from bank_fees f where f.journal_id=j.id)
 and not exists(select from bank_reversals f where f.adjustment=j.id)
 and not exists(select from bank_change_reviews f where f.adjustment=j.id)
 and not exists(select from deposit_changes c where c.approved is not false and c.journal_id=j.id)
 and not exists(select from deposit_decisions d where d.adjustment=j.id)
 and not exists(select from commission_changes c left join commission_decisions d on d.request=c.id
 where c.kind in ('CORRECTION','RECEIPT') and (c.original=j.id or d.entry=j.id) and d.approved is not false);

-- An account identifies a school. An invoice requires its own event assignment.
create table trade_links(
 id uuid primary key,reference text unique not null,debtor text not null references debtors,
 invoice uuid references trade,event text references events,code text,revision int not null check(revision>0),
 account_version int not null,event_version int,reason text not null,maker text not null references users,
 created timestamptz not null default now(),
 check((event is null)=(event_version is null)),
 check(invoice is not null or event is null),check(invoice is null or (event is null)=(code is null))
);
create index trade_link_target on trade_links(debtor,invoice,revision);
create table trade_link_reviews(
 request uuid primary key references trade_links,reviewer text not null references users,approved boolean not null,
 reason text not null,reviewed timestamptz not null default now()
);
create trigger keep_trade_links before update or delete on trade_links for each row execute function immutable_record();
create trigger keep_trade_link_reviews before update or delete on trade_link_reviews for each row execute function immutable_record();
create view active_trade_links as
 select distinct on (t.debtor,t.invoice) t.* from trade_links t join trade_link_reviews r on t.id=r.request where r.approved
 order by t.debtor,t.invoice,t.revision desc;
create view school_accounts as
 select d.id,l.code,l.reference,coalesce(l.revision,0)+1 version from debtors d left join active_trade_links l on l.debtor=d.id and l.invoice is null where d.kind='SCHOOL';
create view school_invoices as
 select t.id,t.reference,t.debtor,t.channel,t.authority,t.proof,t.invoice,t.cost,j.at,l.event,l.code,l.reference assignment,
 coalesce(l.revision,0)+1 version
 from trade t join school_accounts a on a.id=t.debtor join journal j on j.source=t.id::text and j.credit='Sales' and j.debit='Receivable'
 left join active_trade_links l on l.invoice=t.id and l.debtor=t.debtor
 where t.confirmed_by is not null and t.channel in ('SCHOOL','ROUTED');
create view school_trade_entries as
 with origins as (
 select id invoice_id,id::text source from trade
 union all select invoice_id,id::text from customer_documents where kind='NOTE'
 union all select a.invoice_id,a.id::text from customer_actions a where a.kind='RETURN'
 union all select d.invoice_id,a.id::text from customer_actions a join customer_documents d on d.id=a.document_id where a.kind='REVERSE' and d.kind='NOTE')
 select i.event loc,j.at,j.id journal_id,j.source,i.reference invoice,i.id trade_id,i.channel,i.assignment,
 case when j.debit='COGS' or j.credit='COGS' then 'COGS' else 'SALES' end kind,
 case when j.debit in ('Sales','SalesAllowances') or j.credit='COGS' then -j.amount else j.amount end amount
 from origins o join school_invoices i on i.id=o.invoice_id join journal j on j.source=o.source and j.loc='trade/'||i.debtor
 where i.event is not null and (j.debit in ('COGS','Sales','SalesAllowances') or j.credit in ('COGS','Sales','SalesAllowances'));
alter view profitability_entries rename to retail_profitability_entries;
create view profitability_entries as
 select * from retail_profitability_entries
 union all select loc,at,journal_id,source,kind,amount,assignment,channel from school_trade_entries;
create or replace view event_cost_results as
 with ledger as (
 select loc,coalesce(sum(amount) filter(where kind='SALES'),0) sales,coalesce(sum(amount) filter(where kind='COGS'),0) cost,
 coalesce(sum(amount) filter(where kind='FEES'),0) fees,coalesce(sum(amount) filter(where kind='COMMISSION'),0) commission
 from profitability_entries group by loc),
 totals as (
 select e.id loc,coalesce(l.sales,0) sales,coalesce(l.cost,0) cost,coalesce(l.fees,0) fees,coalesce(l.commission,0) commission,
 coalesce((select sum(amount) from school_estimates where loc=e.id and assigned is null),0) estimated,
 coalesce((select sum(amount) from current_parts where event=e.id and kind='DIRECT'),0)
 +coalesce((select sum(amount) from expense_pool where loc=e.id and plan is null),0) actual,
 coalesce((select sum(amount) from current_parts where event=e.id and kind='SHARED'),0) overhead
 from events e left join ledger l on l.loc=e.id),
 results as (select *,fees+estimated+actual expense,sales-cost-commission-fees-estimated-actual contribution from totals)
 select loc,sales::float8,cost::float8,commission::float8,expense::float8,contribution::float8,
 case when sales>0 then round(contribution*100/sales,2)::float8 end margin,
 (sales-cost)::float8 "grossPaise",fees::float8 "feesPaise",estimated::float8 "estimatedPaise",
 actual::float8 "actualPaise",overhead::float8 "overheadPaise",(contribution-overhead)::float8 "afterOverheadPaise",
 case when sales>0 then round((contribution-overhead)*100/sales,2)::float8 end "afterOverheadMargin"
 from results where sales<>0 or cost<>0 or expense<>0 or overhead<>0 or commission<>0;
