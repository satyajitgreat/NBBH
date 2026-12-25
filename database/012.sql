-- Requests and decisions are independent of the original payment and the drawer entry.
create table pickup_refund_requests (
 id uuid primary key,
 invoice uuid not null references pos_pickups,
 version int not null check(version>0),
 requested_by text not null references users,
 reason text not null check(length(trim(reason)) between 3 and 300),
 amount bigint not null check(amount>0),
 requested_at timestamptz not null default clock_timestamp()
);
create index refund_request_invoice on pickup_refund_requests(invoice);
create table pickup_refund_decisions (
 request uuid primary key references pickup_refund_requests,
 reviewer text not null references users,
 approved boolean not null,
 reason text not null check(length(trim(reason)) between 3 and 300),
 decided_at timestamptz not null default clock_timestamp()
);
create trigger retain_refund_request before update or delete on pickup_refund_requests for each row execute function immutable_record();
create trigger retain_refund_decision before update or delete on pickup_refund_decisions for each row execute function immutable_record();
alter table pos_cancellations add column request uuid unique references pickup_refund_requests;
alter table pos_cancellations add constraint new_refunds_require_review check(request is not null) not valid;
create view pending_pickup_refunds as
select r.*,d.reviewer,case when d.approved then 'APPROVED' else 'REVIEW' end as status
from pickup_refund_requests r left join pickup_refund_decisions d on d.request=r.id
left join pos_cancellations c on c.invoice=r.invoice
where d.approved is not false and c.invoice is null;
