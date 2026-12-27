create table payee_proposals(
 id uuid primary key,loc text not null,previous uuid references payee_proposals, address text not null,
 label text not null,maker text not null references users,reference text unique not null,reason text not null,
 created timestamptz not null default clock_timestamp()
);
create table payee_decisions(
 proposal uuid primary key references payee_proposals, reviewer text not null references users,
 approved boolean not null,decision text not null, reviewed timestamptz not null default clock_timestamp()
);
create index payee_predecessor on payee_proposals(previous);
create view current_payees as
 select p.*,d.reviewer,d.reviewed from payee_proposals p join payee_decisions d on d.proposal=p.id and d.approved
 where not exists(select from payee_proposals q join payee_decisions e on e.proposal=q.id and e.approved where q.previous=p.id);
create table payee_checks(
 id uuid primary key,proposal uuid not null references payee_decisions,shift uuid not null references shifts,
 cashier text not null references users,device text not null,matched boolean not null,
 observed_hash text not null,checked timestamptz not null default clock_timestamp()
);
create index checks_by_shift on payee_checks(shift,proposal,checked desc);
create table payee_investigations(
 incident uuid primary key references payee_checks, reviewer text not null references users,
 reference text unique not null,reason text not null,reviewed timestamptz not null default clock_timestamp()
);
create view payee_holds as select c.id,p.loc,c.checked,c.cashier,c.device,c.shift
 from payee_checks c join payee_proposals p on p.id=c.proposal
 where not matched and not exists(select from payee_investigations i where i.incident=c.id);
do $$ declare t text; begin
 foreach t in array array['payee_proposals','payee_decisions','payee_checks','payee_investigations'] loop
 execute format('create trigger retain_payee before update or delete on %I for each row execute function immutable_record()',t);
 end loop;
end $$;
