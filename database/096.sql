-- Pending swaps reserve only change due. A completed swap already has its
-- replacement receipt, so the original return is counted at full value.
create or replace function refund_capacity(drawer uuid, pickup uuid, return_id uuid) returns bigint
language sql stable as $$
 select opening+cash_net(drawer,true)-payout_total(drawer,true)+coalesce((select sum(amount-card) from receipts where shift=s.id),0)
 -coalesce((select sum(amount) from pos_cancellations where shift=s.id),0)
 -coalesce((select sum(amount) from pending_pickup_refunds where paying_shift=s.id and invoice is distinct from pickup),0)
 -coalesce((select sum(case when r.approved is null and x.request is not null then greatest(0,r.amount-x.total) else r.amount end)
    from return_drawers r left join counter_exchanges x on x.request=r.id
    where r.refund_shift=s.id and r.id is distinct from return_id and (r.approved is not null or r.expires>now())),0)
 from shifts s where s.id=drawer and closed is null
$$;
