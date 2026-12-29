import { familyConsentDrift } from "../packages/familyEvidence.ts";
// A valid pending request is ordinary work in progress. Only a strict close
// requires it to be complete. No customer identifiers leave these checks.
export const openGuestAccessSQL = `
select count(*) from guest_access_requests r
 left join guest_access_decisions d on d.request=r.id
 where d.request is null`;

const familyAccessCasesSQL = `
select distinct bad.id from (
  -- The order must match its hold or unredeemed approval. Older installations
  -- can have a slightly earlier order cutoff, never a later one.
  select o.id from orders o
    left join guest_access_requests r on r.id=o.assisted_request
    left join guest_access_decisions d on d.request=r.id
    left join guest_access_redemptions x on x.request=r.id
   where (o.assisted_request is null)<>(o.assisted_until is null)
      or (o.assisted_request is not null and (
          o.owner is not null or o.proof is not null or r.order_id is distinct from o.id
          or d.approved is not true or x.request is not null or o.assisted_until>d.valid_until))
      or (o.detail ? 'accessHold' and (
          o.detail->'accessHold' is distinct from 'true'::jsonb or o.proof is not null
          or o.state not in ('FUNDED','PART_RELEASED') or not exists (
            select from guest_access_requests h
             left join guest_access_decisions v on v.request=h.id
             where h.order_id=o.id and h.original_version=o.version-1 and v.request is null)))
  union all
  select r.order_id from guest_access_requests r
    join orders o on o.id=r.order_id
    left join guest_access_decisions d on d.request=r.id
    left join guest_access_redemptions x on x.request=r.id
   where (d.request is null and (
            o.detail->'accessHold' is distinct from 'true'::jsonb or o.version-1<>r.original_version))
      or d.reviewer=r.maker or d.reviewed<r.created
      or d.approved<>(d.valid_until is not null)
      or (d.approved and (upper(d.evidence)=upper(r.evidence) or d.valid_until<=d.reviewed))
      or (x.request is not null and (
            d.approved is not true or x.redeemed<d.reviewed or x.redeemed>=d.valid_until))
      -- A later approved reissue can legitimately retire an unused approval.
      or (d.approved and x.request is null and o.assisted_request is distinct from r.id and not exists (
            select from guest_access_requests n join guest_access_decisions v on v.request=n.id
             where n.order_id=r.order_id and n.original_version>r.original_version and v.approved))
) bad`;


export const familyAccessDriftSQL = `
select count(*) from (${familyAccessCasesSQL}) review`;

// A completed one-visit collection never needed a separate child allocation.
// Check only still-open orders with an issue. A refund alone is not an issue.
export const siblingReviewSQL = `
select o.id from orders o
 where o.state='PART_RELEASED' and o.detail ? 'childGroups'
 and exists (select from jsonb_array_elements(o.detail->'items') line
   where coalesce((line->>'issuedQuantity')::int,0)>0
      or (line->>'released'='true' and coalesce((line->>'refundedQuantity')::int,0)=0))
 and (
   not exists (select from child_handovers h where h.order_id=o.id)
   or exists (
     select from jsonb_array_elements_text(coalesce(o.detail->'collectedChildren','[]'::jsonb)) child(n)
     full join (select child_number from child_handovers where order_id=o.id) h
          on child.n=h.child_number::text
     where child.n is null or h.child_number is null
   )
 )`;

export const familyReviewSQL = `
select o.event,o.id,case
  when o.owner is not null and (o.assisted_request is not null or o.assisted_until is not null)
    then 'OWNER_AND_ASSISTED_ACCESS'
  when o.detail ? 'accessHold' then 'HOLD_REVISION_OR_REQUEST'
  else 'ACCESS_HISTORY' end issue
from orders o join (${familyAccessCasesSQL}) bad on bad.id=o.id
union all
select o.event,o.id,'UNASSIGNED_SIBLING_ISSUE'
from orders o join (${siblingReviewSQL}) bad on bad.id=o.id`;

