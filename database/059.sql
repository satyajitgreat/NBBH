-- Null preserves publisher-direct routing on all existing routed invoices.
alter table trade add column stock_from text check(stock_from is null or (stock_from in ('warehouse','shop') and channel='ROUTED'));
create or replace view credit_picks as
 select l.request_id,l.sku,l.remaining,
 l.remaining-((x->>'quantity')::int-coalesce(a.n,0)) available,
 (x->>'quantity')::int-coalesce(a.n,0) unallocated,
 coalesce(s.units-s.held,0) free
 from credit_remaining l join work_requests w on w.id=l.request_id
 join lateral jsonb_array_elements(w.detail->'lines') x on x->>'skuId'=l.sku
 left join lateral (select sum(quantity)::int n from credit_allocations
 where request_id=l.request_id and sku=l.sku) a on true
 left join stock s on s.loc=coalesce(w.detail->>'stockFrom','shop') and s.sku=l.sku
 where w.detail->>'channel'<>'ROUTED' or w.detail->>'stockFrom' is not null;
create or replace view return_capacity as
 select l.trade_id "invoiceId",l.sku "skuId",l.quantity-coalesce((
 select sum((x->>'quantity')::int)::int from customer_action_status a cross join lateral jsonb_array_elements(a.lines) x
 where a.invoice_id=l.trade_id and a.state='POSTED' and x->>'skuId'=l.sku),0) units,
 (l.quantity*l.unit_paise-coalesce((select sum(n.amount) from customer_note_lines n
 join customer_balances d on d.id=n.document_id where d.state='POSTED' and d.invoice_id=l.trade_id and n.sku=l.sku),0))::bigint "netPaise",
 l.cost_paise cost
 from trade_lines l join trade t on t.id=l.trade_id where t.confirmed_by is not null and (t.channel<>'ROUTED' or t.stock_from is not null);

create table route_disputes(
 id uuid primary key,invoice uuid not null references trade,reference text unique not null,
 maker text not null references users,reason text not null,proof text not null,created timestamptz not null default clock_timestamp()
);
create table route_resolutions(
 dispute uuid primary key references route_disputes,reviewer text not null references users,
 reason text not null,proof text not null,reviewed timestamptz not null default clock_timestamp()
);
create trigger preserve_dispute before update or delete on route_disputes for each row execute function immutable_record();
create trigger preserve_resolution before update or delete on route_resolutions for each row execute function immutable_record();
create view disputed_routes as select d.* from route_disputes d where not exists(select from route_resolutions v where v.dispute=d.id);
alter table collections drop constraint collections_kind_check,
 add column publisher text references publishers,
 add column agreement text,
 add constraint settlement_method check(
 (kind='SETOFF' and publisher is not null and agreement is not null and length(trim(agreement))>0)
 or (kind in ('BANK','REMIT','COLLECT') and publisher is null and agreement is null));

-- A zero quantity is a permanently cancelled, never received order line.
alter table procurement drop constraint procurement_quantity_check;
alter table procurement add column cancelled_quantity int;
alter table procurement add constraint purchase_line_state check(
 (quantity>0 and cancelled_quantity is null) or
 (quantity=0 and cancelled_quantity is not null and cancelled_quantity>0 and received=0 and invoiced is null));
create function retain_cancelled_line() returns trigger language plpgsql as $$
begin
 if old.cancelled_quantity is not null and (old.quantity,old.cancelled_quantity) is distinct from (new.quantity,new.cancelled_quantity)
 then raise exception 'Cancelled line cannot be restored'; end if;
 return new;
end$$;
create trigger keep_cancelled_line before update on procurement for each row execute function retain_cancelled_line();

create table collection_declines(
 collection uuid primary key references collections,reviewer text not null references users,reason text not null,at timestamptz not null default clock_timestamp()
);
create table collection_reversals(
 id uuid primary key,collection uuid not null references collections,reference text unique not null,proof text not null,
 amount bigint not null check(amount>0),maker text not null references users,reason text not null,created timestamptz not null default clock_timestamp()
);
create index reversal_collection on collection_reversals(collection);
create table collection_reviews(
 request uuid primary key references collection_reversals,approved boolean not null,reviewer text not null references users,
 reason text not null,posted timestamptz not null default clock_timestamp(),journal_id bigint unique references journal,
 check(approved=(journal_id is not null))
);
create trigger retain_declines before update or delete on collection_declines for each row execute function immutable_record();
create trigger retain_reversals before update or delete on collection_reversals for each row execute function immutable_record();
create trigger retain_collection_reviews before update or delete on collection_reviews for each row execute function immutable_record();
create view collection_events as
 select c.id,c.trade_id,c.kind,c.amount,c.reference,c.proof,c.creator,c.verifier,coalesce(j.at,c.at) at
 from collections c left join journal j on j.source=c.id::text where c.verifier is not null
 union all select r.id,c.trade_id,c.kind,-r.amount,r.reference,r.proof,r.maker,v.reviewer,j.at
 from collection_reversals r join collections c on c.id=r.collection join collection_reviews v on v.request=r.id and v.approved
 join journal j on j.id=v.journal_id;
create trigger claim_agent_reference before insert on collections for each row
 when(new.kind in ('SETOFF','COLLECT','REMIT')) execute function claim_customer_bank_ref();
insert into customer_bank_refs select distinct upper(reference) from collections where kind<>'BANK' and reference is not null on conflict do nothing;
create or replace view exposure as
 select t.id,t.reference,t.debtor,t.channel,t.sku,t.quantity,t.invoice,t.cost,t.due_date,t.version,t.proof,t.authority,t.created_by,t.confirmed_by,
 t.invoice-coalesce(sum(c.amount) filter(where c.kind in ('COLLECT','BANK')),0)
 -coalesce((select sum(s.amount) from posted_splits s where s.trade_id=t.id),0) outstanding,
 coalesce(sum(case c.kind when 'COLLECT' then c.amount when 'REMIT' then -c.amount when 'SETOFF' then -c.amount else 0 end),0) custody,
 coalesce(sum(c.amount) filter(where c.kind='REMIT'),0) remitted,
 coalesce(sum(c.amount) filter(where c.kind='SETOFF'),0) offset_amount from trade t left join collection_events c
 on c.trade_id=t.id and c.verifier is not null group by t.id;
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
 where j.debit='Bank' or j.credit='Bank';

