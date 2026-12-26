alter table work_decisions drop constraint work_decisions_state_check,
 add check(state in ('APPROVED','REJECTED','CANCELLED','ACCEPTED','DELIVERED','PACKED',
 'RESERVED','PARTIAL','RELEASED','CREDIT_REVIEW','CREDIT_APPROVED','CREDIT_DECLINED'));

create table credit_exceptions(
 request_id uuid, version int, amount bigint not null check(amount>0),
 expires timestamptz not null, primary key(request_id,version),
 foreign key(request_id,version) references work_decisions
);
alter table credit_holds add column exception_version int,
 add column excess bigint not null default 0 check(excess>=0),
 add check((excess>0)=(exception_version is not null)),
 add foreign key(request_id,exception_version) references credit_exceptions;
create trigger keep_credit_exception before update or delete on credit_exceptions
 for each row execute function immutable_record();

-- Count only the portion of an approved exception still backed by its own order.
create view credit_relief as
 select w.detail->>'debtor' debtor,h.request_id,
 least(h.excess,coalesce(r.amount,0)+coalesce((select sum(t.outstanding)
 from credit_deliveries d join exposure t on t.id=d.invoice_id
 where d.request_id=h.request_id and t.confirmed_by is not null),0)) amount
 from credit_holds h join work_requests w on w.id=h.request_id
 left join credit_reserved r on r.request_id=h.request_id where h.excess>0;

create table credit_allocations(
 request_id uuid references credit_holds, version int not null, sku text references products,
 quantity int not null check(quantity>0), source text not null,
 primary key(request_id,version,sku),unique(source,sku)
);
-- Existing shop holds covered the whole order, including released and posted copies.
insert into credit_allocations
 select h.request_id,0,x->>'skuId',(x->>'quantity')::int,'credit-hold:'||h.request_id
 from credit_holds h join work_requests w on w.id=h.request_id
 cross join lateral jsonb_array_elements(w.detail->'lines') x
 where w.detail->>'channel'<>'ROUTED';
create trigger keep_credit_allocation before update or delete on credit_allocations
 for each row execute function immutable_record();

create view credit_picks as
 select l.request_id,l.sku,l.remaining,
 l.remaining-((x->>'quantity')::int-coalesce(a.n,0)) available,
 (x->>'quantity')::int-coalesce(a.n,0) unallocated,
 coalesce(s.units-s.held,0) free
 from credit_remaining l join work_requests w on w.id=l.request_id
 join lateral jsonb_array_elements(w.detail->'lines') x on x->>'skuId'=l.sku
 left join lateral (select sum(quantity)::int n from credit_allocations
 where request_id=l.request_id and sku=l.sku) a on true
 left join stock s on s.loc='shop' and s.sku=l.sku
 where w.detail->>'channel'<>'ROUTED';

create table delivery_cartons(
 reference text primary key,invoice_id uuid not null references credit_deliveries,
 lines jsonb not null check(jsonb_typeof(lines)='array' and jsonb_array_length(lines)>0)
);
create index carton_invoice on delivery_cartons(invoice_id);
create trigger keep_delivery_carton before update or delete on delivery_cartons
 for each row execute function immutable_record();
