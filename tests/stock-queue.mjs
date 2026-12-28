import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool, sql } from "../dist/apps/api/core.js";
import { stockDesk } from "../dist/apps/api/stock.js";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");

test("stock lists page independently across tied dates without exposing another site's records", async () => {
  const client = await pool.connect();
  try {
    await client.query("begin isolation level repeatable read");
    const db = sql(client);
    const site = "QE-" + randomUUID().slice(0, 8).toUpperCase();
    const [maker, approver] = await db.all(
      "select uid from users where role='ADMIN' and active order by uid limit 2",
    );
    const { uid } = await db.one(
      "select uid from users where role='WAREHOUSE' and active limit 1",
    );
    const admin = { ...maker, loc: site, role: "ADMIN" },
      wh = { uid, loc: site, role: "WAREHOUSE" };
    const other = { ...wh, loc: site + "-OTHER" };
    // All records have the same timestamp. Each header also has a second title.
    await client.query(
      `with added as (
    insert into procurement(id,reference,sku,publisher,destination,expected_at,creator,approver,approved_at,quantity,unit_cost,valuation_cost,cancelled_at)
    select gen_random_uuid(),$1::text||'-PO-'||lpad(n::text,3,'0'),'BK5','P6',$1,now()+interval '1 day',$2,$3,now(),5,7000,7000,
    case when n=206 then now() end from generate_series(1,206) n returning *
  ) insert into procurement(id,reference,sku,publisher,destination,expected_at,creator,approver,approved_at,quantity,unit_cost,valuation_cost,parent_id,cancelled_at)
  select gen_random_uuid(),reference||':1','BK110',publisher,destination,expected_at,creator,approver,approved_at,9,7000,7000,id,cancelled_at from added`,
      [site, maker.uid, approver.uid],
    );
    await client.query(
      `insert into consignments(id,reference,sku,origin,destination,expected_at,sender,quantity,received)
   select gen_random_uuid(),$1::text||'-TR-'||lpad(n::text,3,'0'),'BK5','dispatch',$1,now(),$2,5,case when n=206 then 5 else 0 end from generate_series(1,206) n`,
      [site, uid],
    );
    await client.query(
      `insert into physical_counts(id,loc,sku,counter,cutoff,expected,counted,state)
   select gen_random_uuid(),$1,'BK5',$2,0,5,4,case when n=206 then 'MATCHED' else 'INVESTIGATE' end from generate_series(1,206) n`,
      [site, uid],
    );
    const load = (query, actor = wh) =>
      stockDesk(db, "stockDesk", actor, query, "", 0);
    const filter = {
      purchaseQuery: site.toLowerCase(),
      countQuery: site,
      transferQuery: site,
      purchaseScope: "open",
      transferScope: "open",
      countScope: "open",
    };
    const first = await load(filter);
    const second = await load({
      ...filter,
      purchasePage: "2",
      transferPage: "2",
      countPage: "2",
    });
    const onlyPurchases = await load({ ...filter, purchasePage: "2" });
    const hidden = await load(filter, other);
    const all = await load({
      purchasePage: "2",
      transferPage: "2",
      countPage: "2",
    });
    for (const key of ["purchases", "transfers", "checks"]) {
      const ids = [...first[key], ...second[key]].map((row) => row.id);
      assert.equal(
        new Set(ids).size,
        205,
        key + " must not lose the final five records",
      );
      assert.deepEqual(first.pages[key], { page: 1, hasMore: true });
      assert.deepEqual(second.pages[key], { page: 2, hasMore: false });
      assert.deepEqual(
        [first[key].length, second[key].length, all[key].length],
        [200, 5, 6],
      );
      assert.deepEqual(
        onlyPurchases[key],
        (key === "purchases" ? second : first)[key],
      );
      assert.equal(hidden[key].length, 0);
    }
    assert.equal(all.purchases.at(-1).state, "CANCELLED");
    assert.equal(all.transfers.at(-1).state, "RECEIVED");
    assert.equal(all.checks.at(-1).state, "MATCHED");
    const last = second.purchases.at(-1);
    assert.deepEqual(
      (await load({ purchaseQuery: last.reference })).purchases,
      [last],
    );
    const child = await load({
      purchaseQuery: "bk110",
      purchasePage: "2",
      purchaseScope: "open",
    });
    assert.deepEqual(child.purchases, second.purchases);
    assert.deepEqual(
      last.lines.map((line) => line.skuId),
      ["BK5", "BK110"],
    );
    assert.ok(last.lines.every((line) => !("unitCostPaise" in line)));
    assert.ok(
      first.checks.every((row) => !("expected" in row) && !("counted" in row)),
    );
    assert.equal(
      (await load({ purchaseQuery: "%", countQuery: "%" })).purchases.length,
      0,
    );
    assert.equal(
      (await load({ purchaseQuery: last.reference }, admin)).purchases[0]
        .totalCostPaise,
      98000,
    );
    for (const bad of [
      { purchasePage: "0" },
      { countScope: "none" },
      { transferQuery: "x".repeat(101) },
      { countPage: "-1" },
      { transferPage: ["1"] },
      { page: "2" },
    ]) {
      await assert.rejects(load(bad), { name: "ZodError" });
    }
  } finally {
    await client.query("rollback");
    client.release();
    await pool.end();
  }
});
