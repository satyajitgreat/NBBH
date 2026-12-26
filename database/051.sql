-- School handovers are departures from the school packing station.
-- An onward warehouse transfer is custody history, not another school order.
-- A replacement contributes a new attempt, never another original obligation.
create view physical_control as
with shipments as (
 select count(*)::int attempts,
    (count(*) filter(where parent.shipment is null))::int originals,
    (count(*) filter(where d.transfer_id is not null))::int rejections,
    (count(*) filter(where d.transfer_id is null and a.transfer_id is null))::int "inTransit",
    (count(*) filter(where a.transfer_id is not null))::int acknowledged,
    (count(*) filter(where a.transfer_id is not null and o.matched and i.matched
      and o.seal=i.seal and t.sender=o.actor and a.receiver=i.actor))::int verified,
    (count(*) filter(where a.transfer_id is not null and parent.shipment is not null))::int "replacementsReceived",
    (count(*) filter(where d.transfer_id is not null and r.transfer_id is null))::int "awaitingReturn",
    (count(*) filter(where r.transfer_id is not null and next.shipment is null))::int "awaitingReplacement"
 from sealed_transfers t join bags b on b.id=t.bag
 join recipes p on p.id=b.recipe and t.origin=p.event
 left join delivery_rejections d on d.transfer_id=t.id
 left join delivery_returns r on r.transfer_id=t.id
 left join replacement_dispatches next on next.transfer_id=t.id
 left join replacement_dispatches parent on parent.shipment=t.id
 left join sealed_receipts a on a.transfer_id=t.id
 left join transfer_seal_checks o on o.shipment=t.id and o.stage='SEND'
 left join transfer_seal_checks i on i.shipment=t.id and i.stage='RECEIVE'
), returns as (
 select coalesce(sum(remaining) filter(where pool='quarantine'),0)::float8 quarantined,
    coalesce(sum(remaining) filter(where pool='shortage'),0)::float8 missing,
    coalesce(sum(pending),0)::float8 inspecting,
    (select count(*)::int from return_inspections k join inspection_status c on c.id=k.inspection
      where c.state in ('DISPATCHED','RETURN_APPROVED','RETURN_DUE','REPLACEMENT_REVIEW','REPLACEMENT_REJECTED')) "publisherCases"
 from return_balances
), dock as (
 select count(*)::int cartons,
    (count(*) filter(where x.carton is null))::int unchecked,
    (select count(distinct carton)::int from dock_issue_lines where remaining>0) "openCartons",
    (select coalesce(sum(remaining),0)::float8 from dock_issue_lines) "openCopies",
    (select coalesce(sum(abs(n)),0)::float8 from (
      select sum(case when action='STAGE' then quantity else -quantity end) n
      from sort_log where carton is not null group by carton,sku
    ) unplaced) "toPlace"
 from dock_cartons c left join dock_checks x on x.carton=c.id
)
select *,
  originals=acknowledged+"inTransit"+"awaitingReturn"+"awaitingReplacement"
    and attempts=acknowledged+"inTransit"+rejections as "consistentCounts",
  originals>0 and originals=acknowledged and acknowledged=verified and attempts=acknowledged+rejections
    and "inTransit"=0 and "awaitingReturn"=0 and "awaitingReplacement"=0 as "handoverComplete",
  quarantined=0 and missing=0 and inspecting=0 and "publisherCases"=0 as "returnsClear",
  unchecked=0 and "openCartons"=0 and "toPlace"=0 as "dockClear"
from shipments cross join returns cross join dock;
