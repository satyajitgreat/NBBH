-- Local review policy. Deadlines are captured at payment, independent of proof rotation.
create table pickup_review_policy (
 singleton boolean primary key check(singleton),
 review_after interval not null check(review_after > interval '0'),
 escalate_after interval not null check(escalate_after > interval '0')
);
insert into pickup_review_policy values(true,interval '168 hours',interval '24 hours');
create table pickup_deadlines (
 invoice uuid primary key references pos_pickups,
 due_at timestamptz not null,
 escalate_at timestamptz not null check(escalate_at>due_at)
);
insert into pickup_deadlines
select invoice,created+review_after,created+review_after+escalate_after
from pos_pickups cross join pickup_review_policy;
create function schedule_pickup_review() returns trigger language plpgsql as $$
begin
 insert into pickup_deadlines select new.invoice,new.created+review_after,new.created+review_after+escalate_after from pickup_review_policy;
 if not found then raise exception 'Missing pickup review policy'; end if;
 return new;
end $$;
create trigger schedule_review after insert on pos_pickups for each row execute function schedule_pickup_review();
create trigger preserve_deadlines before update or delete on pickup_deadlines for each row execute function immutable_record();
create table pickup_reviews (
 invoice uuid references pos_pickups, revision int check(revision>0),
 reviewer text not null references users, note text not null check(length(trim(note)) between 3 and 300),
 reviewed_at timestamptz not null default clock_timestamp(),
 remaining bigint not null check(remaining>0), primary key(invoice,revision)
);
create trigger preserve_reviews before update or delete on pickup_reviews for each row execute function immutable_record();
create view pickup_watch as
select d.invoice,d.due_at,d.escalate_at,
 case when statement_timestamp()>=d.escalate_at then 'ESCALATED'
      when statement_timestamp()>=d.due_at then 'DUE' else 'OPEN' end priority,
 coalesce(r.revision,0)+1 revision,r.reviewer,r.note,r.reviewed_at
from pickup_deadlines d left join lateral
 (select * from pickup_reviews where invoice=d.invoice order by revision desc limit 1) r on true;
