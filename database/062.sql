-- Operational staging only. Goods, journals, holds and transfers use existing ERP services.
create table dock_loads(
 id uuid primary key, purchase_id uuid not null references procurement(id),
 carrier text not null, lr text not null, mode text not null check(mode in ('DELIVERY','PICKUP')),
 eta timestamptz not null, cartons int not null check(cartons between 1 and 500),
 actor text not null references users(uid), created timestamptz not null default now()
);
create unique index dock_waybill on dock_loads(upper(carrier),upper(lr),purchase_id);
create table dock_cartons(
 id uuid primary key, load_id uuid not null references dock_loads, ordinal int not null,
 unique(load_id,ordinal)
);
create table dock_checks(
 carton uuid primary key references dock_cartons,
 reference text unique not null, actor text not null references users(uid),
 lines jsonb not null, exceptions jsonb not null, checked_at timestamptz not null default now()
);
create table sort_bins(
 id uuid primary key, loc text not null, label text not null, recipe text not null references recipes,
 sets int not null check(sets between 1 and 10000), due date not null, actor text not null references users(uid),
 unique(loc,label),unique(loc,recipe)
);
create table sort_log(
 id uuid primary key, loc text not null, sku text not null references products, actor text not null references users,
 carton uuid references dock_checks, bin uuid references sort_bins, quantity int not null check(quantity>0),
 action text not null check(action in ('STAGE','PLACE','SHELF','PICK','RELEASE','SEND')),
 reason text not null, created timestamptz not null default clock_timestamp(),
 check((carton is not null)=(action in ('STAGE','PLACE','SHELF'))),
 check((bin is not null)=(action in ('PLACE','PICK','RELEASE','SEND')))
);
create index sort_log_carton on sort_log(carton,sku);
create index sort_log_bin on sort_log(bin,sku);
create index sort_log_location on sort_log(loc,sku);
do $$ declare t text; begin
 foreach t in array array['dock_loads','dock_cartons','dock_checks','sort_bins','sort_log'] loop
  execute format('create trigger protect before update or delete on %I for each row execute function immutable_record()',t);
 end loop;
end $$;
