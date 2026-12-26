-- Old reversals unwound every original split. New ones retain the exact invoice offsets.
create table reversal_splits(
 action_id uuid references customer_actions, trade_id uuid references trade,
 amount bigint not null check(amount>0), primary key(action_id,trade_id)
);
insert into reversal_splits select r.id,s.trade_id,s.amount from customer_reversals r join customer_splits s using(document_id);
create trigger retain_reversal_split before update or delete on reversal_splits for each row execute function immutable_record();
create view reversal_totals as
 select r.document_id,count(*)::int n,sum(a.amount)::bigint principal,
 sum(a.amount-coalesce((select sum(amount) from reversal_splits where action_id=r.id),0)) unused
 from customer_reversals r join customer_actions a using(id) group by r.document_id;
create or replace view posted_splits as
 select s.document_id,s.trade_id,(s.amount-x.offsets)::bigint amount,d.debtor,d.kind,d.reference,r.posted
 from customer_splits s join customer_reviews r using(document_id) join customer_documents d on d.id=s.document_id
 cross join lateral(select coalesce(sum(u.amount),0) offsets from reversal_splits u join customer_reversals v on v.id=u.action_id
 where v.document_id=s.document_id and u.trade_id=s.trade_id)x
 where r.approved and s.amount>x.offsets;
create or replace view customer_balances as
 select d.*,r.reviewer,r.reason decision,r.posted,
 case when v.principal=d.amount then 'REVERSED' when r.approved then 'POSTED' when not r.approved then 'REJECTED' else 'PENDING' end state,
 1+(r.approved is not null)::int+used.n+refunds.n+coalesce(v.n,0) version,
 case when r.approved and d.kind<>'APPLY' and coalesce(v.principal,0)<d.amount then
 d.amount-coalesce((select sum(s.amount) from customer_splits s where s.document_id=d.id),0)-coalesce(v.unused,0)-used.total-refunds.total
 else 0 end remaining
 from customer_documents d left join customer_reviews r on r.document_id=d.id
 left join reversal_totals v on v.document_id=d.id
 cross join lateral (select (count(*)+count(rv.id))::int n,coalesce(sum(a.amount) filter(where rv.id is null),0) total
 from customer_documents a join customer_reviews ar on ar.document_id=a.id left join customer_reversals rv on rv.document_id=a.id
 where ar.approved and a.source_id=d.id) used
 cross join lateral (select coalesce(sum(version-1),0)::int n,
 coalesce(sum(amount) filter(where state in ('AUTHORIZED','PAID')),0) total
 from customer_action_status where document_id=d.id and kind='REFUND' and state in ('AUTHORIZED','PAID','CANCELLED')) refunds;

create or replace view customer_register as
 select d.id,d.version,d.kind||'-'||d.number "number",d.debtor,d.kind,d.reference,d.state,d.reason,d.proof,d.maker,d.created,
 d.reviewer,d.posted,d.decision,src.reference source,t.reference invoice,d.amount::float8 "amountPaise",d.remaining::float8 "remainingPaise",
 coalesce((select jsonb_agg(jsonb_build_object('invoiceId',s.trade_id,'reference',i.reference,'amountPaise',s.amount) order by i.reference)
 from customer_splits s join trade i on i.id=s.trade_id where s.document_id=d.id),'[]') allocations,
 coalesce((select jsonb_agg(jsonb_build_object('skuId',l.sku,'amountPaise',l.amount) order by l.sku)
 from customer_note_lines l where l.document_id=d.id),'[]') lines,
 (d.amount-coalesce((select principal from reversal_totals where document_id=d.id),0))::float8 "principalPaise"
 from customer_balances d left join customer_documents src on src.id=d.source_id left join trade t on t.id=d.invoice_id;
create or replace view reversal_options as
 select b.id row_id,j.id journal_id,o.id original,j.amount-b.amount refund,c.journal_id prior_journal
 from bank_rows b join bank_batches h on h.id=b.batch_id
 join bank_remaining j on j.account=h.account and j.rail=b.rail and j.direction='OUT' and j.reference=b.reference
 and j.available=j.amount and j.reversal_of is not null
 join bank_rows o on o.reference=b.reversal_of and o.direction='IN' and o.rail=b.rail and o.booked<=b.booked
 join bank_batches oh on oh.id=o.batch_id and oh.account=h.account
 join bank_reviews v on v.row_id=o.id
 join live_bank_claims c on c.row_id=o.id
 join customer_reversals reversal on reversal.id::text=j.source
 join bank_book prior on prior.id=c.journal_id and prior.reference=j.reversal_of and prior.amount>=j.amount and prior.source=reversal.document_id::text
 where (select sum(amount) from live_bank_claims where journal_id=c.journal_id)=prior.amount
 and j.amount-b.amount between 0 and v.fee-coalesce((select sum(r.refund) from bank_reversals r
 join live_bank_claims l on l.row_id=r.row_id where r.original=o.id),0)
