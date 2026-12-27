-- Match equivalent catalogue submissions despite quoting, line endings and input order.
create function catalogue_fingerprint(rows_json jsonb) returns text
language sql immutable strict as $$
 select encode(sha256(convert_to(jsonb_agg(entry order by entry->>'skuId' collate "C")::text,'utf8')),'hex')
 from jsonb_array_elements(rows_json) entry
$$;
create index catalogue_revision_contents on import_revisions(catalogue_fingerprint(items));
create index catalogue_publisher_title on products(publisher,lower(trim(title)));
