create table set_prices (
 id uuid primary key, recipe text not null references recipes,
 rate_bps int not null check(rate_bps between 0 and 9999),
 reason text not null, creator text not null references users,
 created timestamptz not null default clock_timestamp(),
 reviewer text references users, decided timestamptz, approved boolean,
 check (creator <> reviewer),
 check ((reviewer is null) = (approved is null) and (decided is null) = (approved is null))
);
create unique index one_pending_price on set_prices(recipe) where approved is null;
create index latest_set_price on set_prices(recipe,decided desc) where approved;
create function guard_set_price() returns trigger language plpgsql as $$
begin
 if tg_op='DELETE' or old.decided is not null or new.decided is null
    or (new.id,new.recipe,new.rate_bps,new.reason,new.creator,new.created)
       is distinct from (old.id,old.recipe,old.rate_bps,old.reason,old.creator,old.created) then
   raise exception 'Set price history is immutable';
 end if;
 return new;
end $$;
create trigger retain_set_price before update or delete on set_prices
 for each row execute function guard_set_price();
