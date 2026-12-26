export const familyQuoteDriftSQL = `
-- Retain the historical school list after a new edition is approved. Revisions
-- may reprice selected lines. Reconcile their own amounts, never today's price.
select count(*)
 from orders o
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
                       or nullif(o.detail#>>'{previous,quoteId}','') is not null)
              ) and (line->>'quantity')::int>0 and (line->>'pricePaise')::numeric>=0
              and line->>'quantity' is not null and line->>'pricePaise' is not null
              and not (coalesce(o.detail->'exclude','[]'::jsonb) ? (line->>'skuId'))) valid
   from jsonb_array_elements(o.detail->'items') line
 ) lines
 where ((o.detail ? 'quoteId' or o.detail ? 'items' or o.state not in ('DRAFT','CANCELLED')) and (
   nullif(o.detail->>'quoteId','') is null or lines.titles=0 or lines.titles<>lines.unique_titles
   or lines.valid is not true or lines.amount is distinct from (o.detail->>'totalPaise')::numeric
   or r.id is null or r.detail->>'classLabel' is distinct from o.detail->>'classLabel'
   or exists (
     select from jsonb_array_elements(r.detail->'items') original
     where not (coalesce(o.detail->'exclude','[]'::jsonb) ? (original->>'skuId'))
       and not exists (select from jsonb_array_elements(o.detail->'items') selected
                       where selected->>'skuId'=original->>'skuId')
   )
 )) or (case when o.state in ('FUNDED','PART_RELEASED','CLOSED')
   then paid.id is null or paid.id::text is distinct from o.detail->>'receiptId'
     or paid.loc is distinct from o.event or paid.amount is distinct from lines.amount
   else paid.id is not null or o.detail->>'receiptId' is not null end)
`;
