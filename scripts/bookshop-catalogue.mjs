import pg from "pg";
import { findBooklists } from "../dist/apps/api/bookshop.js";
import assert from "node:assert/strict";
import { target } from "../database/target.mjs";
assert.equal(process.env.APP_ENV, "test");
const c = new pg.Client(target().config);
await c.connect();
try {
  await c.query("begin;set local statement_timeout='30s'");
  await c.query(
    "create temp table family_events as select i::text id, 'Example school '||i as name, true active from generate_series(1,100) i",
  );
  await c.query(`create temp table published_recipes as
 select school.id event, school.id||'-'||j as id, jsonb_build_object('classLabel',((j-1)%12+1)::text,
 'language2',case when j%2=0 then 'Hindi' else 'Bengali' end,'items',books.items) detail
 from family_events school cross join generate_series(1,48) j cross join
 (select jsonb_agg(jsonb_build_object('title',case when x=16 then 'Maths' else 'Title '||x end,
 'quantity',1,'edition','School 2027','optional',x>12,'pricePaise',10000)) items from generate_series(1,16)x) books;
 alter table pg_temp.published_recipes add column shop_index jsonb generated always as (bookshop_index(detail)) stored;
 create unique index on published_recipes(id);
 create index on published_recipes(event,(detail->>'classLabel'),id);
 analyze family_events;analyze published_recipes`);
  // This isolates SQL cost for the public filters. Staff, stock and order data stay untouched.
  for (const query of [
    {},
    { school: "55", grade: "6", q: "maths Hindi" },
    { q: "Maths Hindi" },
    { q: "missing title" },
  ]) {
    const start = performance.now();
    const r = await findBooklists(
      { one: async (sql, ...p) => (await c.query(sql, p)).rows[0] },
      query,
    );
    console.log({
      query,
      ms: Math.round(performance.now() - start),
      total: r.total,
    });
    assert.equal(
      r.total,
      query.school
        ? 4
        : query.q === "missing title"
          ? 0
          : query.q
            ? 2400
            : 4800,
    );
    for (const row of r.items) assert.equal(row.requiredPaise, 120000);
  }
} finally {
  await c.query("rollback");
  await c.end();
}
