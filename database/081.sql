create table counter_payment_proofs(
 request uuid primary key references refunds,reference text unique not null,
 cashier text not null references users,recorded timestamptz not null default clock_timestamp()
);
create trigger retain_payment_proof before update or delete on counter_payment_proofs for each row execute function immutable_record();
create view counter_return_status as
select f.id,f.uid,i.loc,f.invoice,r.id receipt,f.sku,f.qty,f.amount::float8 "refundPaise",f.expires,
 x.replacement,p.invoice "replacementInvoice",p.difference::float8 "differencePaise",
 case when p.invoice is not null then 'EXCHANGED' when h.request is not null then 'CONFIRMED'
 when f.approved is not null then 'POSTED' when d.approved=false then 'DECLINED'
 when f.expires<=now() then 'EXPIRED' when d.approved then 'AUTHORIZED' else 'REVIEW' end state,
 h.recorded,h.reference,d.reason decision,f.paying_shift,j.at posted
from refunds f join invoices i on i.id=f.invoice join receipts r on r.intent=i.intent
 left join counter_reviews d on d.request=f.id left join counter_exchanges x on x.request=f.id
 left join counter_replacements p on p.request=f.id left join counter_payment_proofs h on h.request=f.id
 left join journal j on j.source=f.id::text and j.debit='Sales' and j.credit='Cash';
