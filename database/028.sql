create table packing_history(
 bag text references bags, action text check(action in ('PACK','UNPACK','REPACK')),
 replacement text unique references bags, actor text not null references users,
 reason text not null, created timestamptz not null default clock_timestamp(),
 primary key(bag,action),check((action='REPACK')=(replacement is not null))
);
create trigger preserve_packing before update or delete on packing_history for each row execute function immutable_record();
create index active_bags_by_recipe on bags(loc,recipe) where consumed is null;
