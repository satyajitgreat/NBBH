-- Unaccepted inbound pieces start outside inventory. Retain original reports,
-- each follow-up and the independent review even if a proposal is declined.
create table dock_issue_proposals(
 id uuid primary key,
 carton uuid not null references dock_checks(carton),
 line_no int not null check(line_no between 1 and 100),
 quantity int not null check(quantity between 1 and 100000),
 action text not null check(action in ('CARRIER_RETURN','PUBLISHER_RETURN','RECOUNT')),
 sku text references products,
 reference text not null,
 reason text not null,
 actor text not null references users,
 created timestamptz not null default clock_timestamp(),
 check((action='RECOUNT')=(sku is not null))
);
create index dock_issue_line on dock_issue_proposals(carton,line_no);
create table dock_issue_reviews(
 proposal uuid primary key references dock_issue_proposals,
 reviewer text not null references users,
 approved boolean not null,
 reason text not null,
 receipt text unique references receiving_notes(reference),
 decided timestamptz not null default clock_timestamp(),
 check(approved or receipt is null)
);
create trigger protect_dock_issue before update or delete on dock_issue_proposals for each row execute function immutable_record();
create trigger protect_dock_review before update or delete on dock_issue_reviews for each row execute function immutable_record();

create view dock_issue_lines as
select x.carton,exception.ordinal::int line_no,p.destination loc,p.id purchase_id,
 p.reference purchase_ref,p.publisher,l.carrier,l.lr,c.ordinal,x.actor reported_by,x.checked_at,
 exception.item->>'description' description,(exception.item->>'quantity')::int quantity,
 (exception.item->>'quantity')::int-r.resolved remaining,r.resolved,r.recounted,r.pending,r.version,r.history
from dock_checks x join dock_cartons c on c.id=x.carton join dock_loads l on l.id=c.load_id
join procurement p on p.id=l.purchase_id
cross join lateral jsonb_array_elements(x.exceptions) with ordinality exception(item,ordinal)
cross join lateral (
 select coalesce(sum(a.quantity) filter(where d.approved),0)::int resolved,
    coalesce(sum(a.quantity) filter(where d.approved and a.action='RECOUNT'),0)::int recounted,
    count(*) filter(where d.proposal is null)::int pending,
    (1+count(*)+count(d.proposal))::int version,
    coalesce(json_agg(json_build_object('id',a.id,'action',a.action,'quantity',a.quantity,'skuId',a.sku,
      'reference',a.reference,'reason',a.reason,'actor',a.actor,'created',a.created,
      'reviewer',d.reviewer,'approved',d.approved,'decision',d.reason,'decided',d.decided,'receipt',d.receipt)
      order by a.created desc,a.id),'[]'::json) history
 from dock_issue_proposals a left join dock_issue_reviews d on d.proposal=a.id
 where a.carton=x.carton and a.line_no=exception.ordinal
) r;
