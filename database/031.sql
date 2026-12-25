-- Keep the valuation basis independent of the supplier's negotiated price.
alter table procurement add column valuation_cost bigint check(valuation_cost>0);
update procurement set valuation_cost=unit_cost;
alter table procurement alter column valuation_cost set not null;
create table claim_rejections(
 case_id uuid primary key references publisher_dispatches, proposal uuid unique not null references supplier_changes,
 publisher text not null references publishers, reference text not null, quantity int not null check(quantity>0),
 unique(publisher,reference)
);
alter table inspection_cases drop constraint inspection_cases_origin_check;
alter table inspection_cases add constraint inspection_cases_origin_check check(origin in ('LOOSE','CUSTOMER_RETURN','PUBLISHER_RETURN'));
create table rejection_receipts(
 case_id uuid primary key references claim_rejections, inspection uuid unique not null references inspection_cases,
 received timestamptz not null default clock_timestamp()
);
create trigger keep_rejection before update or delete on claim_rejections for each row execute function immutable_record();
create trigger keep_rejection_receipt before update or delete on rejection_receipts for each row execute function immutable_record();

create or replace view inspection_status as
select c.*,d.outcome,d.reviewer,d.reason decision,d.purchase_line,coalesce(h.reference,p.reference) purchase_reference,p.publisher,
 s.reference dispatch_reference,s.sender,k.reference credit_reference,k.verified_by,k.amount,
 case when rr.case_id is not null then 'RETURN_RECEIVED' when j.case_id is not null then 'RETURN_DUE' when k.credited=c.quantity then 'CREDITED' when s.case_id is not null then 'DISPATCHED'
      when d.outcome='RETURN' then 'RETURN_APPROVED' when d.outcome='RESTOCK' then 'RESTOCKED'
      when d.outcome='WRITE_OFF' then 'WRITTEN_OFF' else 'INSPECTION' end state,
 case when s.case_id is not null then 3+k.notes+(j.case_id is not null)::int+(rr.case_id is not null)::int when d.case_id is not null then 2 else 1 end version,
 coalesce(k.credited,0) credited,k.history,j.quantity rejected,j.reference rejection_reference,ret.reference return_receipt
from inspection_cases c left join inspection_decisions d on d.case_id=c.id
left join procurement p on p.id=d.purchase_line left join procurement h on h.id=p.parent_id
left join publisher_dispatches s on s.case_id=c.id
left join claim_rejections j on j.case_id=c.id left join rejection_receipts rr on rr.case_id=c.id left join inspection_cases ret on ret.id=rr.inspection
left join lateral (select count(*)::int notes,sum(coalesce(units,c.quantity))::int credited,sum(amount)::bigint amount,
 (array_agg(reference order by seq desc))[1] reference,(array_agg(verified_by order by seq desc))[1] verified_by,
 jsonb_agg(jsonb_build_object('reference',reference,'units',coalesce(units,c.quantity),'amountPaise',amount,'verifiedBy',verified_by,'reason',reason) order by seq) history
 from publisher_credits where case_id=c.id) k on true;


