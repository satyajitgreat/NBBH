import { check, type DB } from "./core.js";
import { findListsQuery } from "../../packages/contracts/bookshop.js";

const size = 8;

export async function shopSchools({ all }: DB) {
  return {
    schools: await all(`
    with totals as (
      select event,
        count(*) filter(where state in ('SUBMITTED','IN_REVIEW','REVISION_REQUIRED'))::int review,
        count(*) filter(where state='APPROVED')::int "awaitingPayment",
        count(*) filter(where state='FUNDED' and not coalesce((detail->>'packed')::boolean,false))::int packing,
        count(*) filter(where state='PART_RELEASED' or (state='FUNDED' and (detail->>'packed')::boolean))::int "collectionReady"
      from orders where state in ('SUBMITTED','IN_REVIEW','REVISION_REQUIRED','APPROVED','FUNDED','PART_RELEASED')
      group by event
    )
    select e.id,e.name,(f.id is not null) active, coalesce(n.revision,1) version,
      n.instructions collection, n.changed, coalesce(l.lists,0) lists,
      coalesce(t.review,0) review, coalesce(t."awaitingPayment",0) "awaitingPayment",
      coalesce(t.packing,0) packing, coalesce(t."collectionReady",0) "collectionReady"
    from events e left join family_events f on f.id=e.id and f.active
    left join current_collection_notices n on n.school=e.id
    left join (select event,count(*)::int lists from published_recipes group by event) l on l.event=e.id
    left join totals t on t.event=e.id order by (f.id is not null) desc, e.name,e.id`),
  };
}

export async function publishCollection(
  { one }: DB,
  id: string,
  version: number,
  collection: unknown,
  actor: string,
) {
  check(
    await one("select id from events where id=$1 for update", id),
    "UNKNOWN_EVENT",
    404,
  );
  const current = await one(
    "select revision from current_collection_notices where school=$1",
    id,
  );
  check((current?.revision ?? 1) === version, "STALE_VERSION", 412);
  return one(
    `insert into school_collection_notices(school,revision,instructions,actor)
    values($1,$2,$3,$4) returning school id,revision as version`,
    id,
    version + 1,
    collection,
    actor,
  );
}

export async function findBooklists({ one }: DB, query: unknown) {
  const {
    q = "",
    school = "",
    grade = "",
    page = "1",
  } = findListsQuery.parse(query);
  const offset = (Number(page) - 1) * size;
  // Facets, count and page share a single database snapshot. Only expand
  // copies and amounts for the requested page, using the published prices.
  const row = await one(
    `
    with eligible as (
      select e.id school_id,e.name school,r.id,r.detail d,r.detail->>'classLabel' grade
      from family_events e join published_recipes r on e.id=r.event
      where e.active and ($1='' or e.id=$1)
    ), candidates as materialized (
      select *,case when $3<>'' then lower(concat_ws(' ',school,school_id,'Class',grade,d->>'section',
        d->>'academicYear',d->>'language2',d->>'language3',d->>'kind',
        (select string_agg(concat_ws(' ',i->>'title',i->>'edition',i->>'category'),' ')
          from jsonb_array_elements(d->'items') i))) end as search_text
      from eligible where ($2='' or grade=$2)
    ), matched as (
      select school_id,school,id,d,grade from candidates
      where ($3='' or not exists (
        select from unnest(string_to_array(lower($3),' ')) word where strpos(search_text,word)=0
      ))
    ), ranked as (
      select *, row_number() over (partition by school_id order by length(grade),grade,
        d->>'academicYear' desc,d->>'section',d->>'language2',d->>'language3',id) as seq
      from matched
    ), page as (
      select * from ranked order by seq,school,school_id limit $4 offset $5
    )
    select (select count(*)::int from matched) total,
      array(select distinct grade from eligible order by grade) grades,
      coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'school',p.school,'eventId',p.school_id,'recipeId',p.id,
        'classLabel',p.grade,'language2',p.d->'language2','language3',p.d->'language3',
        'section',p.d->'section','academicYear',p.d->'academicYear',
        'kind',p.d->'kind','recipeVersion',p.d->'recipeVersion',
        'titles',info.titles,'copies',info.copies,'optionalCopies',info.extras,
        'requiredPaise',info.base,'optionalPaise',info.extra
      )) order by p.seq,p.school,p.school_id)
      from page p cross join lateral (
        select (array_agg(i->>'title' order by opt,ord))[1:3] titles,
          sum(n) copies, coalesce(sum(n) filter(where opt),0) extras,
          coalesce(sum(price*n) filter(where not opt),0) base,
          coalesce(sum(price*n) filter(where opt),0) extra
        from (
          select i,ord,coalesce((i->>'optional')::boolean,false) opt,
            (i->>'pricePaise')::bigint price,(i->>'quantity')::bigint n
          from jsonb_array_elements(p.d->'items') with ordinality t(i,ord)
        ) lines
      ) info),'[]'::jsonb) items`,
    school,
    grade,
    q.replace(/\s+/g, " "),
    size,
    offset,
  );
  return { ...row, page: Number(page), hasMore: row.total > offset + size };
}
