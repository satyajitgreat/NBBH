-- Each publication is a new revision. Closing the notice immediately hides
-- its contents from the family directory while retaining the audit history.
create table school_collection_notices (
  school text not null references events(id),
  revision integer not null check (revision >= 2),
  instructions jsonb,
  actor text not null,
  changed timestamptz not null default now(),
  primary key(school, revision)
);
create view current_collection_notices as
select distinct on (school) school, revision, instructions, changed
from school_collection_notices order by school,revision desc;

-- Only indexed school lookups need the full class list. Historical replacement
-- filtering continues to use published_recipes.
create index if not exists recipe_school_class_lookup
  on recipes(event,(detail->>'classLabel'),id);
create index if not exists family_pending_by_school
  on orders(event,state) where state in
  ('SUBMITTED','IN_REVIEW','REVISION_REQUIRED','APPROVED','FUNDED','PART_RELEASED');
