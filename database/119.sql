-- A reviewed school proposal is also the initial books-only agreement.
-- Explicit replacements use the normal independent agreement revision flow.
create function register_school_terms(proposal uuid) returns void language sql as $$
  with agreement as (
    insert into accounting_requests(id,reference,maker,reason,starts,ends,school,bps,payee)
    select p.id,'SCHOOL-'||upper(p.id::text),p.proposer,p.reason,
      (d.decided at time zone 'Asia/Kolkata')::date,date '9999-12-31',p.code,
      p.commission_bps,case when length(p.name)<=100 then p.name end
    from school_proposals p join school_decisions d on d.request=p.id
    where p.id=proposal and d.approved and d.reviewer<>p.proposer and p.commission_bps>0
      and not exists(select from fee_versions f where p.code=f.school or p.code=any(f.additional))
    returning id
  )
  insert into accounting_reviews(request_id,reviewer,approved,reason)
  select a.id,d.reviewer,true,d.reason from agreement a join school_decisions d on d.request=a.id
$$;

-- Install terms prospectively on upgrade. Never post past fees again.
select register_school_terms(request) from school_decisions where approved;
