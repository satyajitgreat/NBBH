-- Paid pickup cancellation before collection. The original invoice, receipt and releases stay immutable.
create table pos_cancellations (
 invoice uuid primary key references pos_pickups,
 version int not null check(version>0),
 cancelled_by text not null references users,
 device text not null,
 shift uuid not null references shifts,
 reason text not null check(length(trim(reason)) between 3 and 300),
 amount bigint not null check(amount>0),
 cancelled_at timestamptz not null default clock_timestamp()
);
create trigger retain_pos_cancellation before update or delete on pos_cancellations for each row execute function immutable_record();

create or replace view pickup_balances as
select p.invoice,
 case when s.invoice is not null or c.invoice is not null then 0 else i.total-coalesce(x.amount,0) end outstanding,
 s.invoice is not null or c.invoice is not null complete,
 coalesce(x.amount,0)>0 and s.invoice is null and c.invoice is null partial,
 c.invoice is not null cancelled
from pos_pickups p join invoices i on i.id=p.invoice
left join pos_issues s using(invoice)
left join pos_cancellations c using(invoice)
left join lateral (select sum(amount) amount from pos_releases where invoice=p.invoice) x on true;

create or replace view pos_outstanding_lines as
select invoice,jsonb_agg(jsonb_build_object('skuId',sku,'units',units-issued,'location',loc,
 'ready',allocated-issued,'waiting',units-allocated) order by line_no) items
from pickup_readiness
where units>issued and not exists(select 1 from pos_cancellations c where c.invoice=pickup_readiness.invoice)
group by invoice;

create or replace view backorder_demand as
select loc,sku,sum(units-allocated)::int waiting from pickup_readiness
where backorder and units>allocated
 and not exists(select 1 from pos_cancellations c where c.invoice=pickup_readiness.invoice)
group by loc,sku;

-- Cancelled promises receive no new stock, and a concurrent cancellation serialises on the pickup row.
create or replace function allocate_prepaid(site text,product text,evidence text) returns void language plpgsql as $$
declare free int; part int; receipt bigint; entry record;
begin
 select units-held into free from stock where loc=site and sku=product for update;
 if coalesce(free,0)<=0 then return; end if;
 for entry in
   select r.invoice,r.line_no,r.units-coalesce((select sum(a.units) from pos_allocations a
     where a.invoice=r.invoice and a.line_no=r.line_no),0) missing
   from pos_reservations r join invoices i on i.id=r.invoice
   where r.backorder and r.loc=site and r.sku=product
     and not exists(select 1 from pos_cancellations c where c.invoice=r.invoice)
   order by i.number,r.line_no
 loop
   perform 1 from pos_pickups where invoice=entry.invoice for update;
   if exists(select 1 from pos_cancellations where invoice=entry.invoice) then continue; end if;
   part:=least(entry.missing,free);
   if part>0 then
     insert into pos_allocations(invoice,line_no,units,source) values(entry.invoice,entry.line_no,part,evidence) returning id into receipt;
     update stock set held=held+part where loc=site and sku=product;
     insert into moves(loc,sku,units,held,source) values(site,product,0,part,'allocate:'||receipt);
     insert into outbox(loc,op,resource) values(site,'backorderAllocated',entry.invoice::text);
     free:=free-part;
   end if;
   exit when free=0;
 end loop;
end $$;
