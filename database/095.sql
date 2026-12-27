-- A pending attempt received while the hold was valid protects the reservation.
-- A post-expiry event cannot reacquire stock. Recheck independently before cash.
create function outstanding_payment(order_key uuid,received_before timestamptz default null)
returns boolean language sql stable as $$
 select exists(
 select from payment_evidence e where e.order_id=order_key and (received_before is null or e.received<=received_before)
 and not exists(
   select from payment_status s join payment_cases c using(payment_id,fingerprint)
   join payment_decisions d on d.case_id=c.id where s.payment_id=e.payment_id and d.approved and
    ((s.status='REVERSAL' and c.action='REVERSAL_VERIFIED') or
     (s.status='FAILED' and c.action='NO_DEBIT') or
     (s.status in ('WRONG_AMOUNT','MULTIPLE_PAYMENTS','LATE_OR_CLOSED') and c.action='EXTERNAL_RETURN'
      and exists(select from payment_return_checks r where r.case_id=c.id and r.amount=s.amount)))))
 or exists(select from payment_conflicts f where f.order_id=order_key and (received_before is null or f.received<=received_before))
$$;
