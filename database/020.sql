-- A local nickname may mean a different book at a different counter.
create table catalogue_aliases(
 id uuid primary key default gen_random_uuid(), loc text not null, sku text not null references products,
 label text not null, lookup text not null, kind text not null check(kind in ('NAME','ISBN')),
 author text not null, retired_by text, created timestamptz not null default now()
);
create unique index current_alias on catalogue_aliases(loc,lookup) where retired_by is null;
create index aliases_by_sku on catalogue_aliases(loc,sku) where retired_by is null;
create index sku_casefold on products(upper(sku));
