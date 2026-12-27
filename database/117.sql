-- Keep the publisher identity and the first approved costs traceable to the
-- exact CSV revision. Existing valuations and stock are never repriced here.
create table publisher_profiles(
  publisher text primary key references publishers,
  name text not null check(length(name) between 2 and 160),
  batch uuid not null,
  version integer not null,
  reviewer text not null references users,
  created timestamptz not null default clock_timestamp(),
  foreign key(batch,version) references import_revisions
);
create unique index publisher_names on publisher_profiles(lower(name));
create table catalogue_entries(
  sku text primary key references products,
  batch uuid not null,
  version integer not null,
  completed boolean not null,
  reviewer text not null references users,
  created timestamptz not null default clock_timestamp(),
  foreign key(batch,version) references import_revisions
);
create trigger keep_publisher_name before update or delete on publisher_profiles
 for each row execute function immutable_record();
create trigger keep_first_valuation before update or delete on catalogue_entries
 for each row execute function immutable_record();
