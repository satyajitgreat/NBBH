-- Preserve every old claim. A new claim may use only the remaining paise.
alter table bank_reviews drop constraint bank_reviews_journal_id_key;
alter table bank_reviews add column portions jsonb;
alter table bank_claims drop constraint bank_claims_pkey;
alter table bank_claims add primary key(journal_id,row_id);
alter table bank_claims add column portion bigint check(portion>0);
create index bank_claim_row on bank_claims(row_id);
create table bank_changes(
 id uuid primary key,seq bigserial unique,reference text unique not null,
 maker text not null references users,reason text not null,created timestamptz not null default now(),
 row_id uuid references bank_reviews,journal_id bigint references bank_routes,
 old_account text not null,old_rail text not null,revision int not null,
 account text,rail text check(rail in ('BANK','UPI')),
 check(num_nonnulls(row_id,journal_id)=1 and (journal_id is null)=(account is null) and (account is null)=(rail is null))
);
create table bank_change_reviews(
 request uuid primary key references bank_changes,reviewer text not null references users,
 approved boolean not null,reason text not null,reviewed timestamptz not null default now(),
 adjustment bigint unique references journal
);
create unique index bank_revision on bank_changes(journal_id,seq);
create table bank_reversals(
 row_id uuid primary key references bank_reviews,original uuid not null references bank_reviews,prior_journal bigint not null references journal,
 refund bigint not null check(refund>=0),adjustment bigint unique references journal,
 check((refund>0)=(adjustment is not null))
);
-- Link pre-upgrade, fee-free reversals to their matched statement.
insert into bank_reversals(row_id,original,prior_journal,refund)
select b.id,o.id,ov.journal_id,0 from bank_rows b join bank_batches h on h.id=b.batch_id
join bank_reviews v on v.row_id=b.id and v.journal_id is not null
join bank_rows o on o.reference=b.reversal_of and o.rail=b.rail and o.direction='IN'
join bank_batches oh on oh.id=o.batch_id and oh.account=h.account
join bank_reviews ov on ov.row_id=o.id and ov.journal_id is not null;
create index reversal_payment on bank_reversals(prior_journal);
create index reversed_statement on bank_changes(row_id);
create view approved_bank_changes as select c.*,r.adjustment from bank_changes c join bank_change_reviews r on r.request=c.id where r.approved;
create view current_routes as
 select m.journal_id,coalesce(x.account,m.account) account,coalesce(x.rail,m.rail) rail,m.mapping,m.legacy_row,
 coalesce(x.revision+1,1) revision from bank_routes m
 left join lateral(select * from approved_bank_changes c where c.journal_id=m.journal_id order by revision desc limit 1)x on true;
create view live_bank_claims as select c.row_id,c.journal_id,coalesce(c.portion,j.amount) amount
 from bank_claims c join journal j on j.id=c.journal_id
 where not exists(select from approved_bank_changes x where x.row_id=c.row_id);
create view bank_change_register as
 select c.id,c.reference,c.maker,c.reason,c.row_id "rowId",c.journal_id::text "journalId",
 c.old_account "oldAccount",c.old_rail "oldRail",c.account,c.rail,r.reviewer,r.reason decision,
 r.adjustment::text adjustment,case when r.approved then 'APPROVED' when not r.approved then 'DECLINED' else 'PENDING' end state,
 case when r.request is null then 1 else 2 end version
 from bank_changes c left join bank_change_reviews r on r.request=c.id;
create or replace view mapped_book as select j.*,r.account,r.rail from bank_book j left join current_routes r on r.journal_id=j.id
 where not exists(select from bank_fees f where f.journal_id=j.id)
 and not exists(select from bank_reversals f where f.adjustment=j.id)
 and not exists(select from bank_change_reviews f where f.adjustment=j.id);
create view bank_remaining as
 select j.*,j.amount-coalesce(x.used,0)::bigint available from mapped_book j
 left join lateral(select sum(amount) used from live_bank_claims where journal_id=j.id)x on true;
