create table planning_worker(
 worker text primary key check(worker='replenishment'),heartbeat timestamptz not null,
 completed timestamptz, processed integer not null default 0,proposals integer not null default 0,
 interval_seconds integer not null check(interval_seconds between 10 and 3600)
);
create table planning_failures(
 id bigint generated always as identity primary key,failed timestamptz not null default clock_timestamp(),
 code text not null,oldest bigint,backlog int not null
);
create trigger retain_planning_failure before update or delete on planning_failures for each row execute function immutable_record();
create index pending_jobs on outbox(id) where done is null;
