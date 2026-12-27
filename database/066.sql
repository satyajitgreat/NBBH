-- Failed requests roll back their financial transaction before recording this evidence.
create table offline_conflicts(
 id uuid primary key default gen_random_uuid(),
 grant_id uuid not null references offline_grants, seq integer not null check(seq>0),
 intent uuid, operation text not null check(operation in ('syncOffline','returnOffline')),
 code text not null, observed timestamptz not null default clock_timestamp(),
 check ((operation='syncOffline')=(intent is not null)),
 unique nulls not distinct (grant_id,seq,intent,operation,code)
);
create table offline_resolutions(
 conflict uuid primary key references offline_conflicts, reviewer text not null references users(uid),
 reason text not null, resolved timestamptz not null default clock_timestamp()
);
create trigger retain_conflict before update or delete on offline_conflicts
 for each row execute function immutable_record();
create trigger retain_resolution before update or delete on offline_resolutions
 for each row execute function immutable_record();
