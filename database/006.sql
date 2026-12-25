create table pos_pickups (
 invoice uuid primary key references invoices,
 proof_hash text not null unique,
 version int not null default 1 check(version>0),
 cost bigint not null check(cost>=0),
 created timestamptz not null default now()
);
create table pos_reservations (
 invoice uuid not null references pos_pickups,
 line_no int not null,
 loc text not null,
 sku text not null,
 units int not null check(units>0),
 primary key(invoice,line_no),
 foreign key(loc,sku) references stock
);
create table pos_issues (
 invoice uuid primary key references pos_pickups,
 issued_by text not null references users,
 device text not null,
 issued_at timestamptz not null default clock_timestamp(),
 proof_version int not null
);
create trigger retain_pos_issue before update or delete on pos_issues for each row execute function immutable_record();
create trigger retain_pos_reservation before update or delete on pos_reservations for each row execute function immutable_record();
create function guard_pickup_change() returns trigger language plpgsql as $$
begin
 if tg_op='DELETE' or exists(select from pos_issues where invoice=old.invoice)
 or (new.invoice,new.cost,new.created) is distinct from (old.invoice,old.cost,old.created)
 or new.version<>old.version+1 or new.proof_hash=old.proof_hash then
 raise exception 'Only pending pickup proof can be replaced';
 end if;
 return new;
end $$;
create trigger guard_pickup before update or delete on pos_pickups for each row execute function guard_pickup_change();
