-- One case per physical transfer, never per reusable bag or editable reference.
create table delivery_rejections(
 transfer_id uuid primary key references sealed_transfers,
 kind text not null check(kind in ('DAMAGED_SEAL','MISSING_BOOKS','WRONG_CLASS')),
 expected_recipe text not null references recipes,
 observed jsonb not null check(jsonb_typeof(observed)='array'),
 reason text not null, actor text not null references users,
 created timestamptz not null default clock_timestamp()
);
create table delivery_returns(
 transfer_id uuid primary key references delivery_rejections,
 reference text unique not null, counted jsonb not null check(jsonb_typeof(counted)='array'),
 actor text not null references users, created timestamptz not null default clock_timestamp()
);
create table delivery_replacements(
 transfer_id uuid primary key references delivery_returns,
 bag text unique not null references bags, actor text not null references users,
 created timestamptz not null default clock_timestamp()
);
create table replacement_dispatches(
 transfer_id uuid primary key references delivery_replacements,
 shipment uuid unique not null references sealed_transfers, check(shipment<>transfer_id)
);
-- The result and actor are taken from the normal, seal-checked receipt.
create table replacement_counts(
 shipment uuid primary key references replacement_dispatches(shipment),
 foreign key(shipment) references sealed_receipts(transfer_id)
);
do $$ declare t text; begin
 foreach t in array array['delivery_rejections','delivery_returns','delivery_replacements','replacement_dispatches','replacement_counts'] loop
  execute format('create trigger immutable before update or delete on %I for each row execute function immutable_record()',t);
 end loop;
end $$;

create view pending_replacements as
 select p.bag,t.id,t.reference,t.origin,t.destination,d.expected_recipe
 from delivery_replacements p join sealed_transfers t on t.id=p.transfer_id
 join delivery_rejections d on d.transfer_id=p.transfer_id
 where not exists(select from replacement_dispatches x where x.transfer_id=t.id);

-- Receipt and rejection serialize on the same transfer, including alternate writers.
create function delivery_decision_guard() returns trigger language plpgsql as $$
begin
 perform 1 from sealed_transfers where id=new.transfer_id for update;
 if (tg_table_name='sealed_receipts' and exists(select from delivery_rejections where transfer_id=new.transfer_id))
 or (tg_table_name='delivery_rejections' and exists(select from sealed_receipts where transfer_id=new.transfer_id)) then
   raise exception 'Delivery already decided' using errcode='23505';
 end if;
 return new;
end $$;
create trigger delivery_decision before insert on sealed_receipts for each row execute function delivery_decision_guard();
create trigger delivery_decision before insert on delivery_rejections for each row execute function delivery_decision_guard();
