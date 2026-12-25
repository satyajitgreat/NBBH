-- Older invoices have only a batch cost. Keep them eligible for full issue.
alter table pos_reservations add column unit_cost bigint check(unit_cost>=0);
create table pos_releases(
 invoice uuid not null references pos_pickups,
 version integer not null check(version>0),
 proof_hash text not null unique,
 source text not null unique,
 issued_by text not null references users,
 device text not null,
 issued_at timestamptz not null default clock_timestamp(),
 items jsonb not null check(jsonb_array_length(items)>0),
 amount bigint not null check(amount>0),
 cost bigint not null check(cost>=0),
 remaining bigint not null check(remaining>=0),
 primary key(invoice,version)
);
create table pos_release_lines(
 invoice uuid not null,
 version integer not null,
 line_no integer not null,
 units integer not null check(units>0),
 primary key(invoice,version,line_no),
 foreign key(invoice,version) references pos_releases,
 foreign key(invoice,line_no) references pos_reservations
);
create trigger retain_release before update or delete on pos_releases for each row execute function immutable_record();
create trigger retain_release_lines before update or delete on pos_release_lines for each row execute function immutable_record();

create view pickup_balances as
select p.invoice,case when s.invoice is not null then 0 else i.total-coalesce(x.amount,0) end outstanding,
 s.invoice is not null complete, coalesce(x.amount,0)>0 and s.invoice is null partial
from pos_pickups p join invoices i on i.id=p.invoice left join pos_issues s using(invoice)
left join lateral (select sum(amount) amount from pos_releases where invoice=p.invoice) x on true;

create view pickup_lines as
select r.*,case when s.invoice is not null then r.units else coalesce(l.n,0) end issued
from pos_reservations r left join pos_issues s using(invoice)
left join (select invoice,line_no,sum(units)::int n from pos_release_lines group by invoice,line_no) l using(invoice,line_no);

create view pos_outstanding_lines as
select invoice,jsonb_agg(jsonb_build_object('skuId',sku,'units',units-issued,'location',loc) order by line_no) items
from pickup_lines where units>issued group by invoice;
