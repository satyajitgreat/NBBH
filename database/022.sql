create table invoice_corrections(
 id uuid primary key, purchase_id uuid not null references procurement, proposer text not null references users,
 document text not null, reason text not null, original jsonb not null, corrected jsonb not null,
 created timestamptz not null default now(),unique(purchase_id,document)
);
create table invoice_reviews(
 correction uuid primary key references invoice_corrections, reviewer text not null references users,
 approved boolean not null, reason text not null, decided timestamptz not null default now()
);
create trigger retain_invoice_correction before update or delete on invoice_corrections for each row execute function immutable_record();
create trigger retain_invoice_review before update or delete on invoice_reviews for each row execute function immutable_record();
create view pending_invoice_corrections as select c.* from invoice_corrections c
 where not exists(select 1 from invoice_reviews r where r.correction=c.id);
