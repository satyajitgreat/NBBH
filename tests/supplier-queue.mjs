import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { pool, sql } from "../dist/apps/api/core.js";
import { suppliers } from "../dist/apps/api/suppliers.js";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");

test("older supplier approvals and decisions are searchable beyond 200 simultaneous proposals", async () => {
  const client = await pool.connect();
  try {
    await client.query("begin isolation level repeatable read");
    const db = sql(client);
    const [maker, reviewer] = await db.all(
      "select uid,loc from users where role='ADMIN' and active order by uid limit 2",
    );
    const { id: publisher } = await db.one("select id from publishers order by id limit 1");
    const prefix = "S-" + randomUUID().slice(0, 8).toUpperCase() + "-";
    // Equal timestamps exercise the deterministic tie-break at the page boundary.
    await client.query(
      `insert into supplier_entries(id,reference,publisher,kind,amount,proposer,reason,loc)
       select gen_random_uuid(),$1::text||lpad(n::text,3,'0'),$2,'ADVANCE',19000,$3,'Review synthetic advice',$4
       from generate_series(1,205) n`,
      [prefix, publisher, maker.uid, maker.loc],
    );
    const load = (query) =>
      suppliers(db, "supplierDesk", reviewer, {}, undefined, undefined, query);
    const filter = { q: prefix.toLowerCase(), scope: "open" };
    const first = await load(filter);
    const second = await load({ ...filter, page: "2" });
    const items = [...first.entries, ...second.entries];
    assert.equal(new Set(items.map((e) => e.id)).size, 205,
      "All pending entries must be reachable without processing newer payments first");
    assert.deepEqual(
      [first.page, first.hasMore, first.entries.length, second.page, second.hasMore, second.entries.length],
      [1, true, 200, 2, false, 5],
    );
    assert.deepEqual(first.orders, second.orders);
    assert.deepEqual(first.advances, second.advances);
    const tail = second.entries.at(-1);
    assert.deepEqual((await load({ q: tail.reference })).entries, [tail]);
    assert.equal((await load({ q: "%" })).entries.length, 0);
    for (const query of [{ page: "0" }, { page: "1.5" }, { scope: "none" }, { q: "a".repeat(101) }])
      await assert.rejects(load(query), { name: "ZodError" });
    await suppliers(db, "supplierDecision", reviewer, {
      approve: false, verified: true, reason: "Independent duplicate review",
    }, tail.id, tail.version);
    assert.equal((await load({ ...filter, q: tail.reference })).entries.length, 0);
    const [closed] = (await load({ scope: "all", q: tail.reference })).entries;
    assert.equal(closed.state, "DECLINED");
    assert.equal(closed.reviewer, reviewer.uid);
  } finally {
    await client.query("rollback");
    client.release();
    await pool.end();
  }
});
