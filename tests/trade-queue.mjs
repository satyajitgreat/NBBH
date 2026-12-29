import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool, sql } from "../dist/apps/api/core.js";
import { trade } from "../dist/apps/api/trade.js";
import { customerActions } from "../dist/apps/api/customerActions.js";
import { settlements } from "../dist/apps/api/settlements.js";
import { responses } from "../dist/packages/contracts/responses.js";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");
test.after(() => pool.end());

test("trade pages do not truncate posted debt, collections or settlement eligibility", async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const db = sql(client),
      key = randomUUID().slice(0, 8),
      account = "School-" + key,
      other = "Shop-" + key,
      skuId = "READER-" + key;
    const admin = { uid: "admin", role: "ADMIN", loc: "shop" };
    await db.all(
      "insert into debtors(id,credit_limit,kind) values ($1,10000000,'SCHOOL'),($2,10000000,'SCHOOL')",
      account,
      other,
    );
    await db.all(
      "insert into products(sku,title,price,cost) values($1,'Class V',15000,5149)",
      skuId,
    );
    await db.all(
      `with inserted as (
    insert into trade(id,debtor,channel,reference,sku,quantity,invoice,cost,due_date,proof,authority,created_by,confirmed_by)
    select gen_random_uuid(),case when n=67 then $2 else $1 end,'SCHOOL',
      $4::text||'-Invoice-'||lpad(n::text,3,'0')||case when n=65 then '%' else '' end,$3,1,15000,5149,
      (now() at time zone 'Asia/Kolkata')::date + case when n<=36 or n=66 then -2 else 1 end,
      'Internal evidence','NONE','admin',case when n=66 then null else 'controller' end
    from generate_series(1,67) n returning id)
    insert into trade_lines(trade_id,sku,quantity,unit_paise,cost_paise) select id,$3,1,15000,5149 from inserted`,
      account,
      other,
      skuId,
      key,
    );
    await db.all(
      `insert into collections(id,trade_id,kind,amount,reference,proof,creator)
     select gen_random_uuid(),id,'BANK',500,'Receipt-'||reference,'Private evidence','admin' from trade
     where id in(select id from trade where debtor=$1 order by reference limit 32) or debtor=$2`,
      account,
      other,
    );
    const list = async (input = {}) =>
      responses.tradeList.parse(
        JSON.parse(
          JSON.stringify(
            await trade(db, "tradeList", admin, { account, ...input }, "", 0),
          ),
        ),
      );
    const desk = async (input) =>
      responses.settlementDesk.parse(
        JSON.parse(
          JSON.stringify(
            await settlements(db, "settlementDesk", admin, input, "", 0),
          ),
        ),
      );
    const page = await list();
    assert.equal(page.items.length, 30);
    assert.equal(page.pending.length, 30);
    assert.equal(page.hasMore, true);
    assert.equal(page.pendingMore, true);
    const second = await list({ page: "2", pendingPage: "2" });
    const last = await list({ page: "3" });
    assert.equal(second.pending.length, 2);
    assert.equal(second.pendingMore, false);
    assert.equal(last.hasMore, false);
    assert.equal(last.items.length, 6);
    assert.equal(
      new Set([...page.items, ...second.items, ...last.items].map((r) => r.id))
        .size,
      66,
    );
    assert.equal(
      new Set([...page.pending, ...second.pending].map((r) => r.id)).size,
      32,
    );
    const found = await list({ q: "%" });
    assert.equal(found.items.length, 1);
    assert.equal(found.pending.length, 30);
    assert.deepEqual(
      found.accounts.find((r) => r.debtor === account),
      { debtor: account, postedPaise: "975000", overduePaise: "540000" },
    );
    assert.deepEqual(
      found.accounts.find((r) => r.debtor === other),
      { debtor: other, postedPaise: "15000", overduePaise: "0" },
    );
    assert.equal(
      (await list({ q: skuId.toLowerCase(), scope: "overdue", page: "2" }))
        .items.length,
      6,
    );
    assert.equal((await list({ scope: "review" })).items.length, 1);
    assert.equal(
      (await list({ scope: "outstanding", page: "3" })).items.length,
      5,
    );
    assert.deepEqual((await list({ q: "internal evidence" })).items, []);
    assert.equal((await list({ account: other })).pending.length, 1);
    assert.equal(
      (await list({ account: other, q: "invoice-001" })).items.length,
      0,
    );
    const receipt = await settlements(
      db, "customerReceipt", admin,
      { debtor: account, reference: "CASH-" + key, proof: "Proof-" + key,
        reason: "Test a school receipt", amountPaise: 500, allocations: [] },
      "", 0,
    );
    const selected = await desk({ party: account });
    assert.deepEqual(selected.items.map((row) => row.id), [receipt.id]);
    assert.deepEqual((await desk({ party: other })).items, []);
    assert.deepEqual((await desk({ party: "%" })).items, []);
    for (const filter of [{}, { party: "" }]) {
      assert.ok((await desk(filter)).items.some((row) => row.id === receipt.id));
    }
    const bills = selected.invoices;
    assert.equal(bills.length, 65);
    assert.ok(bills.every((t) => t.debtor === account && t.confirmed_by));
    assert.ok(
      bills.some(
        (t) => t.id === found.items[0].id && t.lines[0].unitPaise === 15000,
      ),
    );
    assert.ok(!JSON.stringify(bills).includes("costPaise"));
    assert.equal((await desk({ party: other })).invoices.length, 1);
    assert.deepEqual((await desk({})).invoices, []);
    const actions = async (input) =>
      responses.customerActions.parse(
        JSON.parse(
          JSON.stringify(
            await customerActions(db, "customerActions", admin, input, "", 0),
          ),
        ),
      );
    const pendingReturn = await customerActions(
      db,
      "receiveCustomerReturn",
      admin,
      {
        reference: "RET-" + key,
        reason: "Controlled test return",
        proof: "POD-" + key,
        lines: [{ skuId, quantity: 1, damaged: 0 }],
      },
      bills[0].id,
      bills[0].version,
    );
    const scoped = await actions({ party: account });
    assert.deepEqual(scoped.items.map((row) => row.id), [pendingReturn.id]);
    const eligible = scoped.eligible;
    assert.deepEqual(
      eligible.map((line) => line.invoiceId),
      bills.slice(1).map((t) => t.id),
      "Include every eligible invoice for this account and exclude the pending return",
    );
    assert.ok(eligible.every((line) => line.skuId === skuId && line.netPaise === 15000));
    const isolated = await actions({ party: other });
    assert.deepEqual(isolated.items, []);
    assert.equal(isolated.eligible.length, 1);
    assert.equal(isolated.eligible[0].invoiceId, (await desk({ party: other })).invoices[0].id);
    const review = await actions({ party: "" });
    assert.ok(review.items.some((row) => row.id === pendingReturn.id));
    assert.deepEqual(review.eligible, []);
    assert.deepEqual(await actions({ party: "%" }), { items: [], eligible: [] });
    assert.equal((await actions({})).eligible.filter((line) => line.skuId === skuId).length, 65);
    for (const invalid of [{ party: [account, other] }, { party: "x".repeat(101) }, { party: "\0" }, { account }])
      await assert.rejects(actions(invalid), { name: "ZodError" });
    for (const bad of [
      { page: "0" },
      { pendingPage: "3e2" },
      { q: "x".repeat(101) },
      { q: "\0" },
      { account: ["a", "b"] },
      { scope: "bad" },
      { other: "x" },
    ])
      await assert.rejects(list(bad), { name: "ZodError" });
    await assert.rejects(desk({ party: ["x", "y"] }), { name: "ZodError" });
  } finally {
    await client.query("rollback");
    client.release();
  }
});
