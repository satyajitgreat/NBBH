// The last browser response can precede the worker's next committed sweep.
// Only wait on test data. Never mark jobs done or relax the reconciliation.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { target } from "../database/target.mjs";

assert.equal(process.env.APP_ENV, "test");
const { config, hosted } = target();
assert(!hosted);
const client = new pg.Client({ ...config, connectionTimeoutMillis: 5000, statement_timeout: 3000 });
await client.connect();
try {
  const { rows } = await client.query("select current_database() as name");
  assert.equal(rows[0].name, "nbbh_test");
  const deadline = performance.now() + 15000;
  while ((await client.query("select 1 from outbox where done is null limit 1")).rowCount) {
    if (performance.now() >= deadline) throw Error("Outbox still pending after 15s. Check the test worker.");
    await delay(100);
  }
} finally {
  await client.end();
}
