-- Preserve both blind observations. A discrepancy never posts inventory.
create table seal_counts(
 id uuid primary key, loc text not null, reference text unique not null, counter text not null references users,
 expected text[] not null, cutoff bigint not null, created timestamptz not null default clock_timestamp()
);
create index seal_location on seal_counts(loc,created desc);
create table seal_readings(
 count_id uuid references seal_counts, pass int check(pass in (1,2)), actor text not null references users,
 scanned text[] not null, outcome text not null check(outcome in ('RECOUNT','MATCHED','INVESTIGATE','STALE','ABANDONED')),
 reason text not null, recorded timestamptz not null default clock_timestamp(), primary key(count_id,pass)
);
create trigger keep_seal_count before update or delete on seal_counts for each row execute function immutable_record();
create trigger keep_seal_reading before update or delete on seal_readings for each row execute function immutable_record();
create view seal_status as select c.*,a.scanned initial,b.scanned verification,b.actor reviewer,
 coalesce(b.outcome,a.outcome,'OPEN') state,coalesce(b.reason,a.reason) reason,
 case when b.pass is not null then 3 when a.pass is not null then 2 else 1 end version
 from seal_counts c left join seal_readings a on a.count_id=c.id and a.pass=1
 left join seal_readings b on b.count_id=c.id and b.pass=2;

