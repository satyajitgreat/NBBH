-- Previously closed counter allocations did not collect return observations.
alter table offline_grants add column require_bag_checks boolean not null default false;
update offline_grants set require_bag_checks=true where state <> 'CLOSED';
alter table offline_grants alter column require_bag_checks set default true;

create index counter_sample_bag on bag_samples(selected,created desc);
create table offline_return_checks (
  grant_id uuid references offline_grants,
  bag text references bags,
  sample uuid,
  attempt int,
  checked_by text not null references users,
  recovery uuid references recovery_requests,
  checked_at timestamptz not null default clock_timestamp(),
  primary key(grant_id,bag),
  foreign key(sample,attempt) references sample_checks,
  check((sample is null)=(attempt is null))
);
create trigger retain_offline_returns before update or delete on offline_return_checks
 for each row execute function immutable_record();

-- A batch may have only one independently resealed sample. Other intact bags
-- carry a physical ID observation, never an invented serial number.
create view offline_return_drift as
with expected as (
  select distinct g.id grant_id,g.uid,l.bag
    from offline_components l join offline_grants g using(id)
    where g.require_bag_checks and g.state='CLOSED' and l.bag is not null and not l.opened
), joined as (
  select e.grant_id expected_id,e.uid,r.*
    from expected e full join offline_return_checks r using(grant_id,bag)
)
select coalesce(j.expected_id,j.grant_id) grant_id from joined j
left join lateral (
  select k.sample,k.attempt from bag_samples s join sample_checks k on k.sample=s.id
    where s.selected=j.bag and k.passed and k.recorded<=j.checked_at
    order by k.recorded desc,k.sample desc limit 1
) latest on true
where j.expected_id is null or j.grant_id is null
  or j.sample is distinct from latest.sample or j.attempt is distinct from latest.attempt
  or (j.recovery is null and j.uid<>j.checked_by)
  or (j.recovery is not null and not exists(
    select 1 from recovery_requests r join recovery_decisions d on d.request=r.id
    where r.id=j.recovery and r.grant_id=j.grant_id and r.proposer=j.checked_by
      and d.approved and d.reviewer<>r.proposer
  ));
