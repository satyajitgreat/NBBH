-- Retain carrier updates separately from the original waybill and PO.
create table carrier_updates(
 load_id uuid not null references dock_loads,
 version int not null check(version>=2),
 eta timestamptz not null,
 actor text not null references users,
 reason text not null check(length(trim(reason)) between 3 and 300),
 created timestamptz not null default clock_timestamp(),
 primary key(load_id,version)
);
create trigger protect_carrier_updates before update or delete on carrier_updates
 for each row execute function immutable_record();

create view current_loads as
select l.*,coalesce(u.eta,l.eta) effective_eta,coalesce(u.version,1) eta_version,
 u.actor updated_by,u.reason update_reason,u.created updated_at
from dock_loads l left join lateral (
 select * from carrier_updates where load_id=l.id order by version desc limit 1
) u on true;

-- Cartons have no reliable title-level manifest. Until they are all checked,
-- use the later of the PO date and the latest open LR estimate for the PO.
-- Joining once per PO avoids multiplying incoming copies across cartons.
create or replace view incoming_lines as
 select 'TRANSFER' kind,reference,destination,sku,expected_at,quantity-received remaining
 from consignments where received<quantity
 union all
 select 'PURCHASE',coalesce(h.reference,p.reference),p.destination,p.sku,
   greatest(p.expected_at,l.expected_at),p.quantity-p.received
 from procurement p left join procurement h on h.id=p.parent_id
 left join (
    select d.purchase_id,max(d.effective_eta) expected_at from current_loads d
    where exists(select 1 from dock_cartons c left join dock_checks x on x.carton=c.id
      where c.load_id=d.id and x.carton is null)
    group by d.purchase_id
 ) l on l.purchase_id=coalesce(p.parent_id,p.id)
 where p.received<p.quantity and p.approver is not null;
