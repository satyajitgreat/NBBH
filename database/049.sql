-- Source evidence for retail invoices which predate line-level allocation.
create view unallocated_sales as
 select i.id invoice,i.number::text bill,i.loc,j.source,j.amount::float8 "totalPaise",
 (select jsonb_agg(jsonb_build_object('sku',x.sku,'units',x.units) order by x.sku)
 from (select l->>'skuId' sku,sum((l->>'quantity')::int) units
 from jsonb_array_elements(i.items) g cross join lateral jsonb_array_elements(g->'items') l
 where l->>'disposition' in ('HAND_OVER','LATER') group by 1)x) lines
 from invoices i join journal j on j.source in(i.id::text,'issue:'||i.id)
 where i.items->0 ? 'items' and j.debit='COGS' and j.credit='Inventory'
 and not exists(select from cost_history h where h.invoice=i.id)
 and not exists(select from pos_releases r where r.invoice=i.id and r.remaining>0);
create table allocation_requests(
 id uuid primary key,invoice uuid not null references invoices,source text not null,
 maker text not null references users,reason text not null,reference text not null unique,
 lines jsonb not null,created timestamptz not null default now()
);
create table allocation_reviews(
 request uuid primary key references allocation_requests,reviewer text not null references users,
 approved boolean not null,reason text not null,reviewed timestamptz not null default now()
);
create view allocation_register as select a.id,a.reference,a.invoice,i.number::text bill,a.lines,a.maker,a.reason,
 r.reviewer,r.reason decision,case when r.approved then 'APPROVED' when not r.approved then 'DECLINED' else 'PENDING' end state,
 case when r.request is null then 1 else 2 end version from allocation_requests a join invoices i on i.id=a.invoice
 left join allocation_reviews r on r.request=a.id;
create trigger retain before update or delete on allocation_requests for each row execute function immutable_record();
create trigger retain before update or delete on allocation_reviews for each row execute function immutable_record();
