import type { DB } from "./core.js";
// Count operational items separately. The same funds can be referenced by
// several incidents, so summing this list would overstate monetary exposure.
export async function serviceBacklog(db: DB) {
  const items = await db.all(`with issues as (
 select o.event loc,'GUEST_DISPUTE' kind,g.id::text id,o.id::text document,g.created since,null::timestamptz deadline,'Event reviewer' owner
 from guest_disputes g join orders o on o.id=g.order_id left join guest_resolutions r on r.dispute=g.id where r.dispute is null
 union all
 select o.event,'GUEST_ACCESS',g.id::text,o.id::text,g.created,null,'Second administrator'
 from guest_access_requests g join orders o on o.id=g.order_id left join guest_access_decisions d on d.request=g.id where d.request is null
 union all
 select o.event,case when d.approved then 'GUEST_PAYOUT' else 'GUEST_REFUND' end,c.id::text,c.receipt::text,c.created,null,
 case when d.approved then 'Cashier' else 'Event reviewer' end
 from guest_cases c join orders o on o.id=c.order_id left join guest_decisions d on d.case_id=c.id left join guest_refunds p on p.case_id=c.id
 where d.approved is not false and p.case_id is null
 union all
 select h.loc,case when state='AUTHORIZED' then 'EXCHANGE' when state='REVIEW' then 'RETURN_REVIEW' when h."attestationId" is not null and h."attestationApproved" is null then 'PAYOUT_REVIEW' else 'PAYOUT_PROOF' end,
 h.id::text,h.receipt::text,h.posted,case when state<>'POSTED' then h.expires end,
 case when state='REVIEW' then 'Administrator' when state='POSTED' and h."attestationId" is not null and h."attestationApproved" is null then 'Second administrator' else h.uid end
 from payout_history h where h.state in ('POSTED','AUTHORIZED','REVIEW')
 union all
 select loc,'COUNTER_UPI',id::text,reference,received,null,case when finding is not null and approved is null then 'Second administrator' else 'Administrator' end
 from counter_claim_status where approved is not true
 union all
 select o.event,'PAYMENT_HOLD',o.id::text,o.id::text,
 least((select min(received) from payment_evidence where order_id=o.id),
       (select min(received) from payment_conflicts where order_id=o.id)),o.deadline,'Payment administrator'
 from orders o where o.state='APPROVED' and outstanding_payment(o.id)
 )
 select *,coalesce(deadline<=now(),false) overdue,coalesce(since<=now()-interval '24 hours',false) aged
 from issues order by overdue desc,aged desc,deadline asc nulls last,since asc nulls last,id`);
  return { items };
}
