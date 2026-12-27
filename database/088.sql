-- Correct imported balances prospectively. Preserve the signed opening and
-- each original payment. Never rewrite an existing period or bank statement.
create table opening_revisions(
 reference text primary key,batch uuid not null references control_reviews,
 item text not null references opening_items,revision int not null check(revision>0),
 amount bigint not null check(amount>=0),delta bigint not null check(delta<>0),
 recorded timestamptz not null default clock_timestamp(),unique(item,revision)
);
create table opening_payment_voids(
 reference text primary key,batch uuid not null references control_reviews,
 payment text unique not null references opening_payments,
 original bigint unique not null references journal,
 adjustment bigint unique not null references journal,recorded timestamptz not null default clock_timestamp()
);
create trigger preserve_opening_revision before update or delete on opening_revisions for each row execute function immutable_record();
create trigger preserve_opening_void before update or delete on opening_payment_voids for each row execute function immutable_record();

create or replace view opening_due as
 select i.reference,i.batch,i.kind,i.code,i.loc,i.quantity,coalesce(r.amount,i.amount) amount,
 coalesce(r.amount,i.amount)-coalesce((select sum(p.amount) from opening_payments p
 where p.item=i.reference and not exists(select from opening_payment_voids v where v.payment=p.reference)),0) balance,
 coalesce(r.revision,0) revision,i.amount initial
 from opening_items i left join lateral(select * from opening_revisions a where a.item=i.reference order by revision desc limit 1) r on true
 where i.kind in ('AR','AP');
create view opening_settlements as
 select p.*,j.id journal_id,v.reference cancellation,exists(select from live_bank_claims c where c.journal_id=j.id) matched
 from opening_payments p join opening_items i on i.reference=p.item
 join journal j on j.source='OPENPAY:'||p.reference and j.amount=p.amount and j.loc=i.loc
 and j.debit=case i.kind when 'AR' then 'Bank' else 'Payable' end and j.credit=case i.kind when 'AR' then 'Receivable' else 'Bank' end
 left join opening_payment_voids v on v.payment=p.reference;
-- A voided data-entry error and its equal correction are not two bank movements.
create or replace view mapped_book as select j.*,r.account,r.rail from bank_book j left join current_routes r on r.journal_id=j.id
 where not exists(select from bank_fees f where f.journal_id=j.id)
 and not exists(select from bank_reversals f where f.adjustment=j.id)
 and not exists(select from bank_change_reviews f where f.adjustment=j.id)
 and not exists(select from deposit_changes c where c.approved is not false and c.journal_id=j.id)
 and not exists(select from deposit_decisions d where d.adjustment=j.id)
 and not exists(select from opening_payment_voids v where j.id in (v.original,v.adjustment))
 and not exists(select from commission_changes c left join commission_decisions d on d.request=c.id
 where c.kind in ('CORRECTION','RECEIPT') and (c.original=j.id or d.entry=j.id) and d.approved is not false);

-- Expose the imported bank reference to statement matching.
create or replace view bank_book as
 select j.id,j.source,j.amount,(j.at at time zone 'Asia/Kolkata')::date::text booked,
 case when j.debit='Bank' then 'IN' else 'OUT' end direction,
 upper(coalesce(rev.reference,d.reference,c.reference,s.reference,f.reference,v.reference,card.reference,p.proof,ca.proof,op.reference,j.source)) reference,
 upper(coalesce(orig.reference,prior.reference)) reversal_of
 from journal j left join collection_reviews cr on cr.journal_id=j.id left join collection_reversals rev on rev.id=cr.request left join collections orig on orig.id=rev.collection left join commission_decisions cd on j.id=cd.replacement or j.id=cd.entry
 left join commission_changes ca on ca.id=cd.request left join commission_results p on p.journal_id=j.id
 left join opening_payments op on 'OPENPAY:'||op.reference=j.source
 left join customer_documents d on d.id::text=j.source
 left join collections c on c.id::text=j.source
 left join supplier_entries s on 'SUPPLIER:'||s.id=j.source
 left join refund_results f on f.action_id::text=j.source and f.paid
 left join customer_reversals v on v.id::text=j.source
 left join customer_documents prior on prior.id=v.document_id
 left join invoices i on i.id::text=j.source
 left join receipts r on r.intent=i.intent
 left join receipt_tenders card on card.receipt=r.id and card.kind='CARD'
 where (j.debit='Bank' or j.credit='Bank') and not exists(select from treasury_openings t where 'OPENFUND:'||t.reference=j.source);
