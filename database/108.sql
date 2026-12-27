-- A draft is never an incoming shipment. Keep how it originated and the
-- final reason for closing it even when a later request replaces it.
alter table procurement add column school_draft boolean not null default false;
create table purchase_draft_closures(
 purchase_id uuid primary key references procurement,
 actor text not null references users,
 reason text not null check(length(trim(reason)) between 3 and 300),
 closed_at timestamptz not null default clock_timestamp()
);
create trigger protect_draft_closure before update or delete on purchase_draft_closures
 for each row execute function immutable_record();

create function guard_closed_draft() returns trigger language plpgsql as $$
begin
 if tg_table_name='purchase_draft_closures' then
   perform 1 from procurement where id=new.purchase_id and parent_id is null and approver is null for update;
   if not found then raise exception 'Only unapproved purchase drafts may be closed'; end if;
 elsif new.approver is not null and exists (
   select 1 from purchase_draft_closures where purchase_id=coalesce(new.parent_id,new.id)
 ) then raise exception 'Draft already closed';
 end if;
 return new;
end $$;
create trigger verify_draft_closure before insert on purchase_draft_closures
 for each row execute function guard_closed_draft();
create trigger verify_draft_approval before update of approver on procurement
 for each row execute function guard_closed_draft();
