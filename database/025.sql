create index sku_history on moves(sku,id desc);
create index count_history on physical_counts(sku,created desc);
