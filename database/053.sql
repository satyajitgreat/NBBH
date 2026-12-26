-- Reviewed expenditure and management allocations. Nothing here reprices stock.
create table cost_vouchers(
 id uuid primary key,reference text unique not null,payee text not null,proof text unique not null,
 amount bigint not null check(amount>0),reason text not null,maker text not null references users,
 created timestamptz not null default clock_timestamp()
);
create table voucher_reviews(
 voucher uuid primary key references cost_vouchers,approved boolean not null,reviewer text not null references users,
 reason text not null,reviewed timestamptz not null default clock_timestamp(),
 journal_id bigint unique references journal,check(approved=(journal_id is not null))
);
create table cost_plans(
 id uuid primary key,journal_id bigint not null references journal,reference text unique not null,
 maker text not null references users,reason text not null,revision int not null check(revision>0),
 category text not null check(category in ('FREIGHT','HANDLING','WAGES','DELIVERY','PACKING','OTHER')),
 basis text not null check(basis in ('UNITS','VALUE','MANUAL')),
 source_amount bigint not null check(source_amount>0),created timestamptz not null default clock_timestamp()
);
create index cost_by_source on cost_plans(journal_id,revision);
create table cost_parts(
 plan uuid references cost_plans,position int,kind text not null check(kind in ('LANDED','DIRECT','SHARED')),
 purchase uuid references procurement,event text references events,estimate bigint references journal,
 units int,goods bigint,amount bigint not null check(amount>0),
 primary key(plan,position),unique(plan,purchase),unique(plan,estimate),
 check((kind='LANDED')=(purchase is not null) and (kind='LANDED')=(event is null)),
 check(kind='DIRECT' or estimate is null)
);
create index landed_by_purchase on cost_parts(purchase);
create index assigned_by_event on cost_parts(event);
create table cost_reviews(
 plan uuid primary key references cost_plans,reviewer text not null references users,
 approved boolean not null,reason text not null,reviewed timestamptz not null default clock_timestamp()
);
do $$declare t text;begin foreach t in array array['cost_vouchers','voucher_reviews','cost_plans','cost_parts','cost_reviews'] loop
 execute format('create trigger retain_%I before update or delete on %I for each row execute function immutable_record()',t,t);
end loop;end$$;
create view effective_costs as
 select distinct on (p.journal_id) p.*,r.reviewed from cost_plans p join cost_reviews r on r.plan=p.id
 where r.approved order by p.journal_id,p.revision desc;
create view current_parts as
 select l.*,p.journal_id,p.category,p.reference,p.revision from cost_parts l join effective_costs p on p.id=l.plan;
create view credited_goods as
 select d.purchase_line purchase,c.case_id,c.seq,c.publisher,c.reference,c.verified,c.verified_by,c.reason,
 coalesce(c.units,i.quantity) units,i.sku,c.amount,(i.cost*coalesce(c.units,i.quantity)) inventory,
 'CREDIT:'||c.case_id||case when c.seq=1 then '' else ':'||c.seq end source
 from publisher_credits c join inspection_decisions d using(case_id) join inspection_cases i on i.id=c.case_id;
create view landed_goods as
 select p.id,coalesce(h.reference,p.reference) reference,p.sku,p.publisher,p.destination,p.received,p.unit_cost,
 p.received-coalesce(x.units,0)::int units,coalesce(x.amount,0)::bigint credits,
 (p.received*p.unit_cost-coalesce(x.amount,0))::bigint goods,coalesce(y.amount,0)::bigint charges,
 (p.received*p.unit_cost-coalesce(x.amount,0)+coalesce(y.amount,0))::bigint landed,
 p.matched_at is not null matched
 from procurement p left join procurement h on h.id=p.parent_id
 left join lateral(select sum(amount) amount,sum(units) units from credited_goods where purchase=p.id)x on true
 left join lateral(select sum(amount) amount from current_parts where purchase=p.id)y on true
 where p.received>0;
create view adjusted_expenses as
 select j.id,j.loc,j.source,j.at,coalesce(c.replacement,j.amount) amount
 from journal j left join (select original,replacement from expense_corrections join accounting_reviews using(request_id) where approved)c on c.original=j.id
 where j.debit='Expense' and j.credit in ('Cash','Accrued','Bank') and j.source not like 'CORRECT:%';
create view expense_pool as
 select e.*,coalesce(x.reference,v.reference) reference,coalesce(x.payee,v.payee) payee,coalesce(x.proof,v.proof) proof,
 coalesce(p.revision,0)+1 version,p.id plan,coalesce(z.assigned,case when p.id is null and school.id is not null then e.amount else 0 end)::bigint assigned,
 (e.amount-coalesce(z.assigned,case when p.id is null and school.id is not null then e.amount else 0 end))::bigint remaining
 from adjusted_expenses e left join events school on school.id=e.loc
 left join payout_register x on x."journalId"=e.id::text
 left join voucher_reviews r on r.journal_id=e.id left join cost_vouchers v on v.id=r.voucher
 left join effective_costs p on p.journal_id=e.id
 left join lateral(select sum(amount) assigned from cost_parts where plan=p.id)z on true
 where x.id is not null or v.id is not null;
create view school_estimates as
 select e.*,a.event assigned from adjusted_expenses e join events t on t.id=e.loc
 left join current_parts a on a.estimate=e.id where not exists(select from expense_pool x where x.id=e.id);
create view event_cost_results as
 with ledger as (
 select loc,sum(case when credit='Sales' then amount when debit='Sales' then -amount else 0 end) sales,
 sum(case when debit='COGS' then amount when credit='COGS' then -amount else 0 end) cost,
 sum(case when debit='BankFees' then amount when credit='BankFees' then -amount else 0 end) fees,
 sum(case when debit='Commission' then amount when credit='Commission' then -amount else 0 end) commission
 from journal join events e on e.id=loc group by loc),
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
create table expense_proofs(proof text primary key);
insert into expense_proofs select upper(proof) from payout_results where paid;
create function claim_expense_proof() returns trigger language plpgsql as $proof$
begin
 if tg_table_name='payout_results' then insert into expense_proofs values(upper(new.proof));
 else insert into expense_proofs select upper(proof) from cost_vouchers where id=new.voucher;
 end if;
 return new;
end$proof$;
create trigger paid_proof before insert on payout_results for each row when(new.paid) execute function claim_expense_proof();
create trigger accrued_proof before insert on voucher_reviews for each row when(new.approved) execute function claim_expense_proof();
create trigger retain_expense_proofs before update or delete on expense_proofs for each row execute function immutable_record();
