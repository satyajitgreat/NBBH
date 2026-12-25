create table counter_drafts(
 intent text primary key, shift uuid not null references shifts, device text not null,
 revision int not null check(revision>0), detail jsonb not null, cancelled boolean not null default false
);
create index active_counter_drafts on counter_drafts(shift) where not cancelled;
