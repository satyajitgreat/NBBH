-- Single and grouped matches compete for the same unique journal claim.
alter table bank_reviews add column members bigint[] not null default '{}'
 check(cardinality(members)=0 or (journal_id is null and cardinality(members) between 2 and 100));
create table bank_claims(journal_id bigint primary key references journal,row_id uuid not null references bank_reviews);
insert into bank_claims select journal_id,row_id from bank_reviews where journal_id is not null;
create function claim_bank() returns trigger language plpgsql as $$
begin
 insert into bank_claims select j,new.row_id from unnest(array_append(new.members,new.journal_id)) j where j is not null;
 return new;
end $$;
create trigger record_bank after insert on bank_reviews for each row execute function claim_bank();

create table accounting_requests(
 id uuid primary key, reference text unique not null, maker text not null references users,reason text not null,
 created timestamptz not null default clock_timestamp(), ends date not null,
 school text references events,additional text[] not null default '{}',starts date,bps int check(bps between 1 and 10000),fixed bigint check(fixed>0),
 cap bigint check(cap>0),excluded text[] not null default '{}',
 entries bigint,total numeric,watermark bigint,
 check((school is null and entries is not null and total is not null and watermark is not null)
 or (school is not null and starts is not null and starts<=ends and num_nonnulls(bps,fixed)=1))
);
create table expense_corrections(
 request_id uuid primary key references accounting_requests,original bigint not null references journal,
 replacement bigint not null check(replacement>=0)
);
create table accounting_reviews(
 request_id uuid primary key references accounting_requests, reviewer text not null references users,
 approved boolean not null,reason text not null,reviewed timestamptz not null default clock_timestamp()
);
create view closed_periods as select q.* from accounting_requests q join accounting_reviews r on q.id=r.request_id
 where r.approved and q.school is null and not exists(select from expense_corrections e where e.request_id=q.id);
create function guard_period() returns trigger language plpgsql as $$
begin
 if new.at is null or exists(select from closed_periods where ends >= (new.at at time zone 'Asia/Kolkata')::date)
 then raise exception 'PERIOD_CLOSED' using errcode='P9047'; end if;
 return new;
end $$;
create trigger guard_period before insert on journal for each row execute function guard_period();
create function close_totals(d date) returns table(entries bigint,total numeric,watermark bigint) language sql stable as $$
 select count(*),coalesce(sum(amount),0),coalesce(max(id),0) from journal
 where at < ((d+1)::timestamp at time zone 'Asia/Kolkata')
$$;
create index journal_posted on journal(at);
create table commission_activity(
 seq bigserial primary key, agreement uuid not null references accounting_requests,
 invoice uuid not null references invoices, source text not null, sku text not null,
 eligible bigint not null check(eligible<>0), delta bigint not null, posted timestamptz not null default now(),
 unique(agreement,source,sku)
);
create index commission_by_invoice on commission_activity(invoice,sku);
create function commission_due(net numeric,bps int,fixed bigint,cap bigint) returns numeric language sql immutable as $$
 select least(cap,coalesce(fixed,round(net*bps/10000)))
$$;
create view accounting_register as
 select q.id,q.reference,q.maker,q.reason,q.ends::text ends,q.school,q.additional,q.starts::text starts,q.bps,
 c.original::text "journalId",j.loc,j.source,j.amount::float8 "originalPaise",c.replacement::float8 "replacementPaise",
 q.fixed::float8 "fixedPaise",q.cap::float8 "capPaise",q.excluded,q.entries::text entries,q.total::text "totalPaise",
 r.reviewer,r.reason decision,case when r.approved then 'APPROVED' when not r.approved then 'DECLINED' else 'PENDING' end state,
 case when r.approved is null then 1 else 2 end version,
 coalesce(x.net,0)::float8 "eligiblePaise",coalesce(x.due,0)::float8 "commissionPaise",
 coalesce(x.returns,0)::float8 "returnedPaise"
 from accounting_requests q left join accounting_reviews r on q.id=r.request_id
 left join expense_corrections c on c.request_id=q.id left join journal j on j.id=c.original
 left join lateral(select sum(eligible) net,sum(delta) due,-sum(eligible) filter(where eligible<0) returns
 from commission_activity where agreement=q.id) x on true;
do $$declare t text;begin foreach t in array array['expense_corrections','bank_claims','accounting_requests','accounting_reviews','commission_activity'] loop
 execute format('create trigger retain before update or delete on %I for each row execute function immutable_record()',t);end loop;end$$;

create or replace view bank_candidates as
 select b.id row_id,j.id journal_id from bank_rows b join bank_batches h on h.id=b.batch_id
 join bank_book j on j.reference=b.reference and j.amount=b.amount and j.direction=b.direction
 and j.reversal_of is not distinct from b.reversal_of
 where not exists(select from bank_claims where journal_id=j.id)
 and (b.reversal_of is null or exists(
 select from bank_rows orig join bank_batches ob on ob.id=orig.batch_id
 join bank_reviews v on v.row_id=orig.id and v.journal_id is not null
 where orig.reference=b.reversal_of and orig.direction='IN' and orig.rail=b.rail and ob.account=h.account
 and orig.booked<=b.booked and orig.amount=b.amount));
create or replace view bank_register as
 select b.id,h.reference batch,h.account,b.booked::text date,b.reference,b.rail,b.direction,b.amount::float8 "amountPaise",
 b.reversal_of "reversalOf",h.maker,r.reviewer,r.reason decision,r.journal_id::text "journalId",
 case when r.row_id is null then 1 else 2 end version,
 case when r.journal_id is not null or cardinality(r.members)>0 then 'MATCHED' when r.row_id is not null then 'DECLINED'
 when cardinality(opts.ids)=1 then 'SUGGESTED' when cardinality(opts.ids)>1 then 'AMBIGUOUS' else 'UNMATCHED' end state,
 opts.ids candidates,coalesce(r.members::text[],array[]::text[]) members from bank_rows b join bank_batches h on h.id=b.batch_id left join bank_reviews r on r.row_id=b.id
 cross join lateral(select array(select journal_id::text from bank_candidates where row_id=b.id and r.row_id is null order by journal_id) ids) opts;
create or replace view bank_open as select j.id::text "journalId",j.source,j.amount::float8 "amountPaise",j.direction,j.reference,j.booked date,j.reversal_of "reversalOf"
 from bank_book j where not exists(select from bank_claims where journal_id=j.id);
