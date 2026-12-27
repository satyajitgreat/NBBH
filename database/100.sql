-- A refund code is distinct from the pickup proof and disbursement reference.
create table guest_refund_codes(
 id uuid primary key default gen_random_uuid(),
 case_id uuid not null references guest_decisions,
 owner text not null references users(uid),
 revision int not null,code_hash text not null,
 issued timestamptz not null default clock_timestamp(),
 expires timestamptz not null default clock_timestamp()+interval '5 minutes',
 unique(case_id,revision)
);
create trigger preserve_refund_code before update or delete on guest_refund_codes
 for each row execute function immutable_record();
alter table guest_refunds add column code_id uuid unique references guest_refund_codes;
-- Pre-upgrade disbursements have no code. All new payments require one.
create function enforce_refund_code() returns trigger language plpgsql as $$
begin
 if not exists(select from guest_refund_codes t join guest_cases c on c.id=t.case_id
 join orders o on o.id=c.order_id where t.id=new.code_id and t.case_id=new.case_id
 and t.owner=o.owner and t.revision=o.version and t.expires>clock_timestamp()
 and o.detail->'exception'->>'id'=c.id::text and o.detail->'exception'->>'state'='AUTHORIZED'
 and not (o.detail ? 'accessHold')) then
 raise exception 'Invalid refund verification';
 end if;
 return new;
end $$;
create trigger require_refund_code before insert on guest_refunds for each row execute function enforce_refund_code();
-- Publish the order revision and site for financial holds and pickup changes.
create or replace function record_order_revision() returns trigger language plpgsql as $$
begin
 if new.op in ('holdGuestAccess','reviewGuestAccess') then
   select order_id::text into new.resource from guest_access_requests where id=new.resource::uuid;
 end if;
 if new.op in ('draft','estimate','submit','withdraw','claim','approve','revise','amend','reject','tender','cash','pack','proof','handover','timeout',
 'confirmGuestChange','guestDispute','resumeGuestOrder','guestRefund','decideGuestRefund','refundProof','payGuestRefund','holdGuestAccess','reviewGuestAccess','recover') then
   select version,event into new.revision,new.loc from orders where id=new.resource::uuid;
 end if;
 return new;
end$$;

