-- Retail terms apply prospectively to sales at the issuing counter.
create table counter_windows(
 reference text primary key, batch uuid not null references control_reviews,
 loc text not null, starts date not null, days integer not null check(days between 0 and 3650),
 late text not null check(late in ('BLOCK','REVIEW')),
 recorded timestamptz not null default clock_timestamp(),unique(loc,starts)
);
create table counter_terms(
 request uuid primary key references refunds,
 policy text not null references counter_windows,deadline date not null,
 late boolean not null,received timestamptz not null default statement_timestamp()
);
create table counter_waivers(
 request uuid primary key references counter_terms,reviewer text not null references users(uid),
 reason text not null,recorded timestamptz not null default clock_timestamp()
);
do $$ declare t text;begin
 foreach t in array array['counter_windows','counter_terms','counter_waivers'] loop
 execute format('create trigger retain_terms before update or delete on %I for each row execute function immutable_record()',t);
 end loop;
end $$;
create function counter_window_at(site text,sold timestamptz,presented timestamptz)
returns table(policy text,deadline date,late boolean,mode text)
language sql stable as $$
 select w.reference,(sold at time zone 'Asia/Kolkata')::date+w.days,
 (presented at time zone 'Asia/Kolkata')::date>(sold at time zone 'Asia/Kolkata')::date+w.days,w.late
 from counter_windows w where w.loc=site and w.recorded<=sold and w.starts<=(sold at time zone 'Asia/Kolkata')::date
 order by w.starts desc limit 1
$$;
create view counter_service_history as
 select e.*,t.policy,t.deadline::text deadline,t.late,w.reason waiver
 from counter_return_evidence e left join counter_terms t on t.request=e.id
 left join counter_waivers w on w.request=e.id;
