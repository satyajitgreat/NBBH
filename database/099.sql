-- A failed-only attempt needs no-debit review even if the amount differs.
-- Conflicting settlement or capture evidence must not qualify.
create or replace view payment_review as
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
 when orders_seen<>1 or amounts<>1 or captures>1 or settlements>1 or (failed and (captures>0 or settlements>0)) then 'CONFLICT'
 when reversed then 'REVERSAL'
 when failed then 'FAILED'
 when o.id is null then 'UNKNOWN_ORDER'
 when o.detail->>'totalPaise' is distinct from s.amount::text then 'WRONG_AMOUNT'
 when n>1 then 'MULTIPLE_PAYMENTS'
 when captures=0 and settlements>0 then 'MISSING_CAPTURE'
 when captures=0 then 'PENDING'
 when o.state is distinct from 'APPROVED' or o.deadline is null or o.deadline<=captured_at then 'LATE_OR_CLOSED'
 when settlements=0 then 'AWAITING_SETTLEMENT'
 else 'BANK_REVIEW' end status
from summary s left join orders o on o.id=s.order_id left join attempts a on a.order_id=s.order_id;
