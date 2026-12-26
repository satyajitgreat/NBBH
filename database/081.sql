-- Compute searchable public text once when a list is written. The directory
-- still checks the live school, current version and prices in one snapshot.
create function bookshop_index(d jsonb) returns jsonb
language sql immutable strict parallel safe set search_path = pg_catalog as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'grade',d->>'classLabel','year',d->>'academicYear','section',d->>'section',
    'second',d->>'language2','third',d->>'language3',
    'terms',lower(concat_ws(' ','Class',d->>'classLabel',d->>'section',
      d->>'academicYear',d->>'language2',d->>'language3',d->>'kind',
      (select string_agg(concat_ws(' ',i->>'title',i->>'edition',i->>'category'),' ' order by ord)
       from jsonb_array_elements(d->'items') with ordinality as t(i,ord))))
  ))
$$;

alter table recipes add column shop_index jsonb generated always as (bookshop_index(detail)) stored;
create or replace view published_recipes as
  select r.id,r.event,r.detail,r.shop_index from recipes r
  where not exists(select from recipe_replacements where previous=r.id);
create trigger retain_school_collection_notice before update or delete on school_collection_notices
  for each row execute function immutable_record();
