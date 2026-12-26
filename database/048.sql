-- Mappings are separate from the ledger so old and new bank entries remain immutable.
create table bank_maps(
 id uuid primary key, account text not null, rail text not null check(rail in ('BANK','UPI')),
 maker text not null references users,reason text not null,created timestamptz not null default now()
);
create table bank_map_lines(
 mapping uuid references bank_maps, journal_id bigint references journal, primary key(mapping,journal_id)
);
create table bank_map_reviews(
 mapping uuid primary key references bank_maps,reviewer text not null references users,
 approved boolean not null,reason text not null,reviewed timestamptz not null default now()
);
create table bank_routes(
 journal_id bigint primary key references journal,account text not null,rail text not null,
 mapping uuid references bank_maps,legacy_row uuid references bank_reviews,
 check(num_nonnulls(mapping,legacy_row)=1)
);
insert into bank_routes select c.journal_id,h.account,b.rail,null,c.row_id
 from bank_claims c join bank_rows b on b.id=c.row_id join bank_batches h on h.id=b.batch_id;
create view mapping_register as
 select m.id,m.account,m.rail,m.maker,m.reason,r.reviewer,r.reason decision,
 case when r.approved then 'APPROVED' when not r.approved then 'DECLINED' else 'PENDING' end state,
 case when r.mapping is null then 1 else 2 end version,
 array(select journal_id::text from bank_map_lines where mapping=m.id order by journal_id) "journalIds"
 from bank_maps m left join bank_map_reviews r on m.id=r.mapping;
alter table bank_reviews add column fee bigint not null default 0 check(fee>=0);
create table bank_fees(row_id uuid primary key references bank_reviews,journal_id bigint not null unique references journal);
create view mapped_book as select j.*,r.account,r.rail from bank_book j left join bank_routes r on r.journal_id=j.id
 where not exists(select from bank_fees f where f.journal_id=j.id);
create table publisher_terms(
 id uuid primary key,reference text unique not null,publisher text not null references publishers,sku text references products,
 edition text,starts date not null,ends date not null,minimum int not null,maximum int not null,
 fixed bigint check(fixed>0),discount int check(discount between 0 and 9999),
 maker text not null references users,reason text not null,created timestamptz not null default now(),
 check(starts<=ends and minimum>0 and maximum>=minimum and num_nonnulls(fixed,discount)=1 and (sku is not null or edition is null))
);
create table publisher_term_reviews(
 term uuid primary key references publisher_terms,reviewer text not null references users,
 approved boolean not null,reason text not null,reviewed timestamptz not null default now()
);
create view publisher_term_register as select t.id,t.reference,t.publisher,t.sku,t.edition,t.starts::text starts,t.ends::text ends,
 t.minimum,t.maximum,t.fixed::float8 "fixedPaise",t.discount "discountBps",t.maker,t.reason,r.reviewer,r.reason decision,
 case when r.approved then 'APPROVED' when not r.approved then 'DECLINED' else 'PENDING' end state,
 case when r.term is null then 1 else 2 end version from publisher_terms t left join publisher_term_reviews r on r.term=t.id;
create table purchase_costs(purchase uuid primary key references procurement,term uuid references publisher_terms,
 edition text,list_price bigint not null,quoted bigint not null,standard bigint not null,quantity int not null,created timestamptz not null default now());
create table offline_costs(grant_id uuid references offline_grants,sku text references products,unit_cost bigint not null,primary key(grant_id,sku));
create table cost_history(
 id bigserial primary key,invoice uuid not null references invoices,source text not null,sku text not null references products,
 units int not null check(units<>0),unit_cost bigint not null check(unit_cost>=0),basis text not null,
 edition text,original bigint references cost_history,at timestamptz not null default now(),check((units<0)=(original is not null))
);
create index cost_invoice on cost_history(invoice,sku,id);
create index cost_source on cost_history(source);
-- Preserve only historical costs that can be proven from an immutable source.
insert into cost_history(invoice,source,sku,units,unit_cost,basis)
select r.invoice,x.source,r.sku,l.units,r.unit_cost,'RESERVATION'
 from pos_release_lines l join pos_releases x using(invoice,version) join pos_reservations r using(invoice,line_no)
 where r.unit_cost is not null;
with sold as (
 select i.id,line->>'skuId' sku,sum((line->>'quantity')::int)::int units
 from invoices i cross join lateral jsonb_array_elements(i.items) g
 cross join lateral jsonb_array_elements(g->'items') line
 where not exists(select from pos_pickups where invoice=i.id) and line->>'disposition'<>'EXCLUDE'
 group by 1,2)
insert into cost_history(invoice,source,sku,units,unit_cost,basis)
 select s.id,j.source,s.sku,s.units,j.amount/s.units,'LEGACY_SINGLE_SKU' from sold s join journal j on j.source=s.id::text
 where j.debit='COGS' and j.credit='Inventory' and s.units>0 and j.amount%s.units=0
 and not exists(select from sold other where other.id=s.id and other.sku<>s.sku);
do $$declare t text;begin foreach t in array array['bank_maps','bank_map_lines','bank_map_reviews','bank_routes','bank_fees',
 'publisher_terms','publisher_term_reviews','purchase_costs','offline_costs','cost_history'] loop
 execute format('create trigger retain before update or delete on %I for each row execute function immutable_record()',t);end loop;end$$;

create or replace view bank_candidates as
 select b.id row_id,j.id journal_id from bank_rows b join bank_batches h on h.id=b.batch_id
 join mapped_book j on j.account=h.account and j.rail=b.rail and j.reference=b.reference and j.amount=b.amount and j.direction=b.direction
 and j.reversal_of is not distinct from b.reversal_of
 where not exists(select from bank_claims where journal_id=j.id)
 and (b.reversal_of is null or exists(
 select from bank_rows orig join bank_batches ob on ob.id=orig.batch_id
 join bank_reviews v on v.row_id=orig.id and v.journal_id is not null and v.fee=0
 where orig.reference=b.reversal_of and orig.direction='IN' and orig.rail=b.rail and ob.account=h.account
 and orig.booked<=b.booked and orig.amount=b.amount));
create or replace view bank_register as
 select b.id,h.reference batch,h.account,b.booked::text date,b.reference,b.rail,b.direction,b.amount::float8 "amountPaise",
 b.reversal_of "reversalOf",h.maker,r.reviewer,r.reason decision,r.journal_id::text "journalId",
 case when r.row_id is null then 1 else 2 end version,
 case when r.journal_id is not null or cardinality(r.members)>0 then 'MATCHED' when r.row_id is not null then 'DECLINED'
 when cardinality(opts.ids)=1 then 'SUGGESTED' when cardinality(opts.ids)>1 then 'AMBIGUOUS' else 'UNMATCHED' end state,
 opts.ids candidates,coalesce(r.members::text[],array[]::text[]) members,coalesce(r.fee,0)::float8 "feePaise" from bank_rows b join bank_batches h on h.id=b.batch_id left join bank_reviews r on r.row_id=b.id
 cross join lateral(select array(select journal_id::text from bank_candidates where row_id=b.id and r.row_id is null order by journal_id) ids) opts;
create or replace view bank_open as select j.id::text "journalId",j.source,j.amount::float8 "amountPaise",j.direction,j.reference,j.booked date,j.reversal_of "reversalOf",j.account,j.rail
 from mapped_book j where not exists(select from bank_claims where journal_id=j.id);
