-- Null lines preserve already issued single-product leases and pending device commands.
alter table offline_grants add column lines jsonb check(jsonb_typeof(lines)='array');
alter table offline_sales add column quantities jsonb check(jsonb_typeof(quantities)='array');
-- Requests before upgrade were bound to the invoice shift. Preserve immutable evidence.
alter table pickup_refund_requests add column paying_shift uuid references shifts;
create or replace view pending_pickup_refunds as
select r.id,r.invoice,r.version,r.requested_by,r.reason,r.amount,r.requested_at,d.reviewer,
 case when d.approved then 'APPROVED' else 'REVIEW' end as status,
 coalesce(r.paying_shift,i.shift) as paying_shift
from pickup_refund_requests r join invoices i on i.id=r.invoice
left join pickup_refund_decisions d on d.request=r.id
left join pos_cancellations c on c.invoice=r.invoice
where d.approved is not false and c.invoice is null;
create index refund_drawer on pickup_refund_requests(paying_shift);
 
-- Compare physical movements to the allocation and every immutable sale by line index.
create view offline_components as
select g.id,g.loc,g.state,j.ord::int-1 idx,j.x->>'skuId' sku,j.x->>'bagId' bag,
 coalesce((j.x->>'opened')::boolean,false) opened,(j.x->>'quantity')::int units,
 (j.x->>'remaining')::int left_on_device,(j.x->>'pricePaise')::bigint price
from offline_grants g cross join lateral jsonb_array_elements(g.lines) with ordinality j(x,ord);

create view offline_component_errors as
with components as (
 select l.*,coalesce((select sum((s.quantities->>l.idx)::int) from offline_sales s where s.grant_id=l.id),0) sold
 from offline_components l
), expected as (
 select id,loc||coalesce('#'||bag,'') loc,sku,'lease:'||id source,0 units,units held from components
 union all select id,loc||'#'||bag,sku,'unpack:'||id||':'||bag,-units,-units from components where opened
 union all select id,loc,sku,'unpack:'||id||':'||bag,units,units from components where opened
 union all select id,case when opened then loc else loc||coalesce('#'||bag,'') end,sku,'return:'||id,0,-left_on_device
 from components where state='CLOSED' and left_on_device>0
 union all select l.id,l.loc,l.sku,s.invoice::text,-(s.quantities->>idx)::int,-(s.quantities->>idx)::int
 from components l join offline_sales s on s.grant_id=l.id where (s.quantities->>idx)::int>0
)
select id from components l where units<>left_on_device+sold or (bag is not null and (
 (sold>0 and not opened) or (opened and not exists(select from bags b join offline_sales s on b.consumed=s.invoice::text
 where b.id=l.bag and s.grant_id=l.id))))
union select e.id from (select id,loc,sku,source,sum(units) u,sum(held) h from expected group by id,loc,sku,source) e
 left join moves m using(loc,sku,source) where m.units is distinct from u or m.held is distinct from h
union select s.grant_id from offline_sales s join offline_grants g on g.id=s.grant_id join invoices i on i.id=s.invoice
where g.lines is not null and (jsonb_array_length(s.quantities) is distinct from jsonb_array_length(g.lines)
 or s.quantity is distinct from (select sum(q::int) from jsonb_array_elements_text(s.quantities) q)
 or i.total is distinct from (select sum(l.price*(s.quantities->>l.idx)::int) from offline_components l where l.id=g.id)
 - coalesce((select sum((x->>'discountPaise')::bigint) from jsonb_array_elements(i.items) grp cross join lateral jsonb_array_elements(grp->'items') x),0));
