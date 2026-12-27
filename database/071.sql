create table counter_exchanges(
 request uuid primary key references refunds, replacement text not null references products,
 quote uuid not null unique references quotes, total bigint not null check(total>0)
);
create table counter_reviews(
 request uuid primary key references refunds, reviewer text not null references users(uid),
 approved boolean not null,reason text not null, reviewed timestamptz not null default clock_timestamp()
);
create table counter_replacements(
 request uuid primary key references counter_exchanges,invoice uuid unique not null references invoices,
 difference bigint not null, posted timestamptz not null default clock_timestamp()
);
do $$ declare t text; begin
 foreach t in array array['counter_exchanges','counter_reviews','counter_replacements'] loop
 execute format('create trigger retain_return before update or delete on %I for each row execute function immutable_record()',t);
 end loop;
end $$;
