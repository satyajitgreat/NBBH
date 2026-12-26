-- Preserve approved whole-line links. Split order determines the return sequence.
create view supplier_parts as
 select s.line,s.id,s.reference,x.purchase,x.units,x.seq,
 (sum(x.units) over(partition by s.line order by x.seq)-x.units)::int first_unit
 from supplier_links s join sale_cost_requests q on q.id=s.id join cost_history h on h.id=s.line
 cross join lateral (
 select (a->>'purchase')::uuid purchase,(a->>'units')::int units,n seq
 from jsonb_array_elements(coalesce(q.evidence->'parts',jsonb_build_array(jsonb_build_object('purchase',s.purchase,'units',h.units)))) with ordinality e(a,n)
 )x where s.purchase is not null;
create or replace view linked_basis as
 select g.id,g.reference,g.sku,g.received-coalesce(c.units,0) units,
 g.received*g.unit_cost-coalesce(c.amount,0)+coalesce(p.amount,0) landed,
 coalesce(l.used,0) used,g.publisher
 from landed_goods g
 left join lateral(select sum(units) units,sum(amount) amount from credited_goods where purchase=g.id and verified<=profit_cutoff())c on true
 left join lateral(select sum(amount) amount from historical_current_parts where purchase=g.id)p on true
 left join lateral(select sum(s.units) used from supplier_parts s where s.purchase=g.id)l on true
 where g.matched;


create or replace view supplier_variances as
 with sales as (
 select h.id,h.unit_cost,b.landed,b.units available,b.used,b.reference purchase,b.publisher,s.reference,s.first_unit,s.units,
 sum(s.units) over(partition by b.id order by h.id)-s.units offset_units
 from supplier_parts s join cost_history h on h.id=s.line join linked_basis b on b.id=s.purchase),
 history as (
 select h.*,coalesce(-sum(h.units) over(partition by h.original order by h.id rows between unbounded preceding and 1 preceding),0) returned
 from cost_history h where h.original is not null and h.at<=profit_cutoff()
 union all select h.*,0 from cost_history h where h.original is null and h.at<=profit_cutoff()),
 slices as (
 select s.*,h.id history,h.source,h.invoice,h.sku,h.at,
 case when h.original is null then s.units else -greatest(0,least(h.returned-h.units,s.first_unit+s.units)-greatest(h.returned,s.first_unit))::int end qty,
 greatest(0,h.returned-s.first_unit) prior
 from sales s join history h on coalesce(h.original,h.id)=s.id)
 select i.loc,i.number::text invoice,s.source,s.sku,s.at,s.qty,s.purchase,s.reference,s.available,s.used,s.landed,s.history,
 case when s.available>=s.used and s.landed>=0 then
 (sign(s.qty)*(round(s.landed*(s.offset_units+s.prior+abs(s.qty))/s.available)
 -round(s.landed*(s.offset_units+s.prior)/s.available))-s.qty*s.unit_cost)::bigint end delta,s.publisher
 from slices s join invoices i on i.id=s.invoice where s.qty<>0;

-- Prior versions tracked a cumulative target per history row. Seed each
-- purchase with its net changes so prior replacements cannot be posted twice.
create table supplier_carry(
 history bigint not null references cost_history,purchase text not null,offset_amount bigint not null,
 primary key(history,purchase)
);
insert into supplier_carry
 select history,purchase,coalesce(v.delta,0)-coalesce(a.net,0) from supplier_variances v full join
 (select history,purchase,sum(change) net from supplier_adjustments group by history,purchase)a using(history,purchase)
 where coalesce(v.delta,0)<>coalesce(a.net,0);
do $$begin
 if exists(select from supplier_carry group by history having sum(offset_amount)<>0) then
 raise exception 'Unreconciled supplier adjustments before migration';
 end if;
end$$;
create trigger retain_supplier_carry before update or delete on supplier_carry for each row execute function immutable_record();
create view supplier_change_totals as
 select history,purchase,sum(change) amount from (
 select history,purchase,change from supplier_adjustments
 union all select history,purchase,offset_amount from supplier_carry)t group by history,purchase;

