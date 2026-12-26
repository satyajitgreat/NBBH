-- Cutoffs are transaction local and affect only reporting views.
create function profit_cutoff() returns timestamptz language sql stable as $$
 select coalesce(nullif(current_setting('nbbh.profit_cutoff',true),'')::timestamptz,'infinity')
$$;
create view historical_school_directory as select e.id event,e.name label,l.code,l.name,l.academic_year,l.reference,coalesce(l.revision,0)+1 version
 from events e left join lateral(select s.* from school_links s join school_link_reviews r on r.request=s.id
 where s.event=e.id and r.approved and r.reviewed<=profit_cutoff() order by s.revision desc limit 1)l on true;
create view historical_active_trade_links as
 select distinct on (t.debtor,t.invoice) t.* from trade_links t join trade_link_reviews r on t.id=r.request where r.approved and r.reviewed<=profit_cutoff()
 order by t.debtor,t.invoice,t.revision desc;
create view historical_school_accounts as
 select d.id,l.code,l.reference,coalesce(l.revision,0)+1 version from debtors d left join historical_active_trade_links l on l.debtor=d.id and l.invoice is null where d.kind='SCHOOL';
create view historical_school_invoices as
 select t.id,t.reference,t.debtor,t.channel,t.authority,t.proof,t.invoice,t.cost,j.at,l.event,l.code,l.reference assignment,
 coalesce(l.revision,0)+1 version
 from trade t join historical_school_accounts a on a.id=t.debtor join journal j on j.source=t.id::text and j.credit='Sales' and j.debit='Receivable'
 left join historical_active_trade_links l on l.invoice=t.id and l.debtor=t.debtor
 where t.confirmed_by is not null and t.channel in ('SCHOOL','ROUTED');
create view historical_school_trade_entries as
 with origins as (
 select id invoice_id,id::text source from trade
 union all select invoice_id,id::text from customer_documents where kind='NOTE'
 union all select a.invoice_id,a.id::text from customer_actions a where a.kind='RETURN'
 union all select d.invoice_id,a.id::text from customer_actions a join customer_documents d on d.id=a.document_id where a.kind='REVERSE' and d.kind='NOTE')
 select i.event loc,j.at,j.id journal_id,j.source,i.reference invoice,i.id trade_id,i.channel,i.assignment,
 case when j.debit='COGS' or j.credit='COGS' then 'COGS' else 'SALES' end kind,
 case when j.debit in ('Sales','SalesAllowances') or j.credit='COGS' then -j.amount else j.amount end amount
 from origins o join historical_school_invoices i on i.id=o.invoice_id join journal j on j.source=o.source and j.loc='trade/'||i.debtor
 where i.event is not null and (j.debit in ('COGS','Sales','SalesAllowances') or j.credit in ('COGS','Sales','SalesAllowances'));
create view historical_effective_costs as
 select distinct on (p.journal_id) p.*,r.reviewed from cost_plans p join cost_reviews r on r.plan=p.id
 where r.approved and r.reviewed<=profit_cutoff() order by p.journal_id,p.revision desc;
create view historical_current_parts as
 select l.*,p.journal_id,p.category,p.reference,p.revision from cost_parts l join historical_effective_costs p on p.id=l.plan;
create view historical_adjusted_expenses as
 select j.id,j.loc,j.source,j.at,coalesce(c.replacement,j.amount) amount
 from journal j left join (select original,replacement from expense_corrections join accounting_reviews using(request_id) where approved and reviewed<=profit_cutoff())c on c.original=j.id
 where j.at<=profit_cutoff() and j.debit='Expense' and j.credit in ('Cash','Accrued','Bank') and j.source not like 'CORRECT:%';
create view historical_expense_pool as
 select e.*,coalesce(x.reference,v.reference) reference,coalesce(x.payee,v.payee) payee,coalesce(x.proof,v.proof) proof,
 coalesce(p.revision,0)+1 version,p.id plan,coalesce(z.assigned,case when p.id is null and school.id is not null then e.amount else 0 end)::bigint assigned,
 (e.amount-coalesce(z.assigned,case when p.id is null and school.id is not null then e.amount else 0 end))::bigint remaining
 from historical_adjusted_expenses e left join events school on school.id=e.loc
 left join payout_register x on x."journalId"=e.id::text
 left join voucher_reviews r on r.journal_id=e.id left join cost_vouchers v on v.id=r.voucher
 left join historical_effective_costs p on p.journal_id=e.id
 left join lateral(select sum(amount) assigned from cost_parts where plan=p.id)z on true
 where x.id is not null or v.id is not null;
create view historical_school_estimates as
 select e.*,a.event assigned from historical_adjusted_expenses e join events t on t.id=e.loc
 left join historical_current_parts a on a.estimate=e.id where not exists(select from historical_expense_pool x where x.id=e.id);
