-- Existing returns were always paid from the sale drawer. Keep the original records unchanged.
alter table refunds add column paying_shift uuid references shifts;
create index return_paying_shift on refunds(paying_shift);
create view return_drawers as
 select f.*,i.shift payment_shift,coalesce(f.paying_shift,i.shift) refund_shift
 from refunds f join invoices i on i.id=f.invoice;

-- Caller holds the paying shift row lock. Exclude only the request being posted.
create function refund_capacity(drawer uuid, pickup uuid, return_id uuid) returns bigint
language sql stable as $$
 select opening+coalesce((select sum(amount) from receipts where shift=s.id),0)
 -coalesce((select sum(amount) from pos_cancellations where shift=s.id),0)
 -coalesce((select sum(amount) from pending_pickup_refunds where paying_shift=s.id and invoice is distinct from pickup),0)
 -coalesce((select sum(amount) from return_drawers where refund_shift=s.id and id is distinct from return_id
    and (approved is not null or expires>now())),0)
 from shifts s where s.id=drawer and closed is null
$$;
