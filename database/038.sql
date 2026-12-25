alter table policy add column plan_version int not null default 1;
alter table policy add column minimum_order int not null default 0 check(minimum_order>=0);
alter table shortages add column plan_version int not null default 1;

create table plan_changes(
 draft bigint references shortages, version int, actor text not null references users,
 reason text not null, prior jsonb not null, settings jsonb not null,
 changed timestamptz not null default clock_timestamp(),primary key(draft,version)
);
create table shortage_history(
 draft bigint references shortages, revision int, snapshot jsonb not null,
 primary key(draft,revision)
);
insert into shortage_history select id,revision,to_jsonb(s) from shortages s;
create function save_shortage() returns trigger language plpgsql as $$
begin
 insert into shortage_history values(new.id,new.revision,to_jsonb(new));
 return new;
end $$;
create trigger log_shortage after insert or update on shortages for each row execute function save_shortage();
create trigger keep_shortage before update or delete on shortage_history for each row execute function immutable_record();
create trigger keep_policy before update or delete on plan_changes for each row execute function immutable_record();
create index pending_consignment on consignments(destination,sku) where received<quantity;
create index pending_procurement on procurement(destination,sku) where received<quantity and approver is not null;
create view incoming_lines as
 select 'TRANSFER' kind,reference,destination,sku,expected_at,quantity-received remaining
 from consignments where received<quantity
 union all
 select 'PURCHASE',coalesce(h.reference,p.reference),p.destination,p.sku,p.expected_at,p.quantity-p.received
 from procurement p left join procurement h on h.id=p.parent_id
 where p.received<p.quantity and p.approver is not null;
create or replace view scheduled_supply as
 select destination,sku,expected_at,remaining from incoming_lines;
