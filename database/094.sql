-- Publish the order revision and site for financial holds and pickup changes.
create or replace function record_order_revision() returns trigger language plpgsql as $$
begin
 if new.op in ('holdGuestAccess','reviewGuestAccess') then
   select order_id::text into new.resource from guest_access_requests where id=new.resource::uuid;
 end if;
 if new.op in ('draft','estimate','submit','withdraw','claim','approve','revise','amend','reject','tender','cash','pack','proof','handover','timeout',
 'confirmGuestChange','guestDispute','resumeGuestOrder','guestRefund','decideGuestRefund','payGuestRefund','holdGuestAccess','reviewGuestAccess','recover') then
   select version,event into new.revision,new.loc from orders where id=new.resource::uuid;
 end if;
 return new;
end$$;

