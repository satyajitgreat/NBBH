alter table pos_reservations add column backorder boolean not null default false;
create index open_backorder_lookup on pos_reservations(loc,sku,invoice,line_no) where backorder;
create table pos_allocations(
 id bigint generated always as identity primary key,
 invoice uuid not null,line_no int not null,units int not null check(units>0),
 source text not null,allocated_at timestamptz not null default clock_timestamp(),
 foreign key(invoice,line_no) references pos_reservations,
 unique(invoice,line_no,source)
);
create trigger preserve_allocation before update or delete on pos_allocations for each row execute function immutable_record();

create view pickup_readiness as
select l.*,r.backorder,case when r.backorder then coalesce(x.n,0) else l.units end as allocated
from pickup_lines l join pos_reservations r using(invoice,line_no)
left join (select invoice,line_no,sum(units)::int n from pos_allocations group by invoice,line_no) x using(invoice,line_no);

create or replace view pos_outstanding_lines as
select invoice,jsonb_agg(jsonb_build_object('skuId',sku,'units',units-issued,'location',loc,
 'ready',allocated-issued,'waiting',units-allocated) order by line_no) items
from pickup_readiness where units>issued group by invoice;

create view backorder_demand as
select loc,sku,sum(units-allocated)::int waiting from pickup_readiness
where backorder and units>allocated group by loc,sku;

-- Stock changes and allocation use the same locked location/SKU row and transaction.
create function allocate_prepaid(site text,product text,evidence text) returns void language plpgsql as $$
declare free int; part int; receipt bigint; entry record;
begin
 select units-held into free from stock where loc=site and sku=product for update;
 if coalesce(free,0)<=0 then return; end if;
 for entry in
   select r.invoice,r.line_no,r.units-coalesce((select sum(a.units) from pos_allocations a
     where a.invoice=r.invoice and a.line_no=r.line_no),0) missing
   from pos_reservations r join invoices i on i.id=r.invoice
   where r.backorder and r.loc=site and r.sku=product order by i.number,r.line_no
 loop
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
