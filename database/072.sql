create table child_handovers(
 order_id uuid not null references orders, child_number int not null check(child_number between 1 and 5),
 invoice uuid not null references invoices, detail jsonb not null, seal text references bags,
 actor text not null references users(uid), source text not null, issued_at timestamptz not null default clock_timestamp(),
 primary key(order_id,child_number)
);
create trigger retain_child_handover before update or delete on child_handovers for each row execute function immutable_record();
create index child_invoice on child_handovers(invoice);
