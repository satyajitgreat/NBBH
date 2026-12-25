-- Bind review to an immutable proposal and the source version.
create table supplier_changes(
 id uuid primary key, purchase_id uuid references procurement, case_id uuid references inspection_cases,
 split_id uuid references split_invoices, source_version int not null, snapshot jsonb not null,
 proposer text not null references users, created timestamptz not null default clock_timestamp(),
 check((purchase_id is null)<>(case_id is null)),check(split_id is null or purchase_id is not null)
);
create table supplier_change_reviews(
 request_id uuid primary key references supplier_changes, reviewer text not null references users,
 approved boolean not null, reason text not null, decided timestamptz not null default clock_timestamp()
);
create trigger preserve_change before update or delete on supplier_changes for each row execute function immutable_record();
create trigger preserve_change_review before update or delete on supplier_change_reviews for each row execute function immutable_record();
create index changes_by_order on supplier_changes(purchase_id);
create index changes_by_split on supplier_changes(split_id);
create view current_splits as select s.* from split_invoices s where not exists(
 select from supplier_changes c join supplier_change_reviews r on r.request_id=c.id where c.split_id=s.id and r.approved);
alter table procurement add column invoice_generation int not null default 0;
alter table publisher_credits add column adjustment uuid unique references supplier_changes;

create or replace view purchase_balances as
 with totals as (
 select coalesce(parent_id,id) id,sum(unit_cost*quantity)::bigint billed,null::text documents from procurement p
 where matched_at is not null and not exists(select from current_splits where purchase_id=coalesce(p.parent_id,p.id)) group by 1
 union all
 select purchase_id,sum(amount)::bigint,string_agg(reference,', ' order by created) from current_splits
 join split_matches on invoice_id=id group by purchase_id),
 credits as (
 select coalesce(p.parent_id,p.id) id,sum(s.amount)::bigint credited from inspection_status s
 join procurement p on p.id=s.purchase_line where s.amount is not null group by 1),
 payments as (
 select purchase_id id,sum(amount)::bigint paid from posted_supplier_entries where purchase_id is not null group by 1)
 select h.id,h.reference,h.publisher,coalesce(h.invoice,t.documents) invoice,h.destination,h.creator,h.approver,t.billed,
 coalesce(c.credited,0) credited,coalesce(m.paid,0) paid,t.billed-coalesce(c.credited,0)-coalesce(m.paid,0) balance
 from procurement h join totals t on t.id=h.id left join credits c on c.id=h.id left join payments m on m.id=h.id;

