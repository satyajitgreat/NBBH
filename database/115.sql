-- Freeze references to the last passed opening for each sampled bag.
-- Never copy a raw security serial or disclose it to the other observer.
-- Historical counts did not collect separate serial observations.
alter table seal_counts add column witnesses jsonb
  check (witnesses is null or jsonb_typeof(witnesses)='array');
alter table seal_readings add column serial_issues text[];

create or replace view seal_status as
select c.id,c.loc,c.reference,c.counter,c.expected,c.cutoff,c.created,
 a.scanned initial,b.scanned verification,b.actor reviewer,
 coalesce(b.outcome,a.outcome,'OPEN') state,coalesce(b.reason,a.reason) reason,
 case when b.pass is not null then 3 when a.pass is not null then 2 else 1 end version,
 c.witnesses,a.serial_issues initial_issues,b.serial_issues verification_issues
from seal_counts c left join seal_readings a on a.count_id=c.id and a.pass=1
 left join seal_readings b on b.count_id=c.id and b.pass=2;

create view blind_count_drift as
select c.id from seal_status c
where c.witnesses is not null and c.state='MATCHED' and (
 c.reviewer is null or c.counter=c.reviewer
 or cardinality(c.initial_issues) is distinct from 0
 or cardinality(c.verification_issues) is distinct from 0
 or cardinality(c.initial)<>cardinality(c.expected) or not (c.initial @> c.expected)
 or cardinality(c.verification)<>cardinality(c.expected) or not (c.verification @> c.expected)
 or exists (
    select from jsonb_array_elements(c.witnesses) w
    left join sample_checks k on k.sample=(w->>'sample')::uuid and k.attempt=(w->>'attempt')::int
    left join bag_samples s on s.id=k.sample
    where k.passed is not true or s.selected is distinct from w->>'bag'
       or not(s.selected=any(c.expected))
 )
);
