-- Serialized with guest cash collection. A signed callback cannot silently
-- change a pending review or reuse a provider event with a different body.
create function lock_payment_order() returns trigger language plpgsql as $$
begin
 perform id from orders where id=new.order_id for update;
 perform pg_advisory_xact_lock(hashtextextended(new.payment_id,87070));
 return new;
end $$;
create trigger payment_order_lock before insert on payment_evidence for each row execute function lock_payment_order();
create table payment_conflicts(
 event_id text references payment_evidence, payment_id text not null,order_id uuid not null,
 body_hash text not null, raw_body text not null,signed_at bigint not null,signature text not null,
 received timestamptz not null default clock_timestamp(),primary key(event_id,body_hash)
);
create trigger conflict_lock before insert on payment_conflicts for each row execute function lock_payment_order();
create table payment_cases(
 id uuid primary key,payment_id text not null, fingerprint text not null,maker text not null references users(uid),
 action text not null check(action in ('ESCALATE','NO_DEBIT','REVERSAL_VERIFIED','BANK_MATCHED')),
 reference text not null,reason text not null, net bigint not null,fee bigint not null,
 snapshot jsonb not null,created timestamptz not null default clock_timestamp()
);
create index payment_case_lookup on payment_cases(payment_id,created desc);
create table payment_decisions(
 case_id uuid primary key references payment_cases,reviewer text not null references users(uid),
 approved boolean not null,reason text not null,reviewed timestamptz not null default clock_timestamp(),
 bank_proof text unique
);
do $$ declare t text; begin
 foreach t in array array['payment_conflicts','payment_cases','payment_decisions'] loop
 execute format('create trigger preserve_case before update or delete on %I for each row execute function immutable_record()',t);
 end loop;
end $$;
create view payment_status as
with details as (
 select r.payment_id,r.order_id,r.amount,r.settlement,r.order_state,
 case when c.n>0 then 'EVENT_CONFLICT'
 when r.status in ('BANK_REVIEW','AWAITING_SETTLEMENT') and o.deadline<=now() then 'LATE_OR_CLOSED'
 else r.status end status,
 h.timeline,c.n conflicts,c.hashes,
 (select count(distinct payment_id) from payment_evidence where settlement=r.settlement) batch_size
 from payment_review r left join orders o on o.id=r.order_id
 cross join lateral (select jsonb_agg(jsonb_build_object('event',event_id,'kind',kind,'amount',amount::text,
 'order',order_id,'occurred',extract(epoch from occurred)::float8,'received',extract(epoch from received)::float8)
 order by received,event_id) timeline from payment_evidence where payment_id=r.payment_id) h
 cross join lateral (select count(*)::int n,jsonb_agg(f.body_hash order by f.event_id,f.body_hash) hashes
 from payment_conflicts f join payment_evidence e using(event_id) where e.payment_id=r.payment_id or f.payment_id=r.payment_id) c
)
select d.*,encode(sha256(convert_to(to_jsonb(d)::text,'utf8')),'hex') fingerprint from details d;
create index payment_batch_idx on payment_evidence(settlement) where settlement is not null;
