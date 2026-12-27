-- Evidence only. No tender, invoice or order mutation by ingress.
create table payment_evidence(
 event_id text primary key, payment_id text not null, order_id uuid not null,
 kind text not null check(kind in ('PENDING','CAPTURED','FAILED','SETTLED','REVERSED')),
 amount bigint not null check(amount>0), settlement text, occurred timestamptz not null,
 received timestamptz not null default clock_timestamp(), raw_body text not null,
 signed_at bigint not null, signature text not null
);
create index payment_history on payment_evidence(payment_id);
create index payment_order on payment_evidence(order_id);
create table audit_dispatch(
 event_id bigint references audit(id), channel text check(channel in ('archive','alert')),
 payload text not null, primary key(event_id,channel)
);
create trigger retain_dispatch before update or delete on audit_dispatch for each row execute function immutable_record();
create table audit_receipts(
 event_id bigint references audit(id), channel text check(channel in ('archive','alert')),
 digest text not null, delivered timestamptz not null default clock_timestamp(),
 primary key(event_id,channel), foreign key(event_id,channel) references audit_dispatch(event_id,channel)
);
create trigger retain_callbacks before update or delete on payment_evidence for each row execute function immutable_record();
create trigger retain_receipts before update or delete on audit_receipts for each row execute function immutable_record();

create view payment_review as
with summary as (
 select payment_id,min(order_id::text)::uuid order_id,min(amount) amount,
 count(distinct order_id) orders_seen,count(distinct amount) amounts,
 count(*) filter(where kind='CAPTURED') captures,count(*) filter(where kind='SETTLED') settlements,
 bool_or(kind='FAILED') failed,bool_or(kind='REVERSED') reversed,
 max(received) filter(where kind='CAPTURED') captured_at,
 max(settlement) settlement from payment_evidence group by payment_id
), attempts as (
 select order_id,count(distinct payment_id) n from payment_evidence
 where kind in ('CAPTURED','SETTLED') group by order_id
)
select s.*,o.state order_state,case
 when orders_seen<>1 or amounts<>1 or captures>1 or settlements>1 or (failed and captures>0) then 'CONFLICT'
 when reversed then 'REVERSAL'
 when o.id is null then 'UNKNOWN_ORDER'
 when o.detail->>'totalPaise' is distinct from s.amount::text then 'WRONG_AMOUNT'
 when n>1 then 'MULTIPLE_PAYMENTS'
 when captures=0 and settlements>0 then 'MISSING_CAPTURE'
 when captures=0 then case when failed then 'FAILED' else 'PENDING' end
 when o.state is distinct from 'APPROVED' or o.deadline is null or o.deadline<=captured_at then 'LATE_OR_CLOSED'
 when settlements=0 then 'AWAITING_SETTLEMENT'
 else 'BANK_REVIEW' end status
from summary s left join orders o on o.id=s.order_id left join attempts a on a.order_id=s.order_id;
