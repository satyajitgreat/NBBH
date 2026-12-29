// Use orders o with quote_consents c joined by order ID and current quote ID.
export const familyConsentDrift = `( -- Migration 004 retained old paid orders. Flag missing evidence for review
 -- without changing those orders or synthesizing a family's acceptance.
 (c.order_id is null and o.state not in ('DRAFT','CANCELLED','REVISION_REQUIRED'))
 or (c.order_id is not null and (
   exists (
     select from unnest(array['quoteId','recipeId','recipeVersion','classLabel','language2','language3',
                              'section','academicYear','kind','childGroups','totalPaise','exclude',
                              'omittedItems','previous']) k
     where c.detail->k is distinct from o.detail->k
   )
   -- Approval sorts the combined lines. Issuing and refunding add counters.
   or (select jsonb_agg(i order by i->>'skuId') from jsonb_array_elements(c.detail->'items') i)
      is distinct from (
        select jsonb_agg(i - 'released' - 'issuedQuantity' - 'refundedQuantity' order by i->>'skuId')
        from jsonb_array_elements(o.detail->'items') i)
 ))
)`;
