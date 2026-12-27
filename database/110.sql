-- A payment covers the invoice list verified for that entry. A subsequent
-- split bill on the same order must not rewrite its bank matching evidence.
create table supplier_payment_documents(
 entry_id uuid primary key references supplier_entries,
 invoice text not null check(length(invoice)>0),
 source text not null check(source in ('PROPOSAL','REVIEW','MIGRATION')),
 captured timestamptz not null default clock_timestamp()
);
create trigger protect_payment_documents before update or delete on supplier_payment_documents
 for each row execute function immutable_record();

-- Keep a reviewed historic list only if it agrees with the ERP's own split
-- documents through the review time. Never infer a match from bank text alone.
with prior as (
 select e.id,b.invoice current_list,r.reviewed,d.invoice reviewed_list,
   coalesce(p.invoice,(
     select string_agg(i.reference,', ' order by i.created) from current_splits i
       join split_matches m on m.invoice_id=i.id
       where i.purchase_id=p.id and m.matched<=r.reviewed
   )) historical
 from supplier_entries e join procurement p on p.id=e.purchase_id
 join purchase_balances b on b.id=p.id
 left join supplier_bank_reviews r on r.entry_id=e.id and r.decision='MATCH'
 left join supplier_debits d on d.id=r.debit_id
 where e.kind='PAYMENT'
)
insert into supplier_payment_documents(entry_id,invoice,source)
 select id,case when reviewed_list=historical then historical else current_list end,
   case when reviewed_list=historical then 'REVIEW' else 'MIGRATION' end from prior;

create function save_payment_documents() returns trigger language plpgsql as $$
begin
 insert into supplier_payment_documents(entry_id,invoice,source)
   select new.id,invoice,'PROPOSAL' from purchase_balances where id=new.purchase_id;
 if not found then raise exception 'No matched invoice for payment'; end if;
 return new;
end $$;
create trigger snapshot_invoice after insert on supplier_entries
 for each row when (new.kind='PAYMENT') execute function save_payment_documents();

create or replace view supplier_bank_status as
select d.id,d.statement_id,s.reference statement_ref,s.importer,s.imported,d.value_date,
 d.reference,d.publisher,d.invoice,d.amount,e.id candidate_id,e.amount posted_amount,
 e.publisher ledger_publisher,e.proposer,e.kind,b.invoice ledger_invoice,
 a.reviewer approver,j.at posted_at,j.id journal_id,
 r.reviewer,r.reviewed,r.reason,r.entry_id,
 case
   when r.decision='VOID' then 'VOID'
   when e.id is null then 'NO_ENTRY'
   when e.kind='ALLOCATE' then 'NOT_BANK'
   when a.approved is null then 'PENDING'
   when not a.approved then 'DECLINED'
   when e.publisher<>d.publisher then 'PUBLISHER_MISMATCH'
   when e.amount<>d.amount then 'AMOUNT_MISMATCH'
   when (e.kind='ADVANCE' and d.invoice is not null) or
     (e.kind='PAYMENT' and (d.invoice is null or d.invoice is distinct from b.invoice)) then 'INVOICE_MISMATCH'
   when j.id is null or j.amount<>d.amount or j.loc is distinct from e.loc then 'JOURNAL_MISMATCH'
   when r.entry_id is null then 'READY'
   when r.entry_id<>e.id or r.reviewer in (s.importer,e.proposer) then 'REVIEW_MISMATCH'
   else 'MATCHED'
 end state,b.source document_source
from supplier_debits d join supplier_statements s on s.id=d.statement_id
left join supplier_bank_reviews r on r.debit_id=d.id
left join supplier_entries e on e.reference=d.reference
left join supplier_decisions a on a.entry=e.id
left join supplier_payment_documents b on b.entry_id=e.id
left join journal j on j.source='SUPPLIER:'||e.id and j.credit='Bank'
 and j.debit=case when e.kind='ADVANCE' then 'SupplierAdvances' else 'Payable' end;
