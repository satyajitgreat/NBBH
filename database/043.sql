-- Normalized INR supplier debits. No banking credentials or payment instructions.
create table supplier_statements(
  id uuid primary key,
  reference text unique not null,
  importer text not null references users,
  imported timestamptz not null default now(),
  reason text not null
);
create table supplier_debits(
  id uuid primary key,
  statement_id uuid not null references supplier_statements,
  value_date date not null,
  reference text not null check(reference=upper(reference)),
  publisher text not null,
  invoice text,
  amount bigint not null check(amount>0),
  unique(statement_id,reference)
);
create index supplier_debit_reference on supplier_debits(reference);
create table supplier_bank_reviews(
  debit_id uuid primary key references supplier_debits,
  entry_id uuid unique references supplier_entries,
  reviewer text not null references users,
  reason text not null,
  reviewed timestamptz not null default now(),
  decision text not null check(decision in ('MATCH','VOID')),
  check((decision='MATCH')=(entry_id is not null))
);
create trigger preserve_statement before update or delete on supplier_statements for each row execute function immutable_record();
create trigger preserve_debit before update or delete on supplier_debits for each row execute function immutable_record();
create trigger preserve_bank_review before update or delete on supplier_bank_reviews for each row execute function immutable_record();

-- Re-read the original posting, including the journal source and debit account.
-- The bank value date and ledger posting date are separate evidence.
create view supplier_bank_status as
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
 end state
from supplier_debits d join supplier_statements s on s.id=d.statement_id
left join supplier_bank_reviews r on r.debit_id=d.id
left join supplier_entries e on e.reference=d.reference
left join supplier_decisions a on a.entry=e.id
left join purchase_balances b on b.id=e.purchase_id
left join journal j on j.source='SUPPLIER:'||e.id and j.credit='Bank'
 and j.debit=case when e.kind='ADVANCE' then 'SupplierAdvances' else 'Payable' end;

create view supplier_bank_control as
with debits as (
  select coalesce(sum(amount) filter(where state<>'VOID'),0)::bigint statement_paise,
    count(*) filter(where state not in ('MATCHED','VOID'))::int open_debits,
    count(*) filter(where state='MATCHED')::int matched,
    count(*) filter(where (reviewer is not null and state not in ('VOID','MATCHED')) or
      (reviewer=importer) or state='JOURNAL_MISMATCH')::int invalid
  from supplier_bank_status
), ledger as (
  select coalesce(sum(j.amount),0)::bigint bank_paise,
    count(*) filter(where m.id is null)::int open_payments
  from journal j left join supplier_entries e on j.source='SUPPLIER:'||e.id
  left join supplier_bank_status m on m.entry_id=e.id and m.state='MATCHED'
  where j.source like 'SUPPLIER:%' and j.credit='Bank'
)
select * from debits cross join ledger;
