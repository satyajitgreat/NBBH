-- One receipt per publisher parcel. Keep custody until a second person accepts
-- the books or the warehouse sends a failed parcel back to the publisher.
create table publisher_replacements (
 id uuid primary key, case_id uuid not null references publisher_dispatches,
 publisher text not null references publishers, reference text not null,
 quantity int not null check(quantity>0), barcode text not null,
 receiver text not null references users, reason text not null,
 received timestamptz not null default clock_timestamp(), unique(publisher,reference)
);
create index publisher_replacements_case on publisher_replacements(case_id);
create table replacement_reviews (
 receipt uuid primary key references publisher_replacements,
 reviewer text not null references users, approved boolean not null,
 reason text not null, reviewed timestamptz not null default clock_timestamp()
);
create table replacement_resends (
 receipt uuid primary key references replacement_reviews,
 reference text unique not null, sender text not null references users,
 sent timestamptz not null default clock_timestamp()
);
do $$declare t text;begin
 foreach t in array array['publisher_replacements','replacement_reviews','replacement_resends']
 loop execute format('create trigger retain_evidence before update or delete on %I for each row execute function immutable_record()',t);end loop;
end$$;

create view replacement_totals as
 select r.case_id,
 coalesce(sum(r.quantity) filter(where v.approved),0)::int replaced,
 coalesce(sum(r.quantity) filter(where v.approved is not true and s.receipt is null),0)::int checking,
 bool_or(v.approved=false and s.receipt is null) failed,
 (count(*)+count(v.receipt)+count(s.receipt))::int changes,
 jsonb_agg(jsonb_build_object(
   'id',r.id,'reference',r.reference,'quantity',r.quantity,'receiver',r.receiver,'received',r.received,
   'reason',r.reason,'barcode',r.barcode,'reviewer',v.reviewer,'approved',v.approved,'decision',v.reason,
   'reviewed',v.reviewed,'redispatch',s.reference,'sender',s.sender,'sent',s.sent
 ) order by r.received,r.id) replacements
 from publisher_replacements r left join replacement_reviews v on v.receipt=r.id
 left join replacement_resends s on s.receipt=r.id group by r.case_id;

create or replace view inspection_status as
select c.*,d.outcome,d.reviewer,d.reason decision,d.purchase_line,coalesce(h.reference,p.reference) purchase_reference,p.publisher,
 s.reference dispatch_reference,s.sender,k.reference credit_reference,k.verified_by,k.amount,
 case when x.checking>0 then case when x.failed then 'REPLACEMENT_REJECTED' else 'REPLACEMENT_REVIEW' end
      when x.replaced=c.quantity then 'REPLACED'
      when x.replaced>0 and x.replaced+coalesce(k.credited,0)=c.quantity then 'SETTLED'
      when f.outstanding=0 then case when f.disposed=0 then 'RETURN_RECEIVED' when f.returned=0 then 'DISPOSED' else 'RETURN_SETTLED' end when j.case_id is not null then 'RETURN_DUE' when k.credited=c.quantity then 'CREDITED' when s.case_id is not null then 'DISPATCHED'
      when d.outcome='RETURN' then 'RETURN_APPROVED' when d.outcome='RESTOCK' then 'RESTOCKED'
      when d.outcome='WRITE_OFF' then 'WRITTEN_OFF' else 'INSPECTION' end state,
 case when s.case_id is not null then 3+k.notes+coalesce(x.changes,0)+(j.case_id is not null)::int+coalesce(f.changes,0) when d.case_id is not null then 2 else 1 end version,
 coalesce(k.credited,0) credited,k.history,j.quantity rejected,j.reference rejection_reference,f.last_receipt return_receipt,coalesce(f.returned,0) returned,coalesce(f.disposed,0) disposed,coalesce(f.outstanding,0) outstanding,f.parcels,f.certificates,
 coalesce(x.replaced,0) replaced,coalesce(x.checking,0) checking,coalesce(x.replacements,'[]'::jsonb) replacements
from inspection_cases c left join inspection_decisions d on d.case_id=c.id
left join procurement p on p.id=d.purchase_line left join procurement h on h.id=p.parent_id
left join publisher_dispatches s on s.case_id=c.id
left join replacement_totals x on x.case_id=c.id
left join claim_rejections j on j.case_id=c.id left join refused_totals f on f.case_id=c.id
left join lateral (select count(*)::int notes,sum(coalesce(units,c.quantity))::int credited,sum(amount)::bigint amount,
 (array_agg(reference order by seq desc))[1] reference,(array_agg(verified_by order by seq desc))[1] verified_by,
 jsonb_agg(jsonb_build_object('reference',reference,'units',coalesce(units,c.quantity),'amountPaise',amount,'verifiedBy',verified_by,'reason',reason) order by seq) history
 from publisher_credits where case_id=c.id) k on true;
