create table treasury_openings(
 reference text primary key,batch uuid not null references control_reviews,loc text not null,
 kind text not null check(kind in ('CASH','BANK')),code text not null,revision int not null check(revision>0),
 amount bigint not null check(amount>=0),delta bigint not null check(delta<>0),
 unique(kind,code,revision),unique(batch,kind,code)
);
create trigger retain_treasury before update or delete on treasury_openings for each row execute function immutable_record();
create view current_treasury_openings as select distinct on(kind,code) * from treasury_openings order by kind,code,revision desc;
-- An opening amount is a carried balance and has no statement movement to match.
create or replace view bank_book as
 select j.id,j.source,j.amount,(j.at at time zone 'Asia/Kolkata')::date::text booked,
 case when j.debit='Bank' then 'IN' else 'OUT' end direction,
 upper(coalesce(rev.reference,d.reference,c.reference,s.reference,f.reference,v.reference,card.reference,p.proof,ca.proof,j.source)) reference,
 upper(coalesce(orig.reference,prior.reference)) reversal_of
 from journal j left join collection_reviews cr on cr.journal_id=j.id left join collection_reversals rev on rev.id=cr.request left join collections orig on orig.id=rev.collection left join commission_decisions cd on j.id=cd.replacement or j.id=cd.entry
 left join commission_changes ca on ca.id=cd.request left join commission_results p on p.journal_id=j.id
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
