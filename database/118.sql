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
 where p.received<p.quantity and p.approver is not null and p.cancelled_at is null;
