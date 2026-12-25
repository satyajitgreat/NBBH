create table sealed_transfers(
 id uuid primary key, bag text not null references bags, reference text unique not null,
 origin text not null,destination text not null check(destination<>origin),
 sender text not null references users,expected_at timestamptz not null,created timestamptz not null default clock_timestamp()
);
create index transfer_bag on sealed_transfers(bag);
create table sealed_receipts(
 transfer_id uuid primary key references sealed_transfers, receipt text unique not null,
 receiver text not null references users, received timestamptz not null default clock_timestamp()
);
create trigger keep_dispatch before update or delete on sealed_transfers for each row execute function immutable_record();
create trigger keep_receipt before update or delete on sealed_receipts for each row execute function immutable_record();

