import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool, sql } from "../dist/apps/api/core.js";
import { trade } from "../dist/apps/api/trade.js";
import { workOrders } from "../dist/apps/api/workOrders.js";
import { responses } from "../dist/packages/contracts/responses.js";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");
test.after(() => pool.end());

test("work queues page by exact request number and scope searches before detail joins", async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const db = sql(client),
      loc = randomUUID();
    const admin = { uid: "admin", loc, role: "ADMIN" };
    const base = 9007199254740992n;
    const number = (n) => String(base + BigInt(n));
    const list = async (input = {}, op = "creditQuotes", actor = admin) => {
      const data = await workOrders(db, op, actor, input, "", 0);
      return responses[op].parse(JSON.parse(JSON.stringify(data)));
    };
    const seed = async (n, kind = "QUOTE", site = loc) => {
      const id = randomUUID();
      const detail =
        kind === "PACK"
          ? {
              plans: [{ recipeId: "RV-05-B-" + loc }],
              components: [{ skuId: "Hindi-5" }],
            }
          : {
              debtor: "School-" + n,
              invoice: 432197654321,
              lines: [
                { skuId: "Reader_" + n, quantity: 1, unitPaise: 432197654321 },
              ],
            };
      await db.all(
        `insert into work_requests(id,number,kind,loc,maker,reference,reason,detail,expires)
       overriding system value values($1,$2,$3,$4,'admin',$5,'Private comment',$6,
       now()+case when $7 then interval '-1 day' else interval '1 day' end)`,
        id,
        number(n),
        kind,
        site,
        loc + "-Order-" + n + (n === 1 ? "%" : ""),
        detail,
        n === 2,
      );
      return id;
    };
    for (let i = 1; i <= 64; i++) await seed(i);
    const other = await seed(66, "QUOTE", randomUUID());
    const pack = await seed(67, "PACK");
    const remote = await seed(68, "PACK", randomUUID());
    const first = await list();
    assert.equal(first.items.length, 30);
    assert.equal(first.nextBefore, number(35));
    await seed(65); // newer rows must not shift the continuation
    const second = await list({ before: first.nextBefore });
    assert.equal(second.nextBefore, number(5));
    const last = await list({ before: second.nextBefore });
    assert.equal(last.nextBefore, undefined);
    assert.deepEqual(
      [...first.items, ...second.items, ...last.items].map((r) => r.number),
      Array.from({ length: 64 }, (_, i) => "QUOTE-" + number(64 - i)),
    );
    assert.equal((await list({ q: " " + loc + "-ORDER-66 " })).items.length, 0);
    assert.ok(!first.items.some((r) => r.id === other));
    assert.equal(
      (await list({ q: "school-64" })).items[0].number,
      "QUOTE-" + number(64),
    );
    assert.equal((await list({ q: "rEADER_3 " })).items.length, 11);
    assert.equal((await list({ q: "QUOTE-" + number(4) })).items.length, 1);
    assert.equal((await list({ q: "%" })).items.length, 1);
    assert.equal((await list({ q: "Private comment" })).items.length, 0);
    assert.equal((await list({ q: "432197654321" })).items.length, 0);
    assert.equal(
      (await list({ before: number(3), scope: "open" })).items.length,
      1,
    );
    assert.equal((await list({ before: number(3) })).items[0].state, "EXPIRED");
    const packs = await list({ q: "rv-05-b-" + loc }, "packingRequests");
    assert.deepEqual(
      packs.items.map((r) => r.id),
      [remote, pack],
    );
    const wh = { ...admin, role: "WAREHOUSE" };
    assert.deepEqual(
      (await list({ q: "hindi-5" }, "packingRequests", wh)).items.map(
        (r) => r.id,
      ),
      [pack],
    );
    assert.equal((await list({ q: "RV-05-B-" + loc })).items.length, 0);
    for (const bad of [
      { before: "0" },
      { before: "-1" },
      { before: "1e2" },
      { before: "9223372036854775808" },
      { before: ["1", "2"] },
      { q: "x".repeat(101) },
      { q: "a\0b" },
      { scope: "wrong" },
      { loc: "shop" },
    ])
      await assert.rejects(list(bad), { name: "ZodError" });
  } finally {
    await client.query("rollback");
    client.release();
  }
});

test("carton and PO search follow held wholesale stock until independent posting", async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const db = sql(client),
      key = randomUUID().slice(0, 8).toUpperCase(),
      skuId = "WQ-" + key;
    const maker = { uid: "admin", role: "ADMIN", loc: "shop" },
      checker = { ...maker, uid: "controller" };
    await db.all(
      "insert into products(sku,title,price,cost) values($1,'Reader',15000,5149)",
      skuId,
    );
    await db.move("shop", skuId, 2, 0, "stock-" + key);
    const act = (op, body, row = {}, actor = maker) =>
      workOrders(
        db,
        op,
        actor,
        { reason: "Independent review", ...body },
        row.id,
        row.version,
      );
    const debtor = "TEST-" + key;
    await db.all(
      "insert into debtors(id,credit_limit,kind) values($1,50000,'WHOLESALE')",
      debtor,
    );
    const draft = await act("quoteCredit", {
      reference: "BATCH-" + key,
      debtor,
      channel: "WHOLESALE",
      authority: "NONE",
      dueDate: new Date(Date.now() + 86400000 * 5).toISOString().slice(0, 10),
      expires: new Date(Date.now() + 86400000).toISOString(),
      lines: [{ skuId, quantity: 2, unitPaise: 15000, costPaise: 5149 }],
    });
    const approved = await act(
      "quoteDecision",
      { approve: true },
      draft,
      checker,
    );
    const accepted = await act(
      "acceptCreditQuote",
      { customerOrder: "PO-" + key },
      approved,
    );
    const lines = [{ skuId, quantity: 2 }];
    const held = await act("reserveCredit", { lines }, accepted);
    const sent = await act(
      "deliverCreditQuote",
      {
        reference: "DEL-" + key,
        proof: "POD-" + key,
        lines,
        cartons: [{ reference: "BOX-" + key, lines }],
      },
      held,
    );
    const find = async (prefix, scope = "open") =>
      (
        await workOrders(
          db,
          "creditQuotes",
          maker,
          { q: prefix + key, scope },
          "",
          0,
        )
      ).items;
    for (const prefix of ["po-", "box-", "del-"]) {
      const records = await find(prefix);
      assert.equal(records.length, 1);
      assert.equal(records[0].id, draft.id);
      assert.equal(records[0].deliveries[0].cartons[0].reference, "BOX-" + key);
      assert.equal(records[0].reservedPaise, 30000);
    }
    assert.deepEqual(await find("pod-"), []);
    await trade(db, "tradeConfirm", checker, {}, sent.invoiceId, 1);
    assert.deepEqual(await find("box-"), []);
    const [closed] = await find("box-", "all");
    assert.equal(closed.reservedPaise, 0);
    assert.equal(closed.deliveries[0].confirmed, true);
  } finally {
    await client.query("rollback");
    client.release();
  }
});
