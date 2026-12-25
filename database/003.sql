alter table events add column version integer not null default 1;
create table consignments(
 id uuid primary key, reference text unique not null, sku text not null references products,
 origin text not null, destination text not null, expected_at timestamptz not null,
 sender text not null references users, quantity int not null check(quantity>0),
 received int not null default 0 check(received>=0 and received<=quantity),
 version int not null default 1, created timestamptz not null default now(),
 check(origin<>destination)
);
create table procurement(
 id uuid primary key, reference text unique not null, sku text not null references products,
 publisher text not null references publishers, destination text not null, expected_at timestamptz not null,
 creator text not null references users, approver text references users, approved_at timestamptz,
 quantity int not null check(quantity>0),unit_cost bigint not null check(unit_cost>0),
 received int not null default 0 check(received>=0 and received<=quantity),
 invoice text, invoice_date date, fiscal_year int, invoiced int check(invoiced>0), invoice_cost bigint check(invoice_cost>0),
 matched_at timestamptz, version int not null default 1,created timestamptz not null default now(),
 check(creator<>approver),unique(publisher,fiscal_year,invoice)
);
create table receiving_notes(
 reference text primary key, transfer_id uuid references consignments, po_id uuid references procurement,
 quantity integer not null check(quantity>0), receiver text not null references users, at timestamptz not null default now(),
 check(num_nonnulls(transfer_id,po_id)=1)
);
create trigger preserve_receipt before update or delete on receiving_notes for each row execute function immutable_record();
create table physical_counts(
 id uuid primary key,loc text not null,sku text not null references products, counter text not null references users,
 cutoff bigint not null, expected int not null, counted int check(counted>=0), reviewer text references users,
 recount int check(recount>=0), reason text, created timestamptz not null default now(),
 state text not null default 'OPEN' check(state in ('OPEN','STALE','MATCHED','REVIEW','CONFIRMED','INVESTIGATE')),
 version int not null default 1,check(reviewer<>counter)
);
create unique index count_once on physical_counts(loc,sku) where state in ('OPEN','REVIEW');
create index movement_cutoff on moves(loc,sku,id desc);
create index consignment_arrivals on consignments(destination,sku,expected_at) where received<quantity;
create index purchase_arrivals on procurement(destination,sku,expected_at) where approver is not null and received<quantity;
create view scheduled_supply as
 select destination,sku,expected_at,quantity-received remaining from consignments where received<quantity
 union all select destination,sku,expected_at,quantity-received from procurement where received<quantity and approver is not null;
alter table policy add column needed_by timestamptz;
alter table shortages add column timely integer not null default 0;
alter table shortages add column uncertain integer not null default 0;
