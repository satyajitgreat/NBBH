-- A manual card slip cannot be reversed by this application. Require
-- explicit evidence of a separately authorized cash exception.
create table counter_route_exceptions(
 request uuid primary key references refunds,
 receipt uuid not null references receipts,
 reviewer text not null references users(uid),
 proof text unique not null,
 reason text not null,
 recorded timestamptz not null default clock_timestamp()
);
create trigger preserve_route_exception before update or delete on counter_route_exceptions
 for each row execute function immutable_record();
create view counter_return_evidence as
 select s.*,r.card::float8 "originalCardPaise",e.proof "exceptionReference"
 from counter_return_status s join receipts r on r.id=s.receipt
 left join counter_route_exceptions e on e.request=s.id;
create index payment_order_attempts on payment_evidence(order_id,payment_id);
create index conflict_order_lookup on payment_conflicts(order_id);
