create table guest_cases(
 id uuid primary key, order_id uuid not null references orders, receipt uuid not null references receipts,
 invoice uuid references invoices, owner text not null references users(uid), reason text not null,
 amount bigint not null check(amount>0), prior_state text not null check(prior_state in ('FUNDED','PART_RELEASED')),
 created timestamptz not null default clock_timestamp()
);
create table guest_decisions(
 case_id uuid primary key references guest_cases, reviewer text not null references users(uid),
 approved boolean not null, reason text not null, reviewed timestamptz not null default clock_timestamp()
);
create table guest_refunds(
 case_id uuid primary key references guest_decisions, receipt uuid unique not null references receipts,
 shift uuid not null references shifts, cashier text not null references users(uid), proof text not null unique,
 amount bigint not null check(amount>0), paid timestamptz not null default clock_timestamp()
);
create index guest_refund_shift on guest_refunds(shift);
create trigger retain_guest_case before update or delete on guest_cases for each row execute function immutable_record();
create trigger retain_guest_decision before update or delete on guest_decisions for each row execute function immutable_record();
create trigger retain_guest_refund before update or delete on guest_refunds for each row execute function immutable_record();

-- Include disbursed advances in both available cash and blind drawer close.
create or replace function payout_total(drawer uuid,reserve_pending boolean) returns bigint language sql stable as $$
 select coalesce(sum(amount),0)::bigint+(select coalesce(sum(amount),0) from guest_refunds where shift=drawer)
 from payout_register where shift=drawer and (paid or (reserve_pending and state in ('PENDING','AUTHORIZED')))
$$;
