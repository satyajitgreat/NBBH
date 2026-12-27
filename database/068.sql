create table control_batches(
 id uuid primary key, reference text unique not null, maker text not null references users(uid),
 reason text not null, payload jsonb not null, fingerprint text not null, created timestamptz not null default clock_timestamp()
);
create table control_reviews(
 batch uuid primary key references control_batches, reviewer text not null references users(uid),
 approved boolean not null, decision text not null, reviewed timestamptz not null default clock_timestamp()
);
create table party_history(
 kind text not null check(kind in ('CUSTOMER','SUPPLIER')), code text not null, revision integer not null,
 batch uuid not null references control_reviews, label text not null, contact text not null, primary key(kind,code,revision)
);
create view party_directory as
 with master as (select 'CUSTOMER' kind,id code,kind segment,credit_limit from debtors
 union all select 'SUPPLIER',id,null,null from publishers)
 select m.kind,m.code,m.segment,m.credit_limit,coalesce(h.revision,0) revision,
 coalesce(h.label,m.code) label,coalesce(h.contact,'') contact
 from master m left join lateral(select * from party_history h where h.kind=m.kind and h.code=m.code order by revision desc limit 1) h on true;
create table opening_items(
 reference text primary key,batch uuid not null references control_reviews, kind text not null check(kind in ('AR','AP','STOCK')),
 code text not null,loc text not null,quantity int,amount bigint not null check(amount>0)
);
create unique index one_opening_per_stock on opening_items(loc,code) where kind='STOCK';
create table opening_payments(reference text primary key,batch uuid not null references control_reviews,
 item text not null references opening_items,amount bigint not null check(amount>0));
create view opening_due as select i.*,i.amount-coalesce((select sum(p.amount) from opening_payments p where p.item=i.reference),0) balance
 from opening_items i where i.kind in ('AR','AP');
create table security_reviews(
 event_id bigint primary key references audit,reviewer text not null references users(uid),
 finding text not null, reviewed timestamptz not null default clock_timestamp()
);
create index audit_denied_time on audit(at desc) where outcome='DENIED';
do $$ declare t text; begin
 foreach t in array array['control_batches','control_reviews','party_history','opening_items','opening_payments','security_reviews'] loop
 execute format('create trigger retain_control before update or delete on %I for each row execute function immutable_record()',t);
 end loop;
end $$;
