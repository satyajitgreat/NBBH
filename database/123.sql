-- Keep the exact report as issued. Reviews never overwrite the captured rows.
create table statement_snapshots(
 id uuid primary key, maker text not null references users(uid),
 captured timestamptz not null default now(), report jsonb not null,
 check (report->>'end' is not null and (report->>'end')::date < (captured at time zone 'Asia/Kolkata')::date)
);
create index statement_lookup on statement_snapshots((report->>'kind'),(report->>'code'),captured desc);
create table statement_verifications(
 id uuid primary key references statement_snapshots(id), reviewer text not null references users(uid),
 decided timestamptz not null default now(), evidence text not null,
 opening bigint not null, closing bigint not null, approved boolean not null
);
create trigger immutable_statement before update or delete on statement_snapshots
 for each row execute function immutable_record();
create trigger immutable_statement_review before update or delete on statement_verifications
 for each row execute function immutable_record();