export const familyQuoteDriftSQL = `
-- Retain the historical school list after a new edition is approved. Revisions
-- may reprice selected lines. Reconcile their own amounts, never today's price.
select count(distinct o.id) as count
 from orders o
 left join lateral jsonb_array_elements(o.detail->'childGroups') child on true
 cross join lateral (
   select
     coalesce(child, o.detail) detail
 ) selection
 left join recipes r on r.id=selection.detail->>'recipeId' and r.event=o.event
 left join quote_consents c on c.order_id=o.id
   and c.quote::text=o.detail->>'quoteId'
 left join receipts paid on paid.intent=o.id::text
 cross join lateral (
   select count(*) titles, count(distinct line->>'skuId') unique_titles,
     sum((line->>'quantity')::numeric*(line->>'pricePaise')::numeric) amount,
     bool_and(exists (
                select from jsonb_array_elements(r.detail->'items') original
                where original->>'skuId'=line->>'skuId'
                  and original->'quantity'=line->'quantity'
                  and original->>'edition' is not distinct from line->>'edition'
                  and (original->'pricePaise'=line->'pricePaise'
                       or nullif(o.detail#>>'{previous,quoteId}','') is not null)
              ) and (line->>'quantity')::int>0 and (line->>'pricePaise')::numeric>=0
              and jsonb_typeof(line->'pricePaise')='number'
              and (line->>'pricePaise')::numeric=trunc((line->>'pricePaise')::numeric)
              and line->>'quantity' is not null and line->>'pricePaise' is not null
              and not (coalesce(selection.detail->'exclude','[]'::jsonb) ? (line->>'skuId'))) valid
   from jsonb_array_elements(selection.detail->'items') line
 ) lines
 where ((o.detail ? 'quoteId' or selection.detail ? 'items' or o.state not in ('DRAFT','CANCELLED')) and (
   nullif(o.detail->>'quoteId','') is null or lines.titles=0 or lines.titles<>lines.unique_titles
   or lines.valid is not true or lines.amount is distinct from (selection.detail->>'totalPaise')::numeric
   or r.id is null or (o.detail->>'totalPaise')::numeric not between 1 and 1000000000000
   or exists (
     select from unnest(array['recipeId','recipeVersion','classLabel','language2','language3',
                              'section','academicYear','kind']) k
     where r.detail->>k is distinct from selection.detail->>k
        or (o.detail ? 'childGroups' and o.detail->>k is distinct from o.detail->'childGroups'->0->>k)
   )
   or exists (
     select from jsonb_array_elements(coalesce(selection.detail->'exclude','[]'::jsonb)) omitted(sku)
     group by omitted.sku
     having count(*)<>1 or not exists (
       select from jsonb_array_elements(r.detail->'items') original
       where original->'skuId'=omitted.sku)
   )
   or exists (
     select from jsonb_array_elements(r.detail->'items') original
     where not (coalesce(selection.detail->'exclude','[]'::jsonb) ? (original->>'skuId'))
       and not exists (select from jsonb_array_elements(selection.detail->'items') selected
                       where selected->>'skuId'=original->>'skuId')
   )
 )) or (o.detail ? 'childGroups' and (
   jsonb_array_length(o.detail->'childGroups') not between 2 and 5
   or o.detail->'exclude' is distinct from o.detail->'childGroups'->0->'exclude'
   or (o.detail->>'totalPaise')::numeric is distinct from (
     select sum((g->>'totalPaise')::numeric) from jsonb_array_elements(o.detail->'childGroups') g)
   or exists (
     select from (
       select i->>'skuId' sku, i->>'edition' edition, i->>'pricePaise' price, sum((i->>'quantity')::int) units
         from jsonb_array_elements(o.detail->'childGroups') g
         cross join lateral jsonb_array_elements(g->'items') i group by 1,2,3
     ) grouped full join (
       select i->>'skuId' sku, i->>'edition' edition, i->>'pricePaise' price, (i->>'quantity')::int units
         from jsonb_array_elements(o.detail->'items') i
     ) flat using(sku)
     where grouped.units is distinct from flat.units or grouped.edition is distinct from flat.edition
       or grouped.price is distinct from flat.price
   )
   or (select count(distinct i->>'skuId') from jsonb_array_elements(o.detail->'items') i)
      is distinct from jsonb_array_length(o.detail->'items')
 ))
 or ${familyConsentDrift}
 or (case when o.state in ('FUNDED','PART_RELEASED','CLOSED','REFUNDED')
   then paid.id is null or paid.id::text is distinct from o.detail->>'receiptId'
     or paid.loc is distinct from o.event or paid.amount is distinct from (o.detail->>'totalPaise')::numeric
   else paid.id is not null or o.detail->>'receiptId' is not null end)
`;
