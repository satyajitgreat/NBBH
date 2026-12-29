-- Attribute a handover to its selling site, including movement out of sealed
-- bins. A broken bag can put excluded copies back into loose stock under the
-- same source, so sum the signed moves once per SKU across its distinct bins.
create or replace view delivery_evidence as
 with expected as (
   select i.id invoice,i.loc,i.id::text source,l->>'skuId' sku,
     sum((l->>'quantity')::int) filter(where l->>'disposition'='HAND_OVER')::int units,
     array_prepend(i.loc,array_agg(distinct i.loc||'#'||(g->>'bagId'))
       filter(where g->>'bagId' is not null)) bins
   from invoices i cross join lateral jsonb_array_elements(i.items) g
     cross join lateral jsonb_array_elements(g->'items') l
   where i.items->0 ? 'items' and not exists(select from pos_pickups where invoice=i.id)
   group by i.id,l->>'skuId'
   having bool_or(l->>'disposition'='HAND_OVER')
   union all
   select r.invoice,i.loc,x.source,r.sku,sum(l.units)::int,array_agg(distinct r.loc)
   from pos_releases x join pos_release_lines l using(invoice,version)
     join pos_reservations r using(invoice,line_no) join invoices i on i.id=r.invoice
   where x.issued_at<=profit_cutoff() group by r.invoice,i.loc,x.source,r.sku
 )
 select e.invoice,e.loc,e.source,e.sku,e.units,coalesce(-m.units,0)::int moved,
   coalesce(c.units,0)::int recorded,coalesce(c.value,0) documented
 from expected e
 left join lateral (
   select sum(units) units from moves
   where loc=any(e.bins) and sku=e.sku and source=e.source and at<=profit_cutoff()
 ) m on true
 left join lateral (
   select sum(h.units) units,sum(h.units*h.unit_cost) value from cost_history h
   where h.invoice=e.invoice and h.source=e.source and h.sku=e.sku and h.at<=profit_cutoff()
 ) c on true
 where exists(select from journal j where j.loc=e.loc and j.source=e.source and j.credit='Sales' and j.at<=profit_cutoff());
