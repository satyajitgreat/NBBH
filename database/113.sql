-- A school can have more than one receiving site. Never infer it from its
-- display name, shelf, initials or the destination of a previous shipment.
create table school_route_requests(
  id uuid primary key,
  school text not null references events,
  previous uuid references school_route_requests,
  destinations text[] not null check(cardinality(destinations) between 0 and 100),
  proposer text not null references users,
  reason text not null,
  created timestamptz not null default clock_timestamp(),
  check(not (school=any(destinations)))
);
create index school_route_history on school_route_requests(school,created desc);
create table school_route_decisions(
  request uuid primary key references school_route_requests,
  reviewer text not null references users,
  approved boolean not null,
  reason text not null,
  decided timestamptz not null default clock_timestamp()
);
create trigger keep_route_request before update or delete on school_route_requests
 for each row execute function immutable_record();
create trigger keep_route_decision before update or delete on school_route_decisions
 for each row execute function immutable_record();

create view current_school_routes as
 select r.school,r.id,r.destinations from school_route_requests r
 join school_route_decisions d on d.request=r.id and d.approved
 where not exists(select from school_route_requests n join school_route_decisions nd
   on nd.request=n.id and nd.approved where n.previous=r.id);
alter table sealed_transfers add column approved_route uuid references school_route_requests;

-- Historical dispatches have no approved route record. A later edit never
-- changes the approval associated with an earlier school shipment.
create view school_route_drift as
 select t.id from sealed_transfers t
 join bags b on b.id=t.bag join recipes p on p.id=b.recipe
 join school_route_requests r on r.id=t.approved_route
 left join school_route_decisions d on d.request=r.id
 where d.approved is not true or d.reviewer=r.proposer or r.school<>p.event
    or t.origin<>r.school or not(t.destination=any(r.destinations));
