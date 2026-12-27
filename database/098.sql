-- A cashier can withdraw an unposted request. Preserve any independent approval.
create table counter_withdrawals(
 request uuid primary key references refunds,
 cashier text not null references users(uid),
 reason text not null,
 withdrawn timestamptz not null default clock_timestamp()
);
create trigger retain_withdrawal before update or delete on counter_withdrawals
 for each row execute function immutable_record();
