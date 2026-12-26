create table requisitions(
 id uuid primary key, number bigint generated always as identity unique,
 draft bigint not null references shortages,revision int not null,plan_version int not null,
 kind text not null check(kind in ('PURCHASE','TRANSFER')),sku text not null references products,
 destination text not null,quantity int not null check(quantity>0),publisher text references publishers,
 unit_cost bigint,expected_at timestamptz not null,needed_by timestamptz not null,
 evidence jsonb not null,
 maker text not null references users, reason text not null, created timestamptz not null default now(),
 check(expected_at<=needed_by),
 check((kind='PURCHASE' and unit_cost is not null and unit_cost>0 and publisher is not null)
 or (kind='TRANSFER' and unit_cost is null and publisher is null))
);
create table requisition_events(
 requisition uuid references requisitions,version int check(version between 1 and 3),
 state text not null check(state in ('SUBMITTED','APPROVED','REJECTED','CANCELLED','SUPERSEDED','CONVERTED')),
 actor text not null references users, reason text not null,posted timestamptz not null default clock_timestamp(),
 purchase_id uuid unique references procurement, shipment_id uuid unique references consignments,
 primary key(requisition,version),
 check(num_nonnulls(purchase_id,shipment_id)=case when state='CONVERTED' then 1 else 0 end)
);
create index requisitions_by_draft on requisitions(draft,number desc);
create trigger keep_requisition before update or delete on requisitions for each row execute function immutable_record();
create trigger keep_req_events before update or delete on requisition_events for each row execute function immutable_record();
create view requisition_status as
 select r.*,e.state,e.version,e.actor,e.reason decision,e.purchase_id,e.shipment_id,
 coalesce(p.received,c.received,0) received,coalesce(p.reference,c.reference) document
 from requisitions r join lateral (select * from requisition_events where requisition=r.id order by version desc limit 1) e on true
 left join procurement p on p.id=e.purchase_id left join consignments c on c.id=e.shipment_id;