create view historical_retail_profitability_entries as
 select j.loc,j.at,j.id journal_id,j.source,
 case when j.credit='Sales' or j.debit='Sales' then 'SALES'
 when j.credit='COGS' or j.debit='COGS' then 'COGS'
 when j.credit='Commission' or j.debit='Commission' then 'COMMISSION' else 'FEES' end kind,
 case when j.debit='Sales' or j.credit in ('COGS','Commission','BankFees') then -j.amount else j.amount end amount,
 null::text allocation,null::text category
 from journal j join events e on e.id=j.loc where j.debit in ('Sales','COGS','BankFees','Commission') or j.credit in ('Sales','COGS','BankFees','Commission')
 union all select loc,at,id,source,'ESTIMATE',amount,null,null from historical_school_estimates where assigned is null
 union all select x.loc,x.at,x.id,x.source,'DIRECT',x.amount,null,null from historical_expense_pool x join events e on e.id=x.loc where x.plan is null
 union all select c.event,j.at,j.id,j.source,c.kind,c.amount,c.reference,c.category from historical_current_parts c join journal j on j.id=c.journal_id where c.event is not null;

create table sale_cost_requests(
 id uuid primary key, reference text unique not null, maker text not null references users,
 reason text not null, created timestamptz not null default clock_timestamp(),
 line bigint references cost_history, purchase uuid references procurement,
 source text not null, evidence jsonb not null, check(line is not null or purchase is null)
);
create table sale_cost_reviews(
 request uuid primary key references sale_cost_requests, reviewer text not null references users,
 approved boolean not null, reason text not null, reviewed timestamptz not null default clock_timestamp(),
 posting bigint unique references journal
);
create trigger retain_requests before update or delete on sale_cost_requests for each row execute function immutable_record();
create trigger retain_reviews before update or delete on sale_cost_reviews for each row execute function immutable_record();

create view sale_cost_gaps as
 with known as (
 select i.loc,h.source,min(i.number)::text invoice,sum(h.units*h.unit_cost)::bigint expected
 from cost_history h join invoices i on i.id=h.invoice join events e on e.id=i.loc
 where exists(select from journal j where j.loc=i.loc and j.source=h.source and (j.credit='Sales' or j.debit='Sales'))
 group by i.loc,h.source having count(distinct h.invoice)=1),
 posted as (
 select j.loc,coalesce(q.source,j.source) source,sum(case when j.debit='COGS' then j.amount else -j.amount end)::bigint booked
 from journal j left join sale_cost_reviews r on r.posting=j.id left join sale_cost_requests q on q.id=r.request
 where (j.debit='COGS' and j.credit='Inventory') or (j.credit='COGS' and j.debit='Inventory')
 group by 1,2)
 select k.*,coalesce(p.booked,0) booked from known k left join posted p using(loc,source)
 where k.expected<>coalesce(p.booked,0);

create view supplier_links as
 select distinct on (q.line) q.line,q.purchase,q.reference,q.id,r.reviewed
 from sale_cost_requests q join sale_cost_reviews r on r.request=q.id
 where q.line is not null and r.approved and r.reviewed<=profit_cutoff()
 order by q.line,r.reviewed desc,q.id;

-- Reconstruct the approved purchasing basis at the report cutoff.
create view linked_basis as
 select g.id,g.reference,g.sku,g.received-coalesce(c.units,0) units,
 g.received*g.unit_cost-coalesce(c.amount,0)+coalesce(p.amount,0) landed,
 coalesce(l.used,0) used
 from landed_goods g
 left join lateral(select sum(units) units,sum(amount) amount from credited_goods where purchase=g.id and verified<=profit_cutoff())c on true
 left join lateral(select sum(amount) amount from historical_current_parts where purchase=g.id)p on true
 left join lateral(select sum(h.units) used from supplier_links s join cost_history h on h.id=s.line where s.purchase=g.id)l on true
 where g.matched;

-- Cumulative rounding conserves paise. Returns unwind the original allocation.
create view supplier_variances as
 with sales as (
 select h.id,h.units,h.unit_cost,b.landed,b.units available,b.used,b.reference purchase,s.reference,
 sum(h.units) over(partition by b.id order by h.id)-h.units offset_units
 from supplier_links s join cost_history h on h.id=s.line join linked_basis b on b.id=s.purchase),
 slices as (
 select s.*,h.id history,h.source,h.invoice,h.sku,h.at,h.units qty,
 case when h.original is null then 0 else
 coalesce(-sum(h.units) filter(where h.original is not null) over(partition by s.id order by h.id rows between unbounded preceding and 1 preceding),0) end prior
 from sales s join cost_history h on coalesce(h.original,h.id)=s.id where h.at<=profit_cutoff())
 select i.loc,i.number::text invoice,s.source,s.sku,s.at,s.qty,s.purchase,s.reference,s.available,s.used,s.landed,s.history,
 case when s.available>=s.used and s.landed>=0 then
 (sign(s.qty)*(round(s.landed*(s.offset_units+s.prior+abs(s.qty))/s.available)
 -round(s.landed*(s.offset_units+s.prior)/s.available))-s.qty*s.unit_cost)::bigint end delta
 from slices s join invoices i on i.id=s.invoice;

