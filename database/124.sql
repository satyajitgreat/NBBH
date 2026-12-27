-- Escalation never clears the receipt, grant or drawer hold.
create table offline_escalations(
 conflict uuid primary key references offline_conflicts,
 maker text not null references users(uid),
 reason text not null check(length(trim(reason)) between 8 and 150),
 raised timestamptz not null default clock_timestamp()
);
create trigger immutable_escalation before update or delete on offline_escalations
 for each row execute function immutable_record();

-- An observation concerns one marked copy and one published requirement.
-- Neither a review nor a new observation edits the original list.
create table edition_observations(
 seq bigint generated always as identity unique,
 id uuid primary key, recipe text not null references recipes(id), sku text not null references products(sku),
 maker text not null references users(uid), recorded timestamptz not null default clock_timestamp(),
 evidence jsonb not null, snapshot jsonb not null,
 outcome text not null check(outcome in ('MATCH','MISMATCH','INCOMPLETE')),
 differences text[] not null
);
create index edition_observation_sku on edition_observations(sku,seq desc);
create table edition_decisions(
 observation uuid primary key references edition_observations,
 reviewer text not null references users(uid), accepted boolean not null, reason text not null,
 decided timestamptz not null default clock_timestamp()
);
create trigger immutable_edition_observation before update or delete on edition_observations
 for each row execute function immutable_record();
create trigger immutable_edition_decision before update or delete on edition_decisions
 for each row execute function immutable_record();
