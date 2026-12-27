-- New schools are approved before staff, classes or locations can be attached.
-- A school commission applies to book sales. Expense is paise per family order.
create table school_proposals(
  id uuid primary key,
  code text not null check(code ~ '^[A-Z][A-Z0-9-]{1,29}$'),
  name text not null check(length(name) between 2 and 140),
  commission_bps integer not null check(commission_bps between 0 and 10000),
  expense bigint not null check(expense between 0 and 1000000000000),
  proposer text not null references users,
  reason text not null,
  created timestamptz not null default clock_timestamp()
);
create index school_code on school_proposals(code);
create table school_decisions(
  request uuid primary key references school_proposals,
  reviewer text not null references users,
  approved boolean not null,
  reason text not null,
  decided timestamptz not null default clock_timestamp()
);
create trigger retain_school_proposal before update or delete on school_proposals
 for each row execute function immutable_record();
create trigger retain_school_decision before update or delete on school_decisions
 for each row execute function immutable_record();

create view registered_schools as
 select p.code from school_proposals p join school_decisions d on d.request=p.id and d.approved;

-- Preserve the old pause behaviour for existing sites. A new school can
-- prepare a bulk delivery even when it has no family ordering programme.
create view school_logistics as
 select e.*, (e.active or exists(select from registered_schools where code=e.id)) logistics
 from events e;

create view school_readiness as
 select e.id,e.active,e.version,
   (select count(*)::int from published_recipes p where p.event=e.id) lists,
   array(select role from unnest(array['REVIEWER','CASHIER','PACKER']) roles(role)
     where not exists(select from users u where u.active and u.loc=e.id and u.role=roles.role)) missing,
   exists(select from users u where u.active and u.loc=e.id and u.role='WAREHOUSE') packing,
   array(select distinct u.loc from current_school_routes c join users u on u.loc=any(c.destinations)
     where c.school=e.id and u.active and u.role='WAREHOUSE' order by u.loc) receiving
 from events e join registered_schools s on s.code=e.id;

create view family_events as
 select e.* from events e where active and not exists(
   select from school_readiness s where s.id=e.id and (s.lists=0 or cardinality(s.missing)>0)
 );
