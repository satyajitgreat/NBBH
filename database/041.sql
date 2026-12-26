-- Keep the agreed order at each revision. Do not undo a receipt or a bill.
alter table procurement add column cancelled_at timestamptz;
alter table procurement add constraint cancellation_before_receipt check
 (cancelled_at is null or (received=0 and invoiced is null and invoice is null and matched_at is null));
create table purchase_amendments(
 proposal uuid primary key references supplier_changes, purchase_id uuid not null references procurement,
 publisher text not null references publishers, evidence text not null, revision int not null,
 applied timestamptz not null default clock_timestamp(),unique(publisher,evidence),unique(purchase_id,revision)
);
create trigger keep_amendment before update or delete on purchase_amendments for each row execute function immutable_record();
create or replace view incoming_lines as
 select 'TRANSFER' kind,reference,destination,sku,expected_at,quantity-received remaining
 from consignments where received<quantity
 union all
 select 'PURCHASE',coalesce(h.reference,p.reference),p.destination,p.sku,p.expected_at,p.quantity-p.received
 from procurement p left join procurement h on h.id=p.parent_id
 where p.received<p.quantity and p.approver is not null and p.cancelled_at is null;

create table work_requests(
 id uuid primary key,number bigint generated always as identity unique,
 kind text not null check(kind in ('PACK','QUOTE')), loc text not null, maker text not null references users,
 reference text not null, reason text not null, detail jsonb not null, expires timestamptz not null,
 created timestamptz not null default now(), unique(kind,reference)
);
create table work_decisions(
 request_id uuid references work_requests,version int check(version between 1 and 4),
 actor text not null references users, state text not null check(state in
 ('APPROVED','REJECTED','CANCELLED','ACCEPTED','DELIVERED','PACKED')),
 reason text not null, customer_order text, debtor text references debtors, invoice_id uuid unique references trade,
 posted timestamptz not null default clock_timestamp(),primary key(request_id,version),
 unique(debtor,customer_order),check((state='DELIVERED')=(invoice_id is not null)),
 check((state='ACCEPTED')=(customer_order is not null and debtor is not null))
);
create table request_bags(request_id uuid not null references work_requests,bag text primary key references bags);
create index packing_request_bags on request_bags(request_id);
create view current_requests as
 select r.*,coalesce(d.version,0)+1 version,
 case when r.expires<=now() and coalesce(d.state,'SUBMITTED') in ('SUBMITTED','APPROVED') then 'EXPIRED'
 else coalesce(d.state,'SUBMITTED') end state,
 o.customer_order,d.invoice_id
 from work_requests r left join lateral
 (select * from work_decisions where request_id=r.id order by version desc limit 1) d on true
 left join work_decisions o on o.request_id=r.id and o.state='ACCEPTED';
create trigger keep_work_request before update or delete on work_requests for each row execute function immutable_record();
create trigger keep_work_decision before update or delete on work_decisions for each row execute function immutable_record();
create trigger keep_request_bag before update or delete on request_bags for each row execute function immutable_record();
