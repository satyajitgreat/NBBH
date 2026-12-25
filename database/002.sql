create table debtors(id text primary key,credit_limit bigint check(credit_limit>=0),kind text check(kind in ('SCHOOL','WHOLESALE')));
create table trade(id uuid primary key,debtor text references debtors,channel text not null,reference text unique,sku text references products,quantity int,invoice bigint,cost bigint,due_date date,proof text,authority text,created_by text,confirmed_by text,version int default 1,at timestamptz default now(),check(created_by<>confirmed_by));
create table collections(id uuid primary key,trade_id uuid references trade,kind text check(kind in ('BANK','COLLECT','REMIT')),amount bigint check(amount>0),reference text unique,proof text,creator text,verifier text,at timestamptz default now(),check(creator<>verifier));
create view exposure as select t.id,t.reference,t.debtor,t.channel,t.sku,t.quantity,t.invoice,t.cost,t.due_date,t.version,t.proof,t.authority,t.created_by,t.confirmed_by,
t.invoice-coalesce(sum(c.amount) filter(where c.kind in ('COLLECT','BANK')),0) outstanding,
coalesce(sum(case c.kind when 'COLLECT' then c.amount when 'REMIT' then -c.amount else 0 end),0) custody,
coalesce(sum(c.amount) filter(where c.kind='REMIT'),0) remitted from trade t left join collections c on c.trade_id=t.id and c.verifier is not null group by t.id;
