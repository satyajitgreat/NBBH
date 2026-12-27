-- Look up a single family order without scanning other schools or desk history.
create index family_order_register on orders(event,created desc,id desc)
  where state <> 'DRAFT' and detail ? 'quoteId';
create index family_audit_events on audit(ref,at,id) where outcome='OK';
create index family_moves_by_order on moves((split_part(source,':',1)),loc);
create index family_entries_by_order on journal((split_part(source,':',1)),loc);
