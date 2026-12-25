create table inspection_cases(
 id uuid primary key, reference text unique not null, loc text not null, sku text not null references products,
 quantity int not null check(quantity>0), cost bigint not null check(cost>0),
 origin text not null check(origin in ('LOOSE','CUSTOMER_RETURN')),
 reported_by text not null references users, reason text not null, created timestamptz not null default now()
);
create table inspection_decisions(
 case_id uuid primary key references inspection_cases, reviewer text not null references users,
 outcome text not null check(outcome in ('RESTOCK','WRITE_OFF','RETURN')),
 purchase_line uuid references procurement, reason text not null, decided timestamptz not null default now(),
 check((outcome='RETURN')=(purchase_line is not null))
);
create index inspection_order on inspection_decisions(purchase_line);
create table publisher_dispatches(
 case_id uuid primary key references inspection_decisions, reference text unique not null,
 sender text not null references users, sent timestamptz not null default now()
);
create table publisher_credits(
 case_id uuid primary key references publisher_dispatches, publisher text not null references publishers,
 reference text not null, amount bigint not null check(amount>0), verified_by text not null references users,
 reason text not null, verified timestamptz not null default now(),unique(publisher,reference)
);
do $$declare t text;begin foreach t in array array['inspection_cases','inspection_decisions','publisher_dispatches','publisher_credits']
 loop execute format('create trigger retain_evidence before update or delete on %I for each row execute function immutable_record()',t);end loop;end$$;

create view inspection_status as
select c.*,d.outcome,d.reviewer,d.reason decision,d.purchase_line,coalesce(h.reference,p.reference) purchase_reference,p.publisher,
 s.reference dispatch_reference,s.sender,k.reference credit_reference,k.verified_by,k.amount,
 case when k.case_id is not null then 'CREDITED' when s.case_id is not null then 'DISPATCHED'
      when d.outcome='RETURN' then 'RETURN_APPROVED' when d.outcome='RESTOCK' then 'RESTOCKED'
      when d.outcome='WRITE_OFF' then 'WRITTEN_OFF' else 'INSPECTION' end state,
 case when k.case_id is not null then 4 when s.case_id is not null then 3 when d.case_id is not null then 2 else 1 end version
from inspection_cases c left join inspection_decisions d on d.case_id=c.id
left join procurement p on p.id=d.purchase_line left join procurement h on h.id=p.parent_id
left join publisher_dispatches s on s.case_id=c.id left join publisher_credits k on k.case_id=c.id;
