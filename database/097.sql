-- Actual notes tendered on the price difference only. The net sale and
-- refund remain in the existing paired journals.
create table exchange_tenders(
 request uuid primary key references counter_replacements,
 tendered bigint not null check(tendered>0),returned bigint not null check(returned>=0 and returned<tendered)
);
create trigger preserve_exchange_tender before update or delete on exchange_tenders for each row execute function immutable_record();
