-- Prevent concurrent invitations for the same address, including case variants.
create unique index one_staff_mailbox on staff_invites(lower(email))
 where status in ('QUEUED','SENDING','SENT','USED');
create trigger retain_offline_receipt before update or delete on offline_sales
 for each row execute function immutable_record();
create index open_grant_shift on offline_grants(shift) where state<>'CLOSED';
create index pickup_refund_shift on pos_cancellations(shift);
