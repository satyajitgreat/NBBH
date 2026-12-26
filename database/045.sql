create table customer_actions(
 id uuid primary key,kind text not null check(kind in ('RETURN','REFUND','REVERSE')),
 reference text not null unique,reason text not null,proof text not null,
 maker text not null references users,created timestamptz not null default clock_timestamp(),
 invoice_id uuid references trade,document_id uuid references customer_documents,
 amount bigint not null check(amount>0),lines jsonb not null,
 check((kind='RETURN')=(invoice_id is not null)),check((kind='RETURN')=(document_id is null))
);
create index action_origin on customer_actions(document_id);
create index action_invoice on customer_actions(invoice_id);
create table action_reviews(
 action_id uuid primary key references customer_actions,reviewer text not null references users,
 approved boolean not null,reason text not null,credit_note uuid unique references customer_documents,
 reviewed timestamptz not null default clock_timestamp()
);
create table refund_results(
 action_id uuid primary key references customer_actions,paid boolean not null,reference text not null unique,
 actor text not null references users,reason text not null,finished timestamptz not null default clock_timestamp()
);
create trigger keep_customer_action before update or delete on customer_actions for each row execute function immutable_record();
create trigger keep_action_review before update or delete on action_reviews for each row execute function immutable_record();
create trigger keep_refund_result before update or delete on refund_results for each row execute function immutable_record();

create view customer_action_status as
 select a.*,r.reviewer,r.reason decision,r.credit_note,r.reviewed,f.actor finished_by,
 f.reference bank_reference,f.reason completion,f.finished,
 case when r.approved is null then 'PENDING' when not r.approved then 'DECLINED'
 when a.kind<>'REFUND' then 'POSTED' when f.paid then 'PAID' when not f.paid then 'CANCELLED'
 else 'AUTHORIZED' end state,1+(r.approved is not null)::int+(f.paid is not null)::int version
 from customer_actions a left join action_reviews r on r.action_id=a.id left join refund_results f on f.action_id=a.id;

create view customer_reversals as select document_id,id,reviewed,reference from customer_action_status
 where kind='REVERSE' and state='POSTED';
create or replace view posted_splits as
 select s.*,d.debtor,d.kind,d.reference,r.posted from customer_splits s
 join customer_reviews r using(document_id) join customer_documents d on d.id=s.document_id where r.approved
 and not exists(select from customer_reversals v where v.document_id=d.id);

create or replace view customer_balances as
 select d.*,r.reviewer,r.reason decision,r.posted,
 case when v.id is not null then 'REVERSED' when r.approved then 'POSTED' when not r.approved then 'REJECTED' else 'PENDING' end state,
 1+(r.approved is not null)::int+used.n+refunds.n+(v.id is not null)::int version,
 case when r.approved and d.kind<>'APPLY' and v.id is null then
 d.amount-coalesce((select sum(s.amount) from customer_splits s where s.document_id=d.id),0)-used.total-refunds.total
 else 0 end remaining
 from customer_documents d left join customer_reviews r on r.document_id=d.id
 left join customer_reversals v on v.document_id=d.id
 cross join lateral (select (count(*)+count(rv.id))::int n,coalesce(sum(a.amount) filter(where rv.id is null),0) total
 from customer_documents a join customer_reviews ar on ar.document_id=a.id left join customer_reversals rv on rv.document_id=a.id
 where ar.approved and a.source_id=d.id) used
 cross join lateral (select coalesce(sum(version-1),0)::int n,
 coalesce(sum(amount) filter(where state in ('AUTHORIZED','PAID')),0) total
 from customer_action_status where document_id=d.id and kind='REFUND' and state in ('AUTHORIZED','PAID','CANCELLED')) refunds;

create view return_capacity as
 select l.trade_id "invoiceId",l.sku "skuId",l.quantity-coalesce((
 select sum((x->>'quantity')::int)::int from customer_action_status a cross join lateral jsonb_array_elements(a.lines) x
 where a.invoice_id=l.trade_id and a.state='POSTED' and x->>'skuId'=l.sku),0) units,
 (l.quantity*l.unit_paise-coalesce((select sum(n.amount) from customer_note_lines n
 join customer_balances d on d.id=n.document_id where d.state='POSTED' and d.invoice_id=l.trade_id and n.sku=l.sku),0))::bigint "netPaise",
 l.cost_paise cost
 from trade_lines l join trade t on t.id=l.trade_id where t.confirmed_by is not null and t.channel<>'ROUTED';

create view customer_action_register as
 select a.id,a.kind,a.reference,a.reason,a.proof,a.maker,a.created,a.reviewer,a.decision,a.state,a.version,
 a.finished_by "finishedBy",a.bank_reference "bankReference",a.completion,n.reference "creditNote",
 a.amount::float8 "amountPaise",coalesce(t.reference,d.reference) original,coalesce(t.debtor,d.debtor) debtor,a.lines
 from customer_action_status a left join trade t on t.id=a.invoice_id left join customer_documents d on d.id=a.document_id
 left join customer_documents n on n.id=a.credit_note;
