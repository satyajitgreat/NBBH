-- All members change review version together when the callback set changes.
alter view payment_status rename to individual_payment_status;
create view payment_status as
with base as (select * from individual_payment_status),
groups as (select settlement, string_agg(fingerprint,'' order by payment_id) hashes
from base where batch_size>1 group by settlement)
select b.payment_id,b.order_id,b.amount,b.settlement,b.order_state,b.status,b.timeline,b.conflicts,b.hashes,b.batch_size,
case when g.hashes is null then b.fingerprint else encode(sha256(convert_to(b.fingerprint||g.hashes,'utf8')),'hex') end fingerprint
from base b left join groups g using(settlement);
create function lock_payment_settlement() returns trigger language plpgsql as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(new.settlement,87076));
 return new;
end $$;
create trigger settlement_lock before insert on payment_evidence for each row when (new.settlement is not null) execute function lock_payment_settlement();
create table payment_batch_members(
 case_id uuid references payment_cases, payment_id text not null, fingerprint text not null,
 amount bigint not null check(amount>0),primary key(case_id,payment_id)
);
create index payment_member_lookup on payment_batch_members(payment_id,fingerprint);
create trigger retain_payment_members before update or delete on payment_batch_members for each row execute function immutable_record();
create view payment_findings as
select c.*,c.payment_id member,c.fingerprint member_version from payment_cases c
union all
select c.*,m.payment_id,m.fingerprint from payment_cases c join payment_batch_members m on m.case_id=c.id;
