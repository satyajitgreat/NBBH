import pg from "pg";
import { target } from "../database/target.mjs";
import { familyReviewSQL } from "./family-control.mjs";

// Aggregate by default. The school-specific view is for authorised operators.
const args = process.argv.slice(2);
const event = args[0] === "--school" ? args[1] : undefined;
if (args.length && (args.length !== 2 || !event || event.length > 100 || event.trim() !== event))
  throw Error("Usage: node scripts/family-review.mjs [--school EVENT_CODE]");
const settings = target();
if (settings.hosted && process.env.DB_ROLE !== "report") throw Error("Report role required");
const db = new pg.Client(settings.config);
await db.connect();
try {
  await db.query("begin isolation level repeatable read read only");
  const query = event
    ? `select event, id as order_id, issue from (${familyReviewSQL}) review
       where event=$1 order by issue,id`
    : `select issue,count(*) as orders from (${familyReviewSQL}) review group by issue order by issue`;
  const result = await db.query(query, event ? [event] : []);
  await db.query("commit");
  console.log(JSON.stringify(result.rows));
} finally {
  await db.end();
}
