create table import_revisions(
 batch uuid references imports, version integer check(version>0), author text not null,
 hash text unique not null, original text not null, items jsonb not null, reason text not null,
 primary key(batch,version)
);
insert into import_revisions select id,1,uid,hash,original,items,'Initial submission' from imports;
create trigger preserve_import_revision before update or delete on import_revisions
 for each row execute function immutable_record();
