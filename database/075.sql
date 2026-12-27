create table guest_access_requests(
 id uuid primary key,order_id uuid not null references orders, original_version integer not null,
 maker text not null references users, evidence text not null, reason text not null,
 created timestamptz not null default clock_timestamp(),unique(order_id,original_version)
);
create table guest_access_decisions(
 request uuid primary key references guest_access_requests, reviewer text not null references users,
 approved boolean not null,evidence text not null,reason text not null,
 reviewed timestamptz not null default clock_timestamp(),valid_until timestamptz
);
create trigger retain_access_request before update or delete on guest_access_requests for each row execute function immutable_record();
create trigger retain_access_decision before update or delete on guest_access_decisions for each row execute function immutable_record();
alter table orders add column assisted_until timestamptz, add column assisted_request uuid references guest_access_decisions;
create table guest_access_redemptions(
 request uuid primary key references guest_access_decisions, redeemed timestamptz not null default clock_timestamp()
);
create trigger retain_redemption before update or delete on guest_access_redemptions for each row execute function immutable_record();