create or replace function record_supplier_change() returns trigger language plpgsql as $$
declare cause text;stamp timestamptz;
begin
 if tg_table_name='cost_history' then
   if new.original is null or not exists(select from supplier_links where line=new.original and purchase is not null) then return new;end if;
   cause:='RETURN:'||new.source;stamp:=new.at;
 elsif tg_table_name='sale_cost_reviews' then
   if not new.approved then return new;end if;
   select 'LINK:'||reference into cause from sale_cost_requests where id=new.request and line is not null;
   if cause is null then return new;end if;
   stamp:=new.reviewed;
 elsif tg_table_name='publisher_credits' then
   cause:='CREDIT:'||new.reference;stamp:=new.verified;
 else
   if not new.approved then return new;end if;
   select 'PLAN:'||reference into cause from cost_plans where id=new.plan;
   stamp:=new.reviewed;
 end if;
 perform pg_advisory_xact_lock(57002,1);
 insert into supplier_adjustments(history,at,reason,reference,purchase,change,target,retained,used,landed)
 with last_change as (
 select t.history,t.purchase,t.amount target,p.reference,p.retained,p.used,p.landed
 from supplier_change_totals t left join lateral(
 select * from supplier_adjustments a where a.history=t.history order by (a.purchase=t.purchase) desc,id desc limit 1)p on true
 where t.amount<>0)
 select coalesce(v.history,l.history),stamp,cause,coalesce(v.reference,l.reference),coalesce(v.purchase,l.purchase),
 coalesce(v.delta,0)-coalesce(l.target,0),coalesce(v.delta,0),coalesce(v.available,l.retained),coalesce(v.used,l.used),coalesce(v.landed,l.landed)
 from supplier_variances v full join last_change l using(history,purchase)
 where coalesce(v.delta,0)<>coalesce(l.target,0);
 return new;
end$$;


-- Reconstruct each actual handover, never the reserved or unissued balance.
create view delivery_evidence as
 with expected as (
 select i.id invoice,i.loc,i.id::text source,l->>'skuId' sku,sum((l->>'quantity')::int)::int units
 from invoices i cross join lateral jsonb_array_elements(i.items) g cross join lateral jsonb_array_elements(g->'items') l
 where i.items->0 ? 'items' and l->>'disposition'='HAND_OVER'
 and not exists(select from pos_pickups where invoice=i.id)
 group by i.id,l->>'skuId'
 union all
 select r.invoice,r.loc,x.source,r.sku,sum(l.units)::int
 from pos_releases x join pos_release_lines l using(invoice,version) join pos_reservations r using(invoice,line_no)
 where x.issued_at<=profit_cutoff() group by r.invoice,r.loc,x.source,r.sku)
 select e.*,coalesce(-m.units,0) moved,coalesce(c.units,0)::int recorded,coalesce(c.value,0) documented
 from expected e left join moves m on m.loc=e.loc and m.sku=e.sku and m.source=e.source and m.at<=profit_cutoff()
 left join lateral(select sum(h.units) units,sum(h.units*h.unit_cost) value from cost_history h
 where h.invoice=e.invoice and h.source=e.source and h.sku=e.sku and h.at<=profit_cutoff())c on true
 where exists(select from journal j where j.loc=e.loc and j.source=e.source and j.credit='Sales' and j.at<=profit_cutoff());

create view delivery_balance as
 select invoice,source,bool_or(moved<>units or recorded>units) partial,
 sum(units-least(units,greatest(recorded,moved)))::int missing,
 sum(documented) documented,
 jsonb_agg(jsonb_build_object('sku',sku,'units',moved-recorded) order by sku)
 filter(where moved>recorded and moved<=units) lines
 from delivery_evidence group by invoice,source;

alter view unallocated_sales rename to legacy_whole_sales;
create view unallocated_sales as
 select i.id invoice,i.number::text bill,i.loc,d.source,
 greatest(coalesce(j.amount,0)-d.documented,0)::float8 "totalPaise",d.lines,d.partial,d.missing
 from delivery_balance d join invoices i on i.id=d.invoice
 left join journal j on j.source=d.source and j.loc=i.loc and j.debit='COGS' and j.credit='Inventory'
 where d.lines is not null and (j.id is null or j.amount>d.documented)
 and not exists(select from refunds f where f.invoice=i.id)
 union all select u.*,false,0 from legacy_whole_sales u where not exists(select from delivery_balance d where d.invoice=u.invoice)
 and not exists(select from pos_releases p where p.invoice=u.invoice);

alter view sale_cost_gaps rename to raw_sale_cost_gaps;
create view sale_cost_gaps as select g.* from raw_sale_cost_gaps g where not exists(
 select from delivery_evidence e where e.source=g.source and (e.recorded<>e.units or e.moved<>e.units));
alter table allocation_requests add column delivery_snapshot jsonb;
-- An alternate supplier requires independently approved SKU-specific terms.
alter table publisher_terms add column alternate boolean not null default false check(not alternate or sku is not null);
