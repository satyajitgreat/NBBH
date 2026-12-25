-- Keep past transfers identifiable without manufacturing historical scans.
alter table sealed_transfers add column seal_required boolean not null default false;
alter table sealed_transfers alter column seal_required set default true;
create table transfer_seal_checks(
 shipment uuid references sealed_transfers,stage text check(stage in ('SEND','RECEIVE')),
 actor text not null references users,seal text not null,matched boolean not null,
 checked timestamptz not null default clock_timestamp(),primary key(shipment,stage)
);
create trigger keep_transfer_check before update or delete on transfer_seal_checks for each row execute function immutable_record();
