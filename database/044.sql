-- References for bank receipts must also be unique against the original one-invoice workflow.
create table customer_bank_refs(reference text primary key);
insert into customer_bank_refs select distinct upper(reference) from collections
 where kind='BANK' and reference is not null;

create table customer_documents(
 id uuid primary key, number bigint generated always as identity unique,
 kind text not null check(kind in ('RECEIPT','NOTE','APPLY')),
 debtor text not null references debtors, reference text not null unique,
 proof text, reason text not null, maker text not null references users,
 created timestamptz not null default clock_timestamp(),
 amount bigint not null check(amount between 1 and 1000000000000),
 source_id uuid references customer_documents, invoice_id uuid references trade,
 check((kind='NOTE')=(invoice_id is not null)),check((kind='APPLY')=(source_id is not null)),
 check((kind='APPLY')=(proof is null))
);
create function claim_customer_bank_ref() returns trigger language plpgsql as $$
begin
 insert into customer_bank_refs values(upper(new.reference));
 return new;
end $$;
create trigger claim_old_bank_ref before insert on collections for each row
 when(new.kind='BANK') execute function claim_customer_bank_ref();
create trigger claim_new_bank_ref before insert on customer_documents for each row
 when(new.kind='RECEIPT') execute function claim_customer_bank_ref();
create table customer_splits(
 document_id uuid references customer_documents,trade_id uuid references trade,
 amount bigint not null check(amount>0),primary key(document_id,trade_id)
);
create index invoice_splits on customer_splits(trade_id);
create index customer_balance_usage on customer_documents(source_id);
create index credited_invoices on customer_documents(invoice_id);
create table customer_note_lines(
 document_id uuid references customer_documents,sku text references products,
 amount bigint not null check(amount>0),primary key(document_id,sku)
);
create table customer_reviews(
 document_id uuid primary key references customer_documents,reviewer text not null references users,
 approved boolean not null,reason text not null,posted timestamptz not null default clock_timestamp()
);
create trigger keep_bank_ref before update or delete on customer_bank_refs for each row execute function immutable_record();
create trigger keep_customer_doc before update or delete on customer_documents for each row execute function immutable_record();
create trigger keep_customer_split before update or delete on customer_splits for each row execute function immutable_record();
create trigger keep_note_line before update or delete on customer_note_lines for each row execute function immutable_record();
create trigger keep_customer_review before update or delete on customer_reviews for each row execute function immutable_record();

create view posted_splits as
 select s.*,d.debtor,d.kind,d.reference,r.posted from customer_splits s
 join customer_reviews r using(document_id) join customer_documents d on d.id=s.document_id where r.approved;

create view customer_balances as
 select d.*,r.reviewer,r.reason decision,r.posted,
 case when r.approved then 'POSTED' when not r.approved then 'REJECTED' else 'PENDING' end state,
 1+(r.approved is not null)::int+used.n version,
 case when r.approved and d.kind<>'APPLY' then
 d.amount-coalesce((select sum(s.amount) from customer_splits s where s.document_id=d.id),0)-used.total
 else 0 end remaining
 from customer_documents d left join customer_reviews r on r.document_id=d.id
 cross join lateral (select count(*)::int n,coalesce(sum(a.amount),0) total
 from customer_documents a join customer_reviews ar on ar.document_id=a.id where ar.approved and a.source_id=d.id) used;

-- Preserve existing view dependencies, including approved credit relief and ageing.
create or replace view exposure as
 select t.id,t.reference,t.debtor,t.channel,t.sku,t.quantity,t.invoice,t.cost,t.due_date,t.version,t.proof,t.authority,t.created_by,t.confirmed_by,
 t.invoice-coalesce(sum(c.amount) filter(where c.kind in ('COLLECT','BANK')),0)
 -coalesce((select sum(s.amount) from posted_splits s where s.trade_id=t.id),0) outstanding,
 coalesce(sum(case c.kind when 'COLLECT' then c.amount when 'REMIT' then -c.amount else 0 end),0) custody,
 coalesce(sum(c.amount) filter(where c.kind='REMIT'),0) remitted from trade t left join collections c
 on c.trade_id=t.id and c.verifier is not null group by t.id;

create view customer_register as
 select d.id,d.version,d.kind||'-'||d.number "number",d.debtor,d.kind,d.reference,d.state,d.reason,d.proof,d.maker,d.created,
 d.reviewer,d.posted,d.decision,src.reference source,t.reference invoice,d.amount::float8 "amountPaise",d.remaining::float8 "remainingPaise",
 coalesce((select jsonb_agg(jsonb_build_object('invoiceId',s.trade_id,'reference',i.reference,'amountPaise',s.amount) order by i.reference)
 from customer_splits s join trade i on i.id=s.trade_id where s.document_id=d.id),'[]') allocations,
 coalesce((select jsonb_agg(jsonb_build_object('skuId',l.sku,'amountPaise',l.amount) order by l.sku)
 from customer_note_lines l where l.document_id=d.id),'[]') lines
 from customer_balances d left join customer_documents src on src.id=d.source_id left join trade t on t.id=d.invoice_id;
