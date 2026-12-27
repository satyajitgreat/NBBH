-- Manual terminal charges cannot be refunded automatically.
create table pickup_card_exceptions(
 request uuid primary key references pickup_refund_requests,
 receipt uuid not null references receipts,
 reviewer text not null references users(uid),
 proof text unique not null,reason text not null,
 recorded timestamptz not null default clock_timestamp()
);
create trigger retain_pickup_exception before update or delete on pickup_card_exceptions
 for each row execute function immutable_record();
create index card_slip_lookup on receipt_tenders(upper(reference)) where reference is not null;
-- Earlier cancellations have no escrow of the terminal verification.
create table previous_pickup_cancellations(invoice uuid primary key references pos_cancellations);
insert into previous_pickup_cancellations select invoice from pos_cancellations;
create trigger retain_previous_cancellations before update or delete on previous_pickup_cancellations
 for each row execute function immutable_record();
