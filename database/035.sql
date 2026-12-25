-- Split counter tenders (manual card evidence) and independent counter discount rules.
-- Pause writes before migration. Older clients insert receipts by position and will fail.
alter table receipts add column card bigint not null default 0 check(card>=0);
alter table receipts add constraint receipt_card_limit check(card<=amount);
create table receipt_tenders (
 receipt uuid not null references receipts,
 seq int not null check(seq between 1 and 2),
 kind text not null check(kind in ('CASH','CARD')),
 amount bigint not null check(amount>0),
 reference text,
 primary key(receipt,seq),
 check ((kind='CARD') = (reference is not null)),
 check (reference is null or length(reference) between 1 and 100)
);
create trigger retain_receipt_tender before update or delete on receipt_tenders
 for each row execute function immutable_record();
-- Earlier receipts were cash only. Keep their recorded cash tendered amount.
insert into receipt_tenders(receipt,seq,kind,amount)
 select id,1,'CASH',tender from receipts where tender>0;

create table counter_discounts (
 id uuid primary key,
 loc text not null,
 kind text not null check(kind in ('PERCENT','AMOUNT')),
 value bigint not null check(value>=0 and ((kind='PERCENT' and value<=5000) or (kind='AMOUNT' and value<=1000000000000))),
 minimum_paise bigint not null default 0 check(minimum_paise>=0),
 reason text not null,
 creator text not null references users,
 created timestamptz not null default clock_timestamp(),
 reviewer text references users,
 decided timestamptz,
 approved boolean,
 check (creator<>reviewer),
 check ((reviewer is null)=(approved is null) and (decided is null)=(approved is null))
);
create unique index one_pending_counter_discount on counter_discounts(loc) where approved is null;
create index latest_counter_discount on counter_discounts(loc,decided desc) where approved;
create function guard_counter_discount() returns trigger language plpgsql as $$
begin
 if tg_op='DELETE' or old.decided is not null or new.decided is null
    or (new.id,new.loc,new.kind,new.value,new.minimum_paise,new.reason,new.creator,new.created)
       is distinct from (old.id,old.loc,old.kind,old.value,old.minimum_paise,old.reason,old.creator,old.created) then
   raise exception 'Counter discount history is immutable';
 end if;
 return new;
end $$;
create trigger retain_counter_discount before update or delete on counter_discounts
 for each row execute function guard_counter_discount();

-- Drawer cash excludes recorded card tenders. Refunds stay cash-only from the drawer.
create or replace function refund_capacity(drawer uuid, pickup uuid, return_id uuid) returns bigint
language sql stable as $$
 select opening+coalesce((select sum(amount-card) from receipts where shift=s.id),0)
 -coalesce((select sum(amount) from pos_cancellations where shift=s.id),0)
 -coalesce((select sum(amount) from pending_pickup_refunds where paying_shift=s.id and invoice is distinct from pickup),0)
 -coalesce((select sum(amount) from return_drawers where refund_shift=s.id and id is distinct from return_id
    and (approved is not null or expires>now())),0)
 from shifts s where s.id=drawer and closed is null
$$;
