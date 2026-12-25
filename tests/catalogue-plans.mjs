// Capture the exact queries selected by the products handler, on synthetic data only.
import assert from "node:assert/strict";
import pg from "pg";
import { sales } from "../dist/apps/api/sales.js";
import { target } from "../database/target.mjs";
assert.equal(process.env.APP_ENV, "test");
const client = new pg.Client(target().config);
await client.connect();
try {
  assert.equal((await client.query("select current_database() db")).rows[0].db, "nbbh_test");
  await client.query("analyze products; analyze catalogue_aliases; analyze stock");
  console.log("Seeded products", (await client.query("select count(*) n from products")).rows[0].n);
  const all = async (sql, ...args) => {
    const plan = await client.query("explain (analyze,buffers) " + sql, args);
    console.log(plan.rows.map(r => r["QUERY PLAN"]).join("\n"));
    return (await client.query(sql, args)).rows;
  };
  const db = {all, one: async (...args) => (await all(...args))[0]};
  for (const [q,expected] of [["BK3","BK3"],["000000000003","BK3"],["Geograpy","BK3"],["Practce title",null]]) {
    console.log("Search",q);
    const result = await sales(db,"products",{loc:"shop"},{},null,null,null,{q});
    if(expected) assert.equal(result.items[0].skuId,expected);
    else assert.equal(result.items.length,50);
  }
} finally {
  await client.end();
}
