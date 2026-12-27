create table guest_disputes(
 id uuid primary key,order_id uuid not null references orders,receipt uuid not null references receipts,
 reporter text not null references users,category text not null check(category in ('PAYMENT','PICKUP','CONTENTS')),
 prior_state text not null check(prior_state in ('FUNDED','PART_RELEASED')),
 prior_version int not null,created timestamptz not null default clock_timestamp(),
 unique(order_id,prior_version)
);
create table guest_resolutions(
 dispute uuid primary key references guest_disputes, reviewer text not null references users,
 evidence text not null,reason text not null,recorded timestamptz not null default clock_timestamp()
);
create trigger retain_dispute before update or delete on guest_disputes for each row execute function immutable_record();
create trigger retain_resolution before update or delete on guest_resolutions for each row execute function immutable_record();
