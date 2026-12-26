-- Retain the original publisher even when a later review changes the payable.
create table route_checks(
 id uuid primary key,kind text not null check(kind in ('IDENTITY','MAPPING')),
 reference text unique not null,maker text not null references users,reason text not null,
 proof text not null,issuer text not null,issued date not null,fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 debtor text not null references debtors,authority text,representative text,display_name text,expires date,disabled boolean,
 invoice uuid,sku text,prior text references publishers,publisher text references publishers,
 revision int not null check(revision>0),created timestamptz not null default clock_timestamp(),
 foreign key(invoice,sku) references trade_lines,
 check(case when kind='MAPPING' then invoice is not null and sku is not null and publisher is not null
 else authority is not null and representative is not null and display_name is not null and disabled is not null and expires is not null end)
);
create table route_findings(
 proposal uuid primary key references route_checks,reviewer text not null references users,approved boolean not null,
 decision text not null,reviewed timestamptz not null default clock_timestamp());
create trigger keep_route_checks before update or delete on route_checks for each row execute function immutable_record();
create trigger keep_route_findings before update or delete on route_findings for each row execute function immutable_record();
create index route_identity_versions on route_checks(debtor,authority,revision desc);
create index route_mapping_versions on route_checks(invoice,sku,revision desc);
create view route_identities as
 select distinct on(debtor,authority) c.*,not disabled and expires>=(now() at time zone 'Asia/Kolkata')::date valid
 from route_checks c join route_findings f on f.proposal=c.id and f.approved where kind='IDENTITY'
 order by debtor,authority,revision desc;
alter table route_terms add column identity_id uuid references route_checks,
 add column issuer text,add column issued date,add column fingerprint text check(fingerprint ~ '^[a-f0-9]{64}$');
create or replace view current_route_terms as
 select distinct on(a.debtor,a.authority) a.id,a.reference,a.debtor,a.authority,a.representative,a.methods,a.publishers,a.expires,a.revision,a.maker,a.proof,a.reason,a.created,
 coalesce(a.expires>=(now() at time zone 'Asia/Kolkata')::date and i.valid and a.fingerprint is not null,false) valid,
 a.identity_id,a.issuer,a.issued,a.fingerprint
 from route_terms a join route_decisions d on d.proposal=a.id and d.approved
 left join route_identities i on i.id=a.identity_id and i.representative=a.representative and i.debtor=a.debtor and i.authority=a.authority
 order by a.debtor,a.authority,a.revision desc;
alter table trade_lines add column pre_review boolean not null default true;
alter table trade_lines alter column pre_review set default false;
create view mapped_route_lines as
 select l.trade_id,l.sku,l.quantity,l.cost_paise,l.supplier_code original,coalesce(m.publisher,l.supplier_code) publisher,
 coalesce(m.revision,0) revision,m.reference,l.pre_review and m.id is null needs_review
 from trade_lines l join trade t on t.id=l.trade_id
 left join lateral(select c.* from route_checks c join route_findings f on f.proposal=c.id and f.approved
 where c.invoice=l.trade_id and c.sku=l.sku order by c.revision desc limit 1)m on true
 where t.channel='ROUTED' and t.stock_from is null and t.confirmed_by is not null;
create or replace view route_payables as
 select s.trade_id,s.publisher,s.cost,coalesce(x.used,0) applied,s.cost-coalesce(x.used,0) remaining,
 s.needs_review
 from (select trade_id,publisher,sum(quantity::bigint*cost_paise) cost,bool_or(needs_review) needs_review
 from mapped_route_lines group by trade_id,publisher)s
 left join lateral(select sum(o.amount-o.reversed) used from route_offsets o join collections c on c.id=o.collection
 where o.trade_id=s.trade_id and o.publisher=s.publisher and c.verifier is not null)x on true;
