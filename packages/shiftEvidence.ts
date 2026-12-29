// Corrections reopen the accounting review, never the physical count.
// Preserve the checks on earlier signatures after a new reviewer signs.
// Embed only with the shift_control alias sc. The predicate is true on drift.
export const shiftDrift = `(
 (sc.status is not distinct from 'SIGNED' and cardinality(sc.unmatched)>0)
 or exists (
   select from shift_reviews r
   left join shift_reviews prev on prev.shift=r.shift and prev.revision=r.revision-1
   where r.shift=sc.id and (
     (r.revision>1 and prev.revision is null)
     or (r.action='REOPEN' and (prev.action is distinct from 'SIGN'
       or r.attempt<>sc.attempt or r.counted<>sc.latest or r.expected<>sc.expected))
     or (prev.action='SIGN' and r.action<>'REOPEN')
     or (r.action='SIGN' and (
       r.attempt<>sc.attempt or r.expected<>sc.expected or r.counted<>sc.latest or r.actor=sc.uid
       or exists(select from drawer_counts c where c.shift=sc.id and c.actor=r.actor)
       or exists(select from shift_reviews h where h.shift=sc.id and h.revision<r.revision
         and h.actor=r.actor and h.action in ('TAKE','NOTE','FINDING'))
       or (sc.discrepancy and (prev.action is distinct from 'FINDING'
         or prev.attempt<>r.attempt or prev.counted<>r.counted or prev.expected<>r.expected))
     ))
   )
 ))`;

export const signoffDriftSQL = `select count(*) from shift_control sc where ${shiftDrift}`;