;

-- A null destination represents an administrator's numbered safe drop.
create table cash_moves(
 id uuid primary key, number bigserial unique, reference text unique not null,
 sender uuid not null references shifts, recipient uuid references shifts,
 amount bigint not null check(amount>0), reason text not null, created timestamptz not null default clock_timestamp(),
 check(sender<>recipient)
);
create table cash_signatures(
 move_id uuid primary key references cash_moves, signer text not null references users,
 accepted boolean not null, reason text not null, signed timestamptz not null default clock_timestamp()
);
create table drawer_counts(
 shift uuid references shifts, attempt int check(attempt>0), actor text not null references users,
 pieces jsonb not null, total bigint not null check(total>=0), reason text not null,
 recorded timestamptz not null default clock_timestamp(),primary key(shift,attempt)
);
create trigger retain_cash_move before update or delete on cash_moves for each row execute function immutable_record();
create trigger retain_cash_signature before update or delete on cash_signatures for each row execute function immutable_record();
create trigger retain_drawer_count before update or delete on drawer_counts for each row execute function immutable_record();
create table safe_deposits(
 id uuid primary key,reference text unique not null,maker text not null references users,
 reason text not null,loc text not null,amount bigint not null check(amount>0),
 created timestamptz not null default clock_timestamp()
);
create table deposit_members(
 deposit uuid references safe_deposits,move_id uuid references cash_moves,primary key(deposit,move_id)
);
create index deposit_move on deposit_members(move_id);
create table deposit_reviews(
 deposit uuid primary key references safe_deposits,reviewer text not null references users,
 approved boolean not null,reason text not null,journal_id bigint unique references journal,
 reviewed timestamptz not null default clock_timestamp(),check(approved=(journal_id is not null))
);
create trigger retain_deposit before update or delete on safe_deposits for each row execute function immutable_record();
create trigger retain_members before update or delete on deposit_members for each row execute function immutable_record();
create trigger retain_deposit_reviews before update or delete on deposit_reviews for each row execute function immutable_record();
create view deposit_register as
 select d.*,r.approved,r.reviewer,r.reason evidence,r.reviewed,r.journal_id::text "journalId",
 1+(r.deposit is not null)::int version,d.amount::float8 "amountPaise",
 array(select move_id from deposit_members where deposit=d.id order by move_id) members
 from safe_deposits d left join deposit_reviews r on r.deposit=d.id;
create index cash_from on cash_moves(sender);
create index cash_to on cash_moves(recipient);
create view cash_handover as
 select m.*,s.uid maker,s.loc,t.uid receiver,r.signer,r.accepted,r.signed,r.reason evidence,
 1+(r.move_id is not null)::int version from cash_moves m join shifts s on s.id=m.sender
 left join shifts t on t.id=m.recipient left join cash_signatures r on r.move_id=m.id;
create function cash_net(drawer uuid, reserve_pending boolean) returns bigint language sql stable as $$
 select coalesce(sum(case when sender=drawer then -amount else amount end),0)::bigint from cash_handover
 where (sender=drawer or recipient=drawer) and (accepted or (reserve_pending and sender=drawer and accepted is null))
$$;
create view drawer_control as
 select s.*,cash_net(id,false) transfers,
 case when counted is not null then opening+cash_net(id,false)+coalesce((select sum(amount-card) from receipts where shift=s.id),0)
 -coalesce((select sum(amount) from return_drawers where refund_shift=s.id and approved is not null),0)
 -coalesce((select sum(amount) from pos_cancellations where shift=s.id),0) end expected
 from shifts s;
create or replace function refund_capacity(drawer uuid, pickup uuid, return_id uuid) returns bigint
language sql stable as $$
 select opening+cash_net(drawer,true)+coalesce((select sum(amount-card) from receipts where shift=s.id),0)
 -coalesce((select sum(amount) from pos_cancellations where shift=s.id),0)
 -coalesce((select sum(amount) from pending_pickup_refunds where paying_shift=s.id and invoice is distinct from pickup),0)
 -coalesce((select sum(amount) from return_drawers where refund_shift=s.id and id is distinct from return_id
    and (approved is not null or expires>now())),0)
 from shifts s where s.id=drawer and closed is null
$$;
