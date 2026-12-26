create table route_terms(
 id uuid primary key,reference text unique not null,debtor text not null references debtors,authority text not null,
 representative text not null,methods text[] not null,publishers text[] not null,expires date not null,
 revision int not null,maker text not null references users,proof text not null,reason text not null,
 created timestamptz not null default clock_timestamp());
create table route_decisions(
 proposal uuid primary key references route_terms,reviewer text not null references users,approved boolean not null,
 decision text not null,reviewed timestamptz not null default clock_timestamp());
create view current_route_terms as select distinct on(debtor,authority) a.*,
 expires>=(now() at time zone 'Asia/Kolkata')::date valid
 from route_terms a join route_decisions d on d.proposal=a.id and d.approved
 order by debtor,authority,revision desc;
create trigger keep_route_terms before update or delete on route_terms for each row execute function immutable_record();
create trigger keep_route_decision before update or delete on route_decisions for each row execute function immutable_record();

alter table collections add column terms_id uuid references route_terms;
alter table collections drop constraint settlement_method;
alter table collections add constraint settlement_method check(
 (kind='SETOFF' and (publisher is not null or terms_id is not null) and agreement is not null and length(trim(agreement))>0)
 or (kind in ('BANK','REMIT','COLLECT') and publisher is null and agreement is null));
create table publisher_offsets(
 collection uuid references collections,publisher text references publishers,amount bigint not null check(amount>0),
 primary key(collection,publisher));
create table publisher_undos(
 request uuid references collection_reversals,publisher text references publishers,amount bigint not null check(amount>0),
 primary key(request,publisher));
insert into publisher_offsets select id,publisher,amount from collections where kind='SETOFF';
insert into publisher_undos select r.id,c.publisher,r.amount from collection_reversals r join collections c on c.id=r.collection where c.kind='SETOFF';
create trigger keep_publisher_offsets before update or delete on publisher_offsets for each row execute function immutable_record();
create trigger keep_publisher_undos before update or delete on publisher_undos for each row execute function immutable_record();

-- Freeze the catalogue publisher at order creation, including the best available mapping on upgrade.
alter table trade_lines add column supplier_code text references publishers;
alter table trade_lines disable trigger keep_trade_lines;
update trade_lines l set supplier_code=p.publisher from products p where p.sku=l.sku;
alter table trade_lines enable trigger keep_trade_lines;
create function snapshot_route_supplier() returns trigger language plpgsql as $$
begin
 select publisher into new.supplier_code from products where sku=new.sku;
 return new;
end$$;
create trigger freeze_route_supplier before insert on trade_lines for each row execute function snapshot_route_supplier();
create view route_offsets as
 select p.collection,p.publisher,c.trade_id,p.amount,
 coalesce(sum(u.amount) filter(where v.approved),0) reversed,
 p.amount-coalesce(sum(u.amount) filter(where v.approved is not false),0) available
 from publisher_offsets p join collections c on c.id=p.collection
 left join collection_reversals r on r.collection=c.id
 left join publisher_undos u on u.request=r.id and u.publisher=p.publisher
 left join collection_reviews v on v.request=r.id group by p.collection,p.publisher,c.trade_id;
create view route_payables as
 select s.trade_id,s.publisher,s.cost,coalesce(x.used,0) applied,s.cost-coalesce(x.used,0) remaining
 from (select l.trade_id,l.supplier_code publisher,sum(l.quantity::bigint*l.cost_paise) cost from trade_lines l join trade t on t.id=l.trade_id
 where t.channel='ROUTED' and t.stock_from is null and t.confirmed_by is not null group by l.trade_id,l.supplier_code)s
 left join lateral(select sum(o.amount-o.reversed) used from route_offsets o join collections c on c.id=o.collection
 where o.trade_id=s.trade_id and o.publisher=s.publisher and c.verifier is not null)x on true;
