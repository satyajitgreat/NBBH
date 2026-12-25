-- Character trigrams without a hosted extension dependency.
create function title_grams(label text) returns text[]
language sql immutable strict parallel safe as $$
  select array(select distinct substr(lower(label),i,3)
               from generate_series(1,length(label)-2) i)
$$;
-- Broad searches can touch thousands of titles. Compute once per catalogue change.
alter table products add column search_grams text[] generated always as (title_grams(title)) stored;
create index products_title_grams on products using gin(search_grams);
create index local_name_grams on catalogue_aliases using gin(title_grams(lookup))
  where retired_by is null and kind='NAME';
