-- Allocate replay positions only after the originating transaction commits.
alter table outbox add column actor text, add column revision integer;
create function record_order_revision() returns trigger language plpgsql as $$
begin
 if new.op in ('draft','estimate','submit','withdraw','claim','approve','revise','amend','reject','tender','cash','pack','proof','handover','timeout') then
   select version,event into new.revision,new.loc from orders where id=new.resource::uuid;
 end if;
 return new;
end$$;
create trigger capture_order_revision before insert on outbox for each row execute function record_order_revision();
create table replay_events(
 position bigserial primary key, event_id uuid unique default gen_random_uuid(),
 loc text, actor text, kind text not null, order_id uuid, revision integer,
 published timestamptz not null default now()
);
create index replay_location on replay_events(loc,position);
create index replay_order on replay_events(order_id,position);
create index replay_retention on replay_events(published);
