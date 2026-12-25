create table bag_samples(
 id uuid primary key,stage text not null check(stage in ('PACK','DISPATCH')),
 loc text not null,selected text not null references bags,requester text not null references users,
 destination text,created timestamptz not null default clock_timestamp(),
 check((stage='DISPATCH')=(destination is not null))
);
create table sample_members(
 sample uuid references bag_samples,bag text references bags,primary key(sample,bag)
);
create index sampled_bag on sample_members(bag);
create table sample_checks(
 sample uuid references bag_samples,attempt int check(attempt>0),reviewer text not null references users,
 observed jsonb not null,intact boolean not null,passed boolean not null,seal text unique,
 reason text not null,recorded timestamptz not null default clock_timestamp(),
 primary key(sample,attempt),check(passed=(seal is not null))
);
create unique index one_pass on sample_checks(sample) where passed;
create table sample_closures(
 sample uuid primary key references bag_samples,actor text not null references users,
 shipment uuid unique references sealed_transfers,reason text not null,closed timestamptz not null default clock_timestamp()
);
do $$declare t text;begin foreach t in array array['bag_samples','sample_members','sample_checks','sample_closures']
 loop execute format('create trigger keep_history before update or delete on %I for each row execute function immutable_record()',t);end loop;end$$;
create view sample_status as select s.*,coalesce(k.attempt,0)+1 version,k.reviewer,k.recorded,k.seal,k.reason,k.observed,
 case when f.shipment is not null then 'SENT' when f.sample is not null then 'CANCELLED'
      when k.passed then 'PASSED' when k.sample is not null then 'INVESTIGATE' else 'PENDING' end state
 from bag_samples s left join sample_closures f on f.sample=s.id
 left join lateral (select * from sample_checks where sample=s.id order by attempt desc limit 1) k on true;
create view blocked_seals as select m.bag,s.id,s.stage,s.state,s.destination,s.requester,s.recorded
 from sample_members m join sample_status s on s.id=m.sample
 where s.state in ('PENDING','INVESTIGATE') or (s.stage='DISPATCH' and s.state='PASSED');

-- Existing unallocated, unopened warehouse bags require an opening before release.
insert into bag_samples(id,stage,loc,selected,requester)
 select gen_random_uuid(),'PACK',b.loc,b.id,h.actor from bags b join packing_history h on h.bag=b.id and h.action='PACK'
 where b.consumed is null and not starts_with(b.loc,'sealed:')
 and not exists(select from stock where loc=b.loc||'#'||b.id and held>0);
insert into sample_members select id,selected from bag_samples;

