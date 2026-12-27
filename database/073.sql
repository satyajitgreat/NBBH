-- A receipt may have several disbursements, each tied to its own reviewed case.
alter table guest_refunds drop constraint guest_refunds_receipt_key;
create index guest_receipt_disbursements on guest_refunds(receipt);
alter table guest_cases add column selection jsonb;
create function validate_guest_disbursement() returns trigger language plpgsql as $$
declare paid bigint;
begin
 select amount into paid from receipts where id=new.receipt for update;
 if not exists(select from guest_cases c join guest_decisions d on c.id=d.case_id where c.id=new.case_id
    and c.receipt=new.receipt and c.amount=new.amount and d.approved and d.reviewer<>new.cashier)
    or new.amount+(select coalesce(sum(amount),0) from guest_refunds where receipt=new.receipt)>paid
 then raise exception 'Guest refund outside approved receipt'; end if;
 return new;
end $$;
create trigger enforce_guest_disbursement before insert on guest_refunds for each row execute function validate_guest_disbursement();
