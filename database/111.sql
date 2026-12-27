-- Scope family order lookups to the owner of the current browser session.
create index orders_family_recent on orders(owner, created desc, id);
