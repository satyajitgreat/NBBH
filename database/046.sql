create table return_policies(
 id uuid primary key, debtor text not null references debtors, effective date not null,
 days int not null check(days between 0 and 3650),allow_exception boolean not null,
 reference text not null unique,reason text not null,maker text not null references users,
 created timestamptz not null default clock_timestamp()
);
create table policy_reviews(
 policy_id uuid primary key references return_policies, reviewer text not null references users,
 approved boolean not null,reason text not null, reviewed timestamptz not null default clock_timestamp()
);
create view return_policy_register as
 select p.id,p.debtor,p.effective::text effective,p.days,p.allow_exception "allowException",p.reference,p.reason,p.maker,
 r.reviewer,r.reason decision,case when r.approved then 'APPROVED' when not r.approved then 'DECLINED' else 'PENDING' end state,
 case when r.approved is null then 1 else 2 end version from return_policies p left join policy_reviews r on r.policy_id=p.id;
create view return_windows as
 select t.id,p.id policy_id,p.reference policy,p.deadline::text deadline,
 coalesce(p.deadline<(now() at time zone 'Asia/Kolkata')::date,false) expired,coalesce(p.allow_exception,false) "allowException"
 from trade t left join lateral (
 select q.*,(t.at at time zone 'Asia/Kolkata')::date+q.days deadline
 from return_policies q join policy_reviews r on r.policy_id=q.id
 where q.debtor=t.debtor and r.approved and q.effective<=(t.at at time zone 'Asia/Kolkata')::date
 order by q.effective desc,r.reviewed desc limit 1) p on true;

create table return_terms(
 action_id uuid primary key references customer_actions,policy_id uuid references return_policies,
 deadline date,exception text,replacement jsonb,
 check((policy_id is null)=(deadline is null))
);
create table exchange_postings(
 action_id uuid primary key references return_terms,trade_id uuid unique not null references trade,
 application uuid unique references customer_documents,applied bigint not null check(applied>=0),
 check((application is null)=(applied=0))
);
create view action_details as
 select a.*,p.reference policy,t.deadline::text deadline,t.exception,t.replacement,
 coalesce(e.applied,0)::float8 "appliedPaise" from customer_action_register a
 left join return_terms t on t.action_id=a.id left join return_policies p on p.id=t.policy_id
 left join exchange_postings e on e.action_id=a.id;

create table bank_batches(
 id uuid primary key,reference text not null unique,account text not null,
 maker text not null references users,created timestamptz not null default clock_timestamp()
);
create table bank_rows(
 id uuid primary key,batch_id uuid not null references bank_batches,booked date not null,
 rail text not null check(rail in ('BANK','UPI')),direction text not null check(direction in ('IN','OUT')),
 reference text not null,amount bigint not null check(amount>0),reversal_of text,
 unique(batch_id,reference),check(reversal_of is null or (direction='OUT' and reversal_of<>reference))
);
create index bank_lookup on bank_rows(reference);
create table bank_reviews(
 row_id uuid primary key references bank_rows,journal_id bigint unique references journal,
 reviewer text not null references users,reason text not null, reviewed timestamptz not null default clock_timestamp()
);
create view bank_book as
 select j.id,j.source,j.amount,(j.at at time zone 'Asia/Kolkata')::date::text booked,
 case when j.debit='Bank' then 'IN' else 'OUT' end direction,
 upper(coalesce(d.reference,c.reference,s.reference,f.reference,v.reference,card.reference,j.source)) reference,
 upper(prior.reference) reversal_of
 from journal j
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

create view bank_candidates as
 select b.id row_id,j.id journal_id from bank_rows b join bank_batches h on h.id=b.batch_id
 join bank_book j on j.reference=b.reference and j.amount=b.amount and j.direction=b.direction
 and j.reversal_of is not distinct from b.reversal_of
 where not exists(select from bank_reviews where journal_id=j.id)
 and (b.reversal_of is null or exists(
 select from bank_rows orig join bank_batches ob on ob.id=orig.batch_id
 join bank_reviews v on v.row_id=orig.id and v.journal_id is not null
 where orig.reference=b.reversal_of and orig.direction='IN' and orig.rail=b.rail and ob.account=h.account
 and orig.booked<=b.booked and orig.amount=b.amount));
create view bank_register as
 select b.id,h.reference batch,h.account,b.booked::text date,b.reference,b.rail,b.direction,b.amount::float8 "amountPaise",
 b.reversal_of "reversalOf",h.maker,r.reviewer,r.reason decision,r.journal_id::text "journalId",
 case when r.row_id is null then 1 else 2 end version,
 case when r.journal_id is not null then 'MATCHED' when r.row_id is not null then 'DECLINED'
 when cardinality(opts.ids)=1 then 'SUGGESTED' when cardinality(opts.ids)>1 then 'AMBIGUOUS' else 'UNMATCHED' end state,
 opts.ids candidates from bank_rows b join bank_batches h on h.id=b.batch_id left join bank_reviews r on r.row_id=b.id
 cross join lateral(select array(select journal_id::text from bank_candidates where row_id=b.id and r.row_id is null order by journal_id) ids) opts;
create view bank_open as select j.id::text "journalId",j.source,j.amount::float8 "amountPaise",j.direction,j.reference,j.booked date
 from bank_book j where not exists(select from bank_reviews where journal_id=j.id);
create trigger keep_return_policies before update or delete on return_policies for each row execute function immutable_record();
create trigger keep_policy_reviews before update or delete on policy_reviews for each row execute function immutable_record();
create trigger keep_return_terms before update or delete on return_terms for each row execute function immutable_record();
create trigger keep_exchange_postings before update or delete on exchange_postings for each row execute function immutable_record();
create trigger keep_bank_batches before update or delete on bank_batches for each row execute function immutable_record();
create trigger keep_bank_rows before update or delete on bank_rows for each row execute function immutable_record();
create trigger keep_bank_reviews before update or delete on bank_reviews for each row execute function immutable_record();
