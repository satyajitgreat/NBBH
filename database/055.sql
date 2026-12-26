create table commission_changes(
 id uuid primary key,reference text unique not null,payment uuid not null references commission_payments,
 revision int not null,original bigint not null references journal,
 kind text not null check(kind in ('RECOVERY','CORRECTION')),amount bigint not null check(amount>=0),
 proof text,reason text not null,maker text not null references users,created timestamptz not null default now(),
 check((amount>0)=(proof is not null) and (kind='CORRECTION' or amount>0))
);
create index commission_change_payment on commission_changes(payment,revision);
create table commission_decisions(
 request uuid primary key references commission_changes,reviewer text not null references users,
 approved boolean not null,reason text not null,reviewed timestamptz not null default now(),
 entry bigint unique references journal,replacement bigint unique references journal,
 check(approved=(entry is not null) and (approved or replacement is null))
);
create table commission_proofs(proof text primary key,payment uuid not null references commission_payments);
insert into commission_proofs select upper(proof),payment from commission_results where paid;
create function reserve_commission_proof() returns trigger language plpgsql as $$
begin insert into commission_proofs values(upper(new.proof),new.payment);return new;end $$;
create trigger initial_commission_proof before insert on commission_results for each row when(new.paid) execute function reserve_commission_proof();
create view commission_amendments as
 select c.*,d.reviewer,d.approved,d.reason decision,d.reviewed,d.entry,d.replacement,
 p.reference voucher,p.payee,p.contract,p.agreement,p.school,j.amount previous,j.source
 from commission_changes c join commission_transfers p on p.id=c.payment join journal j on j.id=c.original
 left join commission_decisions d on d.request=c.id;
create view commission_positions as
 select p.*,coalesce(x.amount,p.amount) gross,coalesce(y.recovered,0)::bigint recovered,
 (coalesce(x.amount,p.amount)-coalesce(y.recovered,0))::bigint net,
 case when x.id is null then p.journal_id else x.replacement end active_entry,
 case when x.id is null then p.proof else x.proof end active_proof,
 p.version+y.applied::int revision,y.pending
 from commission_transfers p
 left join lateral(select c.id,c.amount,c.proof,d.replacement from commission_changes c join commission_decisions d on c.id=d.request
 where c.payment=p.id and d.approved and c.kind='CORRECTION' order by c.revision desc limit 1)x on true
 cross join lateral(select sum(c.amount) filter(where d.approved and c.kind='RECOVERY') recovered,count(*) filter(where d.approved) applied,
 count(*) filter(where d.request is null)>0 pending from commission_changes c left join commission_decisions d on c.id=d.request where c.payment=p.id)y;
create or replace view accounting_register as
 select b.*,coalesce(q.payee,x.confirmed) payee,q.predecessor,prev.reference "previousReference",v.successor,v.effective_end::text "effectiveEnd",
 x.paid::float8 "paidPaise",x.held::float8 "reservedPaise",b."commissionPaise"-x.paid::float8 "balancePaise"
 from accounting_base b join accounting_requests q on q.id=b.id
 left join accounting_requests prev on prev.id=q.predecessor left join fee_versions v on v.id=q.id
 cross join lateral(select min(payee) filter(where state in ('AUTHORIZED','PAID','CANCELLED')) confirmed,coalesce(sum(net) filter(where state='PAID'),0) paid,
 coalesce(sum(amount) filter(where state in ('PENDING','AUTHORIZED')),0) held from commission_positions where agreement=q.id)x;
create or replace view bank_book as
 select j.id,j.source,j.amount,(j.at at time zone 'Asia/Kolkata')::date::text booked,
 case when j.debit='Bank' then 'IN' else 'OUT' end direction,
 upper(coalesce(d.reference,c.reference,s.reference,f.reference,v.reference,card.reference,p.proof,ca.proof,j.source)) reference,
 upper(prior.reference) reversal_of
 from journal j left join commission_decisions cd on j.id=cd.replacement or j.id=cd.entry
 left join commission_changes ca on ca.id=cd.request left join commission_results p on p.journal_id=j.id
 left join customer_documents d on d.id::text=j.source
 left join collections c on c.id::text=j.source
 left join supplier_entries s on 'SUPPLIER:'||s.id=j.source
 left join refund_results f on f.action_id::text=j.source and f.paid
 left join customer_reversals v on v.id::text=j.source
 left join customer_documents prior on prior.id=v.document_id
 left join invoices i on i.id::text=j.source
 left join receipts r on r.intent=i.intent
 left join receipt_tenders card on card.receipt=r.id and card.kind='CARD'
 where j.debit='Bank' or j.credit='Bank';
create or replace view mapped_book as select j.*,r.account,r.rail from bank_book j left join current_routes r on r.journal_id=j.id
 where not exists(select from bank_fees f where f.journal_id=j.id)
 and not exists(select from bank_reversals f where f.adjustment=j.id)
 and not exists(select from bank_change_reviews f where f.adjustment=j.id)
 and not exists(select from deposit_changes c where c.approved is not false and c.journal_id=j.id)
 and not exists(select from deposit_decisions d where d.adjustment=j.id)
 and not exists(select from commission_changes c left join commission_decisions d on d.request=c.id
 where c.kind='CORRECTION' and (c.original=j.id or d.entry=j.id) and d.approved is not false);

create table school_links(
 id uuid primary key,reference text unique not null,event text not null references events,revision int not null,
 code text,name text,academic_year int check(academic_year between 1900 and 2199),
 reason text not null,maker text not null references users,created timestamptz not null default now(),
 check(num_nonnulls(code,name,academic_year) in (0,3))
);
create index school_link_version on school_links(event,revision);
create table school_link_reviews(
 request uuid primary key references school_links,reviewer text not null references users,approved boolean not null,
 reason text not null,reviewed timestamptz not null default now()
);
create view school_directory as select e.id event,e.name label,l.code,l.name,l.academic_year,l.reference,coalesce(l.revision,0)+1 version
 from events e left join lateral(select s.* from school_links s join school_link_reviews r on r.request=s.id
 where s.event=e.id and r.approved order by s.revision desc limit 1)l on true;
do $$declare t text;begin foreach t in array array['commission_changes','commission_decisions','commission_proofs','school_links','school_link_reviews'] loop
 execute format('create trigger retain_%I before update or delete on %I for each row execute function immutable_record()',t,t);
end loop;end$$;
