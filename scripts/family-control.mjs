// A valid pending request is ordinary work in progress. Only a strict close
// requires it to be complete. No customer identifiers leave these checks.
export const openGuestAccessSQL = `
select count(*) from guest_access_requests r
 left join guest_access_decisions d on d.request=r.id
 where d.request is null`;

export const familyAccessDriftSQL = `
select count(distinct bad.id) as count from (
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

export const familyQuoteDriftSQL = `
-- Retain the historical school list after a new edition is approved. Revisions
-- may reprice selected lines. Reconcile their own amounts, never today's price.
select count(distinct parent.id) as count
 from orders parent
 left join lateral jsonb_array_elements(parent.detail->'childGroups') child on true
 cross join lateral (
   select parent.id, parent.event, parent.state,
     coalesce(child, parent.detail) detail
 ) o
 left join recipes r on r.id=o.detail->>'recipeId' and r.event=o.event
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
                       or nullif(parent.detail#>>'{previous,quoteId}','') is not null)
              ) and (line->>'quantity')::int>0 and (line->>'pricePaise')::numeric>=0
              and line->>'quantity' is not null and line->>'pricePaise' is not null
              and not (coalesce(o.detail->'exclude','[]'::jsonb) ? (line->>'skuId'))) valid
   from jsonb_array_elements(o.detail->'items') line
 ) lines
 where ((parent.detail ? 'quoteId' or o.detail ? 'items' or o.state not in ('DRAFT','CANCELLED')) and (
   nullif(parent.detail->>'quoteId','') is null or lines.titles=0 or lines.titles<>lines.unique_titles
   or lines.valid is not true or lines.amount is distinct from (o.detail->>'totalPaise')::numeric
   or r.id is null or r.detail->>'classLabel' is distinct from o.detail->>'classLabel'
   or exists (
     select from jsonb_array_elements(r.detail->'items') original
     where not (coalesce(o.detail->'exclude','[]'::jsonb) ? (original->>'skuId'))
       and not exists (select from jsonb_array_elements(o.detail->'items') selected
                       where selected->>'skuId'=original->>'skuId')
   )
 )) or (parent.detail ? 'childGroups' and (
   jsonb_array_length(parent.detail->'childGroups') not between 2 and 5
   or (parent.detail->>'totalPaise')::numeric is distinct from (
     select sum((g->>'totalPaise')::numeric) from jsonb_array_elements(parent.detail->'childGroups') g)
   or exists (
     select from (
       select i->>'skuId' sku, i->>'edition' edition, i->>'pricePaise' price, sum((i->>'quantity')::int) units
         from jsonb_array_elements(parent.detail->'childGroups') g
         cross join lateral jsonb_array_elements(g->'items') i group by 1,2,3
     ) grouped full join (
       select i->>'skuId' sku, i->>'edition' edition, i->>'pricePaise' price, (i->>'quantity')::int units
         from jsonb_array_elements(parent.detail->'items') i
     ) flat using(sku)
     where grouped.units is distinct from flat.units or grouped.edition is distinct from flat.edition
       or grouped.price is distinct from flat.price
   )
   or (select count(distinct i->>'skuId') from jsonb_array_elements(parent.detail->'items') i)
      is distinct from jsonb_array_length(parent.detail->'items')
 )) or (case when o.state in ('FUNDED','PART_RELEASED','CLOSED','REFUNDED')
   then paid.id is null or paid.id::text is distinct from parent.detail->>'receiptId'
     or paid.loc is distinct from o.event or paid.amount is distinct from (parent.detail->>'totalPaise')::numeric
   else paid.id is not null or parent.detail->>'receiptId' is not null end)
`;
