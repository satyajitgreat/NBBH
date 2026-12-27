-- Retain the source of new counter returns. Legacy pooled inspection balances
-- stay unassigned until supported by physical records.
create table counter_intake(
 request uuid primary key references refunds,received timestamptz not null default clock_timestamp()
);
create table counter_inspections(
 inspection uuid primary key references inspection_cases,request uuid not null references counter_intake,
 condition text not null check(condition in ('GOOD','DAMAGED'))
);
create index counter_inspections_by_request on counter_inspections(request);
create trigger retain_intake before update or delete on counter_intake for each row execute function immutable_record();
create trigger retain_counter_link before update or delete on counter_inspections for each row execute function immutable_record();
create view counter_pending as
 select f.id request,f.invoice,i.loc,f.sku,f.qty,t.received,
 f.qty-coalesce((select sum(c.quantity) from counter_inspections x join inspection_cases c on x.inspection=c.id where x.request=f.id),0)::int remaining
 from counter_intake t join refunds f on f.id=t.request join invoices i on i.id=f.invoice;
