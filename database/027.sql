-- Published versions remain addressable by sealed bags and prior orders.
create table curriculum_drafts(
 id uuid primary key, event text not null references events, previous text references recipes,
 proposer text not null references users, reason text not null, detail jsonb not null,
 created timestamptz not null default now()
);
create table curriculum_decisions(
 draft uuid primary key references curriculum_drafts, reviewer text not null references users,
 approved boolean not null, reason text not null, decided timestamptz not null default now()
);
create table recipe_replacements(
 previous text primary key references recipes, successor text unique not null references recipes,
 check(previous<>successor)
);
create trigger retain_curriculum_draft before update or delete on curriculum_drafts for each row execute function immutable_record();
create trigger retain_curriculum_decision before update or delete on curriculum_decisions for each row execute function immutable_record();
create trigger retain_replacement before update or delete on recipe_replacements for each row execute function immutable_record();
create view published_recipes as select * from recipes r where not exists(select from recipe_replacements where previous=r.id);
create trigger protect_published_recipe before update or delete on recipes for each row
 when (old.detail ? 'recipeVersion') execute function immutable_record();
create index curriculum_by_event on curriculum_drafts(event,created);
