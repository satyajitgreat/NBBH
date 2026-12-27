-- A report from a phone is never a tender, a receipt or a stock movement.
create table counter_claims(
 id uuid primary key,grant_id uuid not null references offline_grants,
 reference text not null check(reference ~ '^[0-9]{12}$'),amount bigint not null check(amount>0),
 observed timestamptz not null,received timestamptz not null default clock_timestamp()
);
create index counter_claim_reference on counter_claims(reference);
create table claim_findings(
 id uuid primary key,claim uuid not null references counter_claims,revision int not null check(revision>0),
 maker text not null references users,action text not null check(action in ('NO_DEBIT','RETURNED','DUPLICATE')),
 related uuid references counter_claims,proof text not null,reason text not null,
 created timestamptz not null default clock_timestamp(),unique(claim,revision),
 check((action='DUPLICATE')=(related is not null)),check(related<>claim)
);
create table claim_checks(
 finding uuid primary key references claim_findings,reviewer text not null references users,
 approved boolean not null,decision text not null,proof text unique,reference text unique,
 reviewed timestamptz not null default clock_timestamp(),check(approved=(proof is not null))
);
do $$ declare t text;begin
 foreach t in array array['counter_claims','claim_findings','claim_checks'] loop
 execute format('create trigger retain_claim before update or delete on %I for each row execute function immutable_record()',t);
 end loop;
end $$;
create view counter_claim_status as
 select c.id,c.reference,c.amount::float8 "amountPaise",c.observed,c.received,g.uid,g.loc,g.shift,c.grant_id,
 (select count(*)::int from counter_claims s where s.reference=c.reference) reports,
 coalesce(f.revision,0)+1+(k.finding is not null)::int version, f.id finding,f.action,f.related,f.proof,f.reason,f.maker,k.reviewer,k.approved,k.decision
 from counter_claims c join offline_grants g on g.id=c.grant_id
 left join lateral (select * from claim_findings where claim=c.id order by revision desc limit 1) f on true
 left join claim_checks k on k.finding=f.id;
