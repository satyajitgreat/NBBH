import { familyConsentDrift } from "../packages/familyEvidence.ts";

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
