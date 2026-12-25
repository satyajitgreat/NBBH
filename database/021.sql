-- Existing orders are their own first line. Only this row owns the external
-- reference, invoice identity and optimistic lock for the whole document.
alter table procurement add column parent_id uuid references procurement;
alter table procurement add constraint child_invoice_on_header check(parent_id is null or (parent_id<>id and invoice is null));
create unique index po_distinct_sku on procurement(coalesce(parent_id,id),sku);
create index po_children on procurement(parent_id) where parent_id is not null;
alter table receiving_notes add column document_ref text;
create index receipt_document on receiving_notes(document_ref);

alter table physical_counts drop constraint physical_counts_state_check;
alter table physical_counts add check(state in ('OPEN','STALE','MATCHED','REVIEW','CONFIRMED','INVESTIGATE','ADJUSTED','RECOUNT'));
create table count_decisions(
 count_id uuid primary key references physical_counts,
 actor text not null references users, reason text not null, decided timestamptz not null default now(),
 outcome text not null check(outcome in ('ADJUSTED','RECOUNT')),
 delta integer not null, cost bigint, replacement uuid unique references physical_counts,
 check((outcome='ADJUSTED' and delta<>0 and cost is not null and cost>0 and replacement is null)
    or (outcome='RECOUNT' and delta=0 and cost is null and replacement is not null))
);
create trigger keep_count_decision before update or delete on count_decisions for each row execute function immutable_record();
create function protect_count_evidence() returns trigger language plpgsql as $$
begin
 if tg_op='DELETE' or old.state not in ('OPEN','REVIEW','INVESTIGATE')
 or (new.id,new.loc,new.sku,new.counter,new.cutoff,new.expected,new.created)
    is distinct from (old.id,old.loc,old.sku,old.counter,old.cutoff,old.expected,old.created)
 or (old.counted is not null and new.counted is distinct from old.counted)
 or (old.reviewer is not null and (new.reviewer,new.recount,new.reason) is distinct from (old.reviewer,old.recount,old.reason))
 then raise exception 'Protected physical count'; end if;
 return new;
end$$;
create trigger retain_physical_counts before update or delete on physical_counts for each row execute function protect_count_evidence();