create or replace function claim_bank() returns trigger language plpgsql as $$
declare k bigint; n bigint; available_amount bigint; total numeric:=0; expected numeric;
begin
 select amount::numeric+case when direction='IN' then new.fee else -new.fee end into expected from bank_rows where id=new.row_id;
 for k in select id from unnest(array_append(new.members,new.journal_id)) id where id is not null order by id loop
  perform 1 from bank_routes where journal_id=k for update;
  select available into available_amount from bank_remaining where id=k;
  select coalesce((new.portions->>k::text)::bigint,amount) into n from journal where id=k;
  if available_amount is null or n<=0 or n>available_amount then raise exception 'Claim exceeds remaining amount' using errcode='23505'; end if;
  insert into bank_claims(journal_id,row_id,portion) values(k,new.row_id,n);
  total:=total+n;
 end loop;
 if new.portions is not null and total<>expected then raise exception 'Invalid allocation total' using errcode='23505'; end if;
 return new;
end $$;
create view reversal_options as
 select b.id row_id,j.id journal_id,o.id original,j.amount-b.amount refund,c.journal_id prior_journal
 from bank_rows b join bank_batches h on h.id=b.batch_id
 join bank_remaining j on j.account=h.account and j.rail=b.rail and j.direction='OUT' and j.reference=b.reference
 and j.available=j.amount and j.reversal_of is not null
 join bank_rows o on o.reference=b.reversal_of and o.direction='IN' and o.rail=b.rail and o.booked<=b.booked
 join bank_batches oh on oh.id=o.batch_id and oh.account=h.account
 join bank_reviews v on v.row_id=o.id
 join live_bank_claims c on c.row_id=o.id
 join customer_reversals reversal on reversal.id::text=j.source
 join bank_book prior on prior.id=c.journal_id and prior.reference=j.reversal_of and prior.amount=j.amount and prior.source=reversal.document_id::text
 where (select sum(amount) from live_bank_claims where journal_id=c.journal_id)=j.amount
 and j.amount-b.amount between 0 and v.fee-coalesce((select sum(r.refund) from bank_reversals r
 join live_bank_claims l on l.row_id=r.row_id where r.original=o.id),0)
 and not exists(select from bank_reversals r join live_bank_claims l on l.row_id=r.row_id where r.prior_journal=c.journal_id);
create or replace view bank_candidates as
 select b.id row_id,j.id journal_id from bank_rows b join bank_batches h on h.id=b.batch_id
 join bank_remaining j on j.account=h.account and j.rail=b.rail and j.direction=b.direction and j.reference=b.reference
 and j.amount=b.amount and j.available=j.amount where b.reversal_of is null and j.reversal_of is null
 union all select row_id,journal_id from reversal_options;
create or replace view bank_open as
 select j.id::text "journalId",j.source,j.available::float8 "amountPaise",j.direction,j.reference,j.booked date,j.reversal_of "reversalOf",
 j.account,j.rail,j.amount::float8 "grossPaise",r.revision
 from bank_remaining j left join current_routes r on r.journal_id=j.id where j.available>0;
do $$declare t text;begin foreach t in array array['bank_changes','bank_change_reviews','bank_reversals'] loop
 execute format('create trigger retain before update or delete on %I for each row execute function immutable_record()',t);end loop;end$$;

create or replace view bank_register as
 select b.id,h.reference batch,h.account,b.booked::text date,b.reference,b.rail,b.direction,b.amount::float8 "amountPaise",
 b.reversal_of "reversalOf",h.maker,r.reviewer,r.reason decision,r.journal_id::text "journalId",
 case when void.id is not null then 3 when r.row_id is null then 1 else 2 end version,
 case when void.id is not null then 'REVERSED' when r.journal_id is not null or cardinality(r.members)>0 then 'MATCHED' when r.row_id is not null then 'DECLINED'
 when cardinality(opts.ids)=1 then 'SUGGESTED' when cardinality(opts.ids)>1 then 'AMBIGUOUS' else 'UNMATCHED' end state,
 opts.ids candidates,coalesce(r.members::text[],array[]::text[]) members,coalesce(r.fee,0)::float8 "feePaise",coalesce(rv.refund,offer.refund,0)::float8 "feeRefundPaise",array(select jsonb_build_object('journalId',c.journal_id::text,'amountPaise',coalesce(c.portion,j.amount)) from bank_claims c join journal j on j.id=c.journal_id where c.row_id=b.id order by c.journal_id) allocations from bank_rows b join bank_batches h on h.id=b.batch_id left join bank_reviews r on r.row_id=b.id
 left join approved_bank_changes void on void.row_id=b.id left join bank_reversals rv on rv.row_id=b.id left join lateral(select refund from reversal_options where row_id=b.id limit 1) offer on r.row_id is null cross join lateral(select array(select journal_id::text from bank_candidates where row_id=b.id and r.row_id is null order by journal_id) ids) opts;
