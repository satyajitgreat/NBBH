-- Shift-scoped expense vouchers. A request holds cash but posts nothing.
create table till_payouts(
 id uuid primary key, shift uuid not null references shifts,
 reference text unique not null, payee text not null, amount bigint not null check(amount>0),
 reason text not null, requested timestamptz not null default clock_timestamp()
);
create index payout_shift on till_payouts(shift);
create table payout_reviews(
 payout uuid primary key references till_payouts, reviewer text not null references users,
 approved boolean not null, reason text not null, reviewed timestamptz not null default clock_timestamp()
);
create table payout_results(
 payout uuid primary key references payout_reviews, actor text not null references users,
 paid boolean not null, proof text unique, reason text not null, journal_id bigint unique references journal,
 completed timestamptz not null default clock_timestamp(),
 check(paid=(proof is not null) and paid=(journal_id is not null))
);
create table shift_reviews(
 shift uuid references shifts, revision int check(revision>0), actor text not null references users,
 action text not null check(action in ('TAKE','NOTE','FINDING','RETURN','SIGN','REOPEN')),
 reason text not null, proof text not null, attempt int not null, expected bigint not null,
 counted bigint not null, recorded timestamptz not null default clock_timestamp(), primary key(shift,revision)
);
create trigger keep_payout before update or delete on till_payouts for each row execute function immutable_record();
create trigger keep_payout_review before update or delete on payout_reviews for each row execute function immutable_record();
create trigger keep_payout_result before update or delete on payout_results for each row execute function immutable_record();
create trigger keep_shift_review before update or delete on shift_reviews for each row execute function immutable_record();

create view payout_register as
 select p.*,s.loc,s.uid,r.reviewer,r.reason decision,r.reviewed,f.actor,f.paid,f.reason outcome,f.completed,f.proof,
 f.journal_id::text "journalId",p.amount::float8 "amountPaise",
 1+(r.payout is not null)::int+(f.payout is not null)::int version,
 case when f.paid then 'PAID' when not f.paid then 'CANCELLED' when r.approved then 'AUTHORIZED'
 when not r.approved then 'DECLINED' else 'PENDING' end state
 from till_payouts p join shifts s on s.id=p.shift left join payout_reviews r on r.payout=p.id
 left join payout_results f on f.payout=p.id;

create function payout_total(drawer uuid,reserve_pending boolean) returns bigint language sql stable as $$
 select coalesce(sum(amount),0)::bigint from payout_register where shift=drawer
 and (paid or (reserve_pending and state in ('PENDING','AUTHORIZED')))
$$;
create or replace view drawer_control as
 select s.*,cash_net(id,false) transfers,
 case when counted is not null then opening+cash_net(id,false)-payout_total(id,false)+coalesce((select sum(amount-card) from receipts where shift=s.id),0)
 -coalesce((select sum(amount) from return_drawers where refund_shift=s.id and approved is not null),0)
 -coalesce((select sum(amount) from pos_cancellations where shift=s.id),0) end expected,payout_total(id,false) payouts
 from shifts s;
create or replace function refund_capacity(drawer uuid, pickup uuid, return_id uuid) returns bigint
language sql stable as $$
 select opening+cash_net(drawer,true)-payout_total(drawer,true)+coalesce((select sum(amount-card) from receipts where shift=s.id),0)
 -coalesce((select sum(amount) from pos_cancellations where shift=s.id),0)
 -coalesce((select sum(amount) from pending_pickup_refunds where paying_shift=s.id and invoice is distinct from pickup),0)
 -coalesce((select sum(amount) from return_drawers where refund_shift=s.id and id is distinct from return_id
    and (approved is not null or expires>now())),0)
 from shifts s where s.id=drawer and closed is null
$$;


-- Preserve a discrepancy even if a later count balances.
create view shift_control as
 select s.*,c.attempt,coalesce(c.total,s.counted) latest,
 (s.counted<>s.expected or exists(select from drawer_counts x where x.shift=s.id and x.total<>s.expected)) discrepancy,
 c.attempt+coalesce(e.revision,0)+1 version, owner.actor investigator,
 case when e.action='SIGN' then 'SIGNED'
      when e.action='FINDING' and e.attempt=c.attempt then 'REVIEW'
      when owner.actor is not null then 'INVESTIGATING'
      when s.counted<>s.expected or exists(select from drawer_counts x where x.shift=s.id and x.total<>s.expected) then 'OPEN'
      else 'READY' end status,
 array(select h.reference from cash_handover h where h.sender=s.id and h.recipient is null and h.accepted
 and not exists(select from deposit_members m join deposit_reviews r using(deposit)
 join bank_remaining b on b.id=r.journal_id where m.move_id=h.id and r.approved and b.available=0)
 order by h.number) unmatched
 from drawer_control s
 cross join lateral(select coalesce(max(attempt),0) attempt,(array_agg(total order by attempt desc))[1] total from drawer_counts where shift=s.id)c
 left join lateral(select * from shift_reviews where shift=s.id order by revision desc limit 1)e on true
 left join lateral(select actor from shift_reviews where shift=s.id and action='TAKE' order by revision desc limit 1)owner on true
 where s.closed is not null and s.counted is not null;
-- The original deposit and signed bank evidence stay immutable.
create table deposit_corrections(
 id uuid primary key, deposit uuid not null references deposit_reviews,
 reference text unique not null,maker text not null references users,reason text not null,
 created timestamptz not null default clock_timestamp()
);
create index correction_deposit on deposit_corrections(deposit);
create table deposit_decisions(
 request uuid primary key references deposit_corrections,approved boolean not null,
 reviewer text not null references users,reason text not null,adjustment bigint unique references journal,
 reviewed timestamptz not null default clock_timestamp(),check(approved=(adjustment is not null))
);
create trigger keep_deposit_correction before update or delete on deposit_corrections for each row execute function immutable_record();
create trigger keep_deposit_decision before update or delete on deposit_decisions for each row execute function immutable_record();
create view deposit_changes as
 select c.*,r.approved,r.reviewer,r.reason decision,r.reviewed,r.adjustment::text adjustment,
 d.journal_id,1+(r.request is not null)::int version
 from deposit_corrections c join deposit_reviews d using(deposit) left join deposit_decisions r on r.request=c.id;
create or replace view mapped_book as select j.*,r.account,r.rail from bank_book j left join current_routes r on r.journal_id=j.id
 where not exists(select from bank_fees f where f.journal_id=j.id)
 and not exists(select from bank_reversals f where f.adjustment=j.id)
 and not exists(select from bank_change_reviews f where f.adjustment=j.id)
 and not exists(select from deposit_changes c where c.approved is not false and c.journal_id=j.id)
 and not exists(select from deposit_decisions d where d.adjustment=j.id);