-- Record only the change since the previous calculation. Link revisions,
-- freight, verified credits and returns each have their own effective date.
create table supplier_adjustments(
 id bigserial primary key,history bigint not null references cost_history,
 at timestamptz not null,reason text not null,reference text not null,purchase text not null,
 change bigint not null check(change<>0),target bigint not null,
 retained bigint not null,used bigint not null,landed bigint not null
);
create index supplier_change_history on supplier_adjustments(history,id desc);
create trigger retain_adjustment before update or delete on supplier_adjustments for each row execute function immutable_record();
create function record_supplier_change() returns trigger language plpgsql as $$
declare cause text;stamp timestamptz;
begin
 if tg_table_name='cost_history' then
   if new.original is null or not exists(select from supplier_links where line=new.original and purchase is not null) then return new;end if;
   cause:='RETURN:'||new.source;stamp:=new.at;
 elsif tg_table_name='sale_cost_reviews' then
   if not new.approved then return new;end if;
   select 'LINK:'||reference into cause from sale_cost_requests where id=new.request and line is not null;
   if cause is null then return new;end if;
   stamp:=new.reviewed;
 elsif tg_table_name='publisher_credits' then
   cause:='CREDIT:'||new.reference;stamp:=new.verified;
 else
   if not new.approved then return new;end if;
   select 'PLAN:'||reference into cause from cost_plans where id=new.plan;
   stamp:=new.reviewed;
 end if;
 perform pg_advisory_xact_lock(57002,1);
 insert into supplier_adjustments(history,at,reason,reference,purchase,change,target,retained,used,landed)
 with last_change as (select distinct on(history) * from supplier_adjustments order by history,id desc)
 select coalesce(v.history,l.history),stamp,cause,coalesce(v.reference,l.reference),coalesce(v.purchase,l.purchase),
 coalesce(v.delta,0)-coalesce(l.target,0),coalesce(v.delta,0),coalesce(v.available,l.retained),coalesce(v.used,l.used),coalesce(v.landed,l.landed)
 from supplier_variances v full join last_change l using(history)
 where coalesce(v.delta,0)<>coalesce(l.target,0);
 return new;
end$$;
create trigger post_supplier_link after insert on sale_cost_reviews for each row execute function record_supplier_change();
create trigger post_supplier_charge after insert on cost_reviews for each row execute function record_supplier_change();
create trigger post_supplier_credit after insert on publisher_credits for each row execute function record_supplier_change();
create trigger post_supplier_return after insert on cost_history for each row execute function record_supplier_change();

create view profit_history as
 select * from historical_retail_profitability_entries where at<=profit_cutoff()
 union all select loc,at,journal_id,source,kind,amount,assignment,channel from historical_school_trade_entries where at<=profit_cutoff()
 union all select i.loc,a.at,j.id,h.source,'BASIS',a.change,a.reference,a.reason
 from supplier_adjustments a join cost_history h on h.id=a.history join invoices i on i.id=h.invoice
 join journal j on j.loc=i.loc and j.source=h.source and (j.credit='Sales' or j.debit='Sales')
 where a.at<=profit_cutoff();
create or replace view event_cost_results as
 with ledger as (
 select loc,coalesce(sum(amount) filter(where kind='SALES'),0) sales,coalesce(sum(amount) filter(where kind in ('COGS','BASIS')),0) cost,
 coalesce(sum(amount) filter(where kind='FEES'),0) fees,coalesce(sum(amount) filter(where kind='COMMISSION'),0) commission
 from profit_history group by loc),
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
-- A legacy cash invoice may be missing both cost evidence and its journal.
-- Restrict reconstruction to fully handed-over invoices with matching moves.
alter view unallocated_sales rename to posted_unallocated_sales;
create view unallocated_sales as
 select * from posted_unallocated_sales
 union all
 select i.id,i.number::text,i.loc,i.id::text,0::float8,x.lines
 from invoices i join events e on e.id=i.loc
 cross join lateral (
 select jsonb_agg(jsonb_build_object('sku',l.sku,'units',l.units) order by l.sku) lines,
 bool_and(l.units>0 and l.units=coalesce((select -sum(m.units) from moves m where m.source=i.id::text and m.loc=i.loc and m.sku=l.sku),0)) verified
 from (select b->>'skuId' sku,sum((b->>'quantity')::int) units from jsonb_array_elements(i.items) g
 cross join lateral jsonb_array_elements(g->'items') b where b->>'disposition'='HAND_OVER' group by 1)l)x
 where x.verified and i.items->0 ? 'items'
 and not exists(select from jsonb_array_elements(i.items) g cross join lateral jsonb_array_elements(g->'items') b where coalesce(b->>'disposition','') not in ('HAND_OVER','EXCLUDE'))
 and exists(select from journal j where j.source=i.id::text and j.loc=i.loc and j.credit='Sales' and j.amount=i.total)
 and not exists(select from journal j where j.source in(i.id::text,'issue:'||i.id) and (j.debit='COGS' or j.credit='COGS'))
 and not exists(select from cost_history where invoice=i.id)
 and not exists(select from refunds where invoice=i.id)
 and not exists(select from pos_pickups where invoice=i.id);
