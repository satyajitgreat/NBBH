-- Recovery is an independent record. Declines never discard the original evidence.
create table recovery_requests(
 id uuid primary key,
 grant_id uuid not null references offline_grants,
 proposer text not null references users,
 evidence jsonb not null,
 created timestamptz not null default clock_timestamp()
);
create index recovery_grant on recovery_requests(grant_id);
create table recovery_decisions(
 request uuid primary key references recovery_requests,
 reviewer text not null references users,
 approved boolean not null,
 reason text not null,
 decided timestamptz not null default clock_timestamp()
);
create trigger retain_recovery_request before update or delete on recovery_requests for each row execute function immutable_record();
create trigger retain_recovery_decision before update or delete on recovery_decisions for each row execute function immutable_record();
create view active_recoveries as select r.* from recovery_requests r
 left join recovery_decisions d on d.request=r.id where d.request is null;
alter table staff_invites add column attempt uuid;
alter table staff_invites add column attempted_at timestamptz;
create table invitation_events(
 id bigint generated always as identity primary key, invitation uuid not null references staff_invites,
 attempt uuid not null, status text not null check(status in ('SENDING','SENT','FAILED','BOUNCED')),
 created timestamptz not null default clock_timestamp(),delivery_id text
);
create trigger retain_delivery_event before update or delete on invitation_events for each row execute function immutable_record();
