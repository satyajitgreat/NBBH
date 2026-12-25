create table staff_invites (
 id uuid primary key, uid text not null, email text not null,
 role text not null check(role in ('ADMIN','CASHIER','WAREHOUSE','MANAGER','PACKER','REVIEWER')),
 loc text not null, issuer text not null, created timestamptz not null default now(),
 status text not null check(status in ('QUEUED','SENDING','SENT','BOUNCED','REVOKED','USED','FAILED')),
 token_hash text unique, expires timestamptz, used_at timestamptz, delivery_id text
);
create unique index one_invitation on staff_invites(uid) where status in ('QUEUED','SENDING','SENT');
create table staff_identity (
 uid text primary key references users, email text unique not null, invitation uuid unique not null references staff_invites,
 salt text not null, factor text not null, last_counter bigint not null, binding text unique,
 verified_at timestamptz not null default now(), revoked_at timestamptz
);
create table staff_sessions (
 hash text primary key references sessions on delete cascade, authenticated timestamptz not null default now(),
 binding text
);
create table auth_limits(bucket text primary key, started timestamptz not null, attempts integer not null);
create index auth_limits_started on auth_limits(started);
create table offline_grants (
 id uuid primary key, uid text not null references staff_identity, device text not null,
 shift uuid not null references shifts, loc text not null, sku text not null references products,
 title text not null, price bigint not null check(price>0), quantity integer not null check(quantity between 1 and 100),
 remaining integer not null check(remaining between 0 and quantity), next_seq integer not null default 1,
 issued timestamptz not null default clock_timestamp(), expires timestamptz not null,
 state text not null default 'OPEN' check(state in ('OPEN','CLOSED','QUARANTINED')),
 closed_at timestamptz
);
create unique index one_open_grant on offline_grants(uid) where state <> 'CLOSED';
create table offline_sales (
 grant_id uuid references offline_grants, seq integer check(seq>0), intent uuid unique not null,
 invoice uuid unique not null references invoices, sold_at timestamptz not null, received_at timestamptz not null default clock_timestamp(),
 quantity integer not null check(quantity>0), primary key(grant_id,seq)
);
