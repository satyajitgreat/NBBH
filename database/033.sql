-- Preserve historical single receipts while allowing further distinct parcels.
alter table rejection_receipts drop constraint rejection_receipts_pkey;
alter table rejection_receipts add primary key(case_id,inspection);
create table supplier_disposals(
 proposal uuid primary key references supplier_changes,case_id uuid not null references claim_rejections,
 publisher text not null references publishers,reference text not null,quantity int not null check(quantity>0),
 cost bigint not null check(cost>0),recorded timestamptz not null default clock_timestamp(),
 unique(publisher,reference)
);
create index disposal_claim on supplier_disposals(case_id);
create trigger preserve_disposal before update or delete on supplier_disposals for each row execute function immutable_record();

create view refused_totals as
 select j.case_id,coalesce(r.units,0) returned,coalesce(d.units,0) disposed,
 j.quantity-coalesce(r.units,0)-coalesce(d.units,0) outstanding,
 coalesce(r.n,0)+coalesce(d.n,0) changes,r.last_receipt,r.parcels,d.certificates
 from claim_rejections j
 left join lateral (
  select sum(i.quantity)::int units,count(*)::int n,
   (array_agg(i.reference order by rr.received desc,i.id))[1] last_receipt,
   jsonb_agg(jsonb_build_object('reference',i.reference,'quantity',i.quantity) order by rr.received,i.id) parcels
  from rejection_receipts rr join inspection_cases i on i.id=rr.inspection where rr.case_id=j.case_id
 ) r on true
 left join lateral (
  select sum(quantity)::int units,count(*)::int n,
   jsonb_agg(jsonb_build_object('reference',reference,'quantity',quantity) order by recorded,proposal) certificates
  from supplier_disposals where case_id=j.case_id
 ) d on true;

create or replace view inspection_status as
select c.*,d.outcome,d.reviewer,d.reason decision,d.purchase_line,coalesce(h.reference,p.reference) purchase_reference,p.publisher,
 s.reference dispatch_reference,s.sender,k.reference credit_reference,k.verified_by,k.amount,
 case when f.outstanding=0 then case when f.disposed=0 then 'RETURN_RECEIVED' when f.returned=0 then 'DISPOSED' else 'RETURN_SETTLED' end when j.case_id is not null then 'RETURN_DUE' when k.credited=c.quantity then 'CREDITED' when s.case_id is not null then 'DISPATCHED'
      when d.outcome='RETURN' then 'RETURN_APPROVED' when d.outcome='RESTOCK' then 'RESTOCKED'
      when d.outcome='WRITE_OFF' then 'WRITTEN_OFF' else 'INSPECTION' end state,
 case when s.case_id is not null then 3+k.notes+(j.case_id is not null)::int+coalesce(f.changes,0) when d.case_id is not null then 2 else 1 end version,
 coalesce(k.credited,0) credited,k.history,j.quantity rejected,j.reference rejection_reference,f.last_receipt return_receipt,coalesce(f.returned,0) returned,coalesce(f.disposed,0) disposed,coalesce(f.outstanding,0) outstanding,f.parcels,f.certificates
from inspection_cases c left join inspection_decisions d on d.case_id=c.id
left join procurement p on p.id=d.purchase_line left join procurement h on h.id=p.parent_id
left join publisher_dispatches s on s.case_id=c.id
left join claim_rejections j on j.case_id=c.id left join refused_totals f on f.case_id=c.id
left join lateral (select count(*)::int notes,sum(coalesce(units,c.quantity))::int credited,sum(amount)::bigint amount,
 (array_agg(reference order by seq desc))[1] reference,(array_agg(verified_by order by seq desc))[1] verified_by,
 jsonb_agg(jsonb_build_object('reference',reference,'units',coalesce(units,c.quantity),'amountPaise',amount,'verifiedBy',verified_by,'reason',reason) order by seq) history
 from publisher_credits where case_id=c.id) k on true;



