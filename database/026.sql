-- One invoice namespace for whole-order and split documents, including upgrades.
create table supplier_invoice_numbers(
 publisher text references publishers, fiscal_year int, reference text,
 primary key(publisher,fiscal_year,reference)
);
insert into supplier_invoice_numbers select publisher,fiscal_year,invoice from procurement where invoice is not null;
create table split_invoices(
 id uuid primary key, purchase_id uuid not null references procurement, reference text not null,
 invoice_date date not null, lines jsonb not null, amount bigint not null check(amount>0),
 author text not null references users, created timestamptz not null default clock_timestamp()
);
create index split_order on split_invoices(purchase_id,created);
create table split_matches(invoice_id uuid primary key references split_invoices, matched timestamptz not null default now());
create trigger retain_split before update or delete on split_invoices for each row execute function immutable_record();
create trigger retain_split_match before update or delete on split_matches for each row execute function immutable_record();
create trigger retain_invoice_number before update or delete on supplier_invoice_numbers for each row execute function immutable_record();
create function reserve_invoice_number() returns trigger language plpgsql as $$
begin
 if tg_table_name='procurement' then
   if new.invoice is not null and old.invoice is null then
     insert into supplier_invoice_numbers values(new.publisher,new.fiscal_year,new.invoice);
   end if;
 else
   insert into supplier_invoice_numbers select publisher,extract(year from new.invoice_date-interval '3 months'),new.reference
     from procurement where id=new.purchase_id;
 end if;
 return new;
end$$;
create trigger register_whole before update of invoice on procurement for each row execute function reserve_invoice_number();
create trigger register_split before insert on split_invoices for each row execute function reserve_invoice_number();

-- Old credit notes cover the full case. New notes identify the credited units.
alter table publisher_credits drop constraint publisher_credits_pkey;
alter table publisher_credits add column seq int not null default 1 check(seq>0),
 add column units int check(units>0),add primary key(case_id,seq);
create or replace view inspection_status as
select c.*,d.outcome,d.reviewer,d.reason decision,d.purchase_line,coalesce(h.reference,p.reference) purchase_reference,p.publisher,
 s.reference dispatch_reference,s.sender,k.reference credit_reference,k.verified_by,k.amount,
 case when k.credited=c.quantity then 'CREDITED' when s.case_id is not null then 'DISPATCHED'
      when d.outcome='RETURN' then 'RETURN_APPROVED' when d.outcome='RESTOCK' then 'RESTOCKED'
      when d.outcome='WRITE_OFF' then 'WRITTEN_OFF' else 'INSPECTION' end state,
 case when s.case_id is not null then 3+k.notes when d.case_id is not null then 2 else 1 end version,
 coalesce(k.credited,0) credited,k.history
from inspection_cases c left join inspection_decisions d on d.case_id=c.id
left join procurement p on p.id=d.purchase_line left join procurement h on h.id=p.parent_id
left join publisher_dispatches s on s.case_id=c.id
left join lateral (select count(*)::int notes,sum(coalesce(units,c.quantity))::int credited,sum(amount)::bigint amount,
 (array_agg(reference order by seq desc))[1] reference,(array_agg(verified_by order by seq desc))[1] verified_by,
 jsonb_agg(jsonb_build_object('reference',reference,'units',coalesce(units,c.quantity),'amountPaise',amount,'verifiedBy',verified_by,'reason',reason) order by seq) history
 from publisher_credits where case_id=c.id) k on true;

create or replace view purchase_balances as
 with totals as (
 select coalesce(parent_id,id) id,sum(unit_cost*quantity)::bigint billed,null::text documents from procurement p
 where matched_at is not null and not exists(select from split_invoices where purchase_id=coalesce(p.parent_id,p.id)) group by 1
 union all
 select purchase_id,sum(amount)::bigint,string_agg(reference,', ' order by created) from split_invoices
 join split_matches on invoice_id=id group by purchase_id),
 credits as (
 select coalesce(p.parent_id,p.id) id,sum(s.amount)::bigint credited from inspection_status s
 join procurement p on p.id=s.purchase_line where s.amount is not null group by 1),
 payments as (
 select purchase_id id,sum(amount)::bigint paid from posted_supplier_entries where purchase_id is not null group by 1)
 select h.id,h.reference,h.publisher,coalesce(h.invoice,t.documents) invoice,h.destination,h.creator,h.approver,t.billed,
 coalesce(c.credited,0) credited,coalesce(m.paid,0) paid,t.billed-coalesce(c.credited,0)-coalesce(m.paid,0) balance
 from procurement h join totals t on t.id=h.id left join credits c on c.id=h.id left join payments m on m.id=h.id;
