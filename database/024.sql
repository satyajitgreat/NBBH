-- Manual evidence only. No banking credentials or instructions to transfer funds.
create table supplier_entries(
 id uuid primary key, reference text unique not null, publisher text not null references publishers,
 kind text not null check(kind in ('ADVANCE','PAYMENT','ALLOCATE')),
 purchase_id uuid references procurement, advance_id uuid references supplier_entries,
 amount bigint not null check(amount>0), proposer text not null references users, reason text not null,
 loc text not null, created timestamptz not null default now(),
 check((kind='ADVANCE')=(purchase_id is null)),check((kind='ALLOCATE')=(advance_id is not null))
);
create table supplier_decisions(
 entry uuid primary key references supplier_entries, reviewer text not null references users,
 approved boolean not null, reason text not null, decided timestamptz not null default now()
);
create trigger keep_supplier_entry before update or delete on supplier_entries for each row execute function immutable_record();
create trigger keep_supplier_decision before update or delete on supplier_decisions for each row execute function immutable_record();
create index supplier_payment_order on supplier_entries(purchase_id);
create index supplier_advance_source on supplier_entries(advance_id);
create view posted_supplier_entries as select e.* from supplier_entries e join supplier_decisions d on d.entry=e.id where d.approved;
create view available_advances as select e.id,e.reference,e.publisher,e.amount,
 (e.amount-coalesce((select sum(a.amount) from posted_supplier_entries a where a.advance_id=e.id),0))::bigint balance
 from posted_supplier_entries e where e.kind='ADVANCE';
create view purchase_balances as
 with totals as (
 select coalesce(parent_id,id) id,sum(unit_cost*quantity)::bigint billed from procurement where matched_at is not null group by 1),
 credits as (
 select coalesce(p.parent_id,p.id) id,sum(s.amount)::bigint credited from inspection_status s
 join procurement p on p.id=s.purchase_line where s.state='CREDITED' group by 1),
 payments as (
 select purchase_id id,sum(amount)::bigint paid from posted_supplier_entries where purchase_id is not null group by 1)
 select h.id,h.reference,h.publisher,h.invoice,h.destination,h.creator,h.approver,t.billed,
 coalesce(c.credited,0) credited,coalesce(m.paid,0) paid,t.billed-coalesce(c.credited,0)-coalesce(m.paid,0) balance
 from procurement h join totals t on t.id=h.id left join credits c on c.id=h.id left join payments m on m.id=h.id;
