import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  readMobilePayment,
  matchesCashQuote,
  matchesCashReceipt,
} from "../dist/packages/checkout.js";
import { responses } from "../dist/packages/contracts/responses.js";
import { pool, sql } from "../dist/apps/api/core.js";
import { offline } from "../dist/apps/api/offline.js";
import { stockDesk } from "../dist/apps/api/stock.js";
import {
  checkReturnableSet,
  priceSaleSet,
} from "../dist/apps/api/setPricing.js";
import { sales } from "../dist/apps/api/sales.js";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");

test("one lookup for 1,000 quote lines, separate stock and returnable set prices", async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const shift = randomUUID(),
      loc = "PR-" + shift,
      sku = "QA-" + shift + "-";
    const actor = { loc, uid: loc, device: "QA", shift };
    await client.query(
      "insert into users(uid,role,loc,device,password) values($1,'CASHIER',$2,$3,'')",
      [actor.uid, loc, actor.device],
    );
    await client.query(
      "insert into shifts(id,uid,loc,opening) values($1,$2,$3,0)",
      [shift, actor.uid, loc],
    );
    await client.query(
      "insert into products(sku,title,price,cost) select $1::text||n,'Reader '||n,10000,6000 from generate_series(1,100) n",
      [sku],
    );
    await client.query(
      "insert into stock(loc,sku,units,held) select $1,$2::text||n,20,3 from generate_series(1,100) n",
      [loc, sku],
    );
    let lookups = 0;
    const db = sql({
      async query(statement, args) {
        const result = await client.query(statement, args);
        if (/\bproducts\b/i.test(statement) && /\bstock\b/i.test(statement)) {
          lookups++;
          // Inject a stock change after the first read. This transaction
          // always rolls back, so other sessions never see the fixture.
          if (lookups === 1)
            await client.query(
              "update stock set units=19 where sku=$1 and loc=$2",
              [sku + "1", loc],
            );
        }
        return result;
      },
    });
    const quote = (groups) =>
      sales(
        db,
        "quote",
        actor,
        {
          shiftId: shift,
          saleIntentId: randomUUID(),
          cartRevision: 1,
          fulfilmentMode: "IMMEDIATE",
          groups,
        },
        "",
        1,
        randomUUID(),
        {},
      );
    const line = (n, quantity = 1) => ({
      skuId: sku + n,
      disposition: "HAND_OVER",
      quantity,
    });
    const result = await quote(
      Array.from({ length: 10 }, (_, i) => ({
        groupId: "Class-" + i,
        items: Array.from({ length: 100 }, (_, j) => line(j + 1)),
      })),
    );
    assert.equal(lookups, 1, "one read for the full quote");
    assert.equal(result.totalPaise, 10000000);
    for (const group of result.groups) {
      assert.equal(group.items[0].available, 17);
      assert.equal(group.items.length, 100);
      for (const item of group.items) {
        assert.deepEqual(Object.keys(item).sort(), [
          "available",
          "disposition",
          "pricePaise",
          "quantity",
          "skuId",
          "title",
        ]);
      }
    }
    const group = (groupId, quantity) => ({
      groupId,
      items: [line(1, quantity)],
    });
    await assert.rejects(quote([group("A", 8), group("B", 9)]), {
      code: "STOCK_CONFLICT",
    });
    await assert.rejects(
      quote([group("A", 1), { groupId: "B", items: [line(101)] }]),
      { code: "UNKNOWN_SKU" },
    );
    await client.query("update products set cost=null where sku=$1", [
      sku + "2",
    ]);
    await assert.rejects(quote([{ groupId: "A", items: [line(2)] }]), {
      code: "COST_MISSING",
    });
    const bagId = randomUUID(),
      recipe = randomUUID();
    await client.query(
      "insert into events(id,name,commission_bps,expense) values($1,'Test class',0,0)",
      [loc],
    );
    await client.query(
      "insert into recipes(id,event,detail) values($1,$2,'{}')",
      [recipe, loc],
    );
    await client.query(
      "insert into bags(id,loc,recipe,items) values($1,$2,$3,$4)",
      [bagId, loc, recipe, JSON.stringify([{ skuId: sku + "1", quantity: 1 }])],
    );
    await client.query(
      "insert into stock(loc,sku,units,held) values($1,$2,1,0)",
      [loc + "#" + bagId, sku + "1"],
    );
    const mixed = await quote([group("A", 16), { ...group("B", 1), bagId }]);
    assert.deepEqual(
      mixed.groups.map((g) => g.items[0].available),
      [16, 1],
    );
    assert.equal(mixed.totalPaise, 170000);
    await client.query("update stock set held=1 where loc=$1", [
      loc + "#" + bagId,
    ]);
    await assert.rejects(quote([group("A", 1), { ...group("B", 1), bagId }]), {
      code: "STOCK_CONFLICT",
    });

    // A 99.99% set discount can round one title down to zero even
    // when the combined cart is positive. A zero-paise copy cannot be returned.
    const setId = randomUUID(),
      seal = randomUUID();
    const items = [line(3), line(4)];
    await client.query(
      "insert into recipes(id,event,detail) values($1,$2,$3)",
      [setId, loc, JSON.stringify({ items })],
    );
    await client.query(
      "insert into bags(id,loc,recipe,items) values($1,$2,$3,$4)",
      [seal, loc, setId, JSON.stringify(items)],
    );
    for (const item of items)
      await client.query(
        "insert into stock(loc,sku,units,held) values($1,$2,1,0)",
        [loc + "#" + seal, item.skuId],
      );
    const price = (paise) =>
      client.query("update products set price=$2 where sku=$1", [
        sku + "4",
        paise,
      ]);
    const propose = (rateBps, previous = null) =>
      stockDesk(
        db,
        "proposePrice",
        { role: "ADMIN", uid: "admin", loc },
        { recipeId: setId, rateBps, previous, reason: "Fractional paise test" },
        "",
        1,
      );
    const decide = (row, approve = true) =>
      stockDesk(
        db,
        "decidePrice",
        { role: "ADMIN", uid: "controller", loc },
        { approve },
        row.id,
        row.version,
      );
    const bag = () => ({
      groupId: "Set",
      bagId: seal,
      items: [line(3), line(4)],
    });
    const reject = { code: "SET_DISCOUNT_TOO_HIGH", status: 422 };
    const copies = [{ ...line(3, 3), pricePaise: 4000 }];
    assert.throws(() => priceSaleSet(copies, 9999), reject);
    assert.equal(copies[0].netPaise, 1);
    assert.throws(() => checkReturnableSet(copies), reject);
    assert.doesNotThrow(() =>
      checkReturnableSet([
        { ...line(4), disposition: "EXCLUDE", netPaise: 0 },
        { ...line(3, 3), netPaise: 3 },
      ]),
    );
    const rule = await propose(9999);
    await decide(rule);
    const safe = await quote([bag()]);
    assert.equal(safe.totalPaise, 2);
    assert.ok(safe.groups[0].items.every((i) => i.netPaise === 1));
    await price(900);
    await assert.rejects(quote([bag(), group("Loose", 1)]), reject);
    await assert.rejects(
      offline(
        db,
        "allocateOffline",
        { ...actor, paired: true },
        { shiftId: shift, loose: [], bagIds: [seal] },
        "",
        randomUUID(),
      ),
      reject,
    );
    assert.equal(
      (
        await db.one(
          "select count(*)::int n from offline_grants where shift=$1",
          shift,
        )
      ).n,
      0,
    );
    const reset = await propose(0, rule.id);
    await decide(reset);
    await assert.rejects(propose(9999, reset.id), reject);
    await price(10000);
    const pending = await propose(9999, reset.id);
    await price(900);
    await assert.rejects(decide(pending), reject);
    await decide(pending, false);
    const lower = await propose(500, reset.id);
    await decide(lower);
    const revised = await quote([bag()]);
    assert.equal(revised.totalPaise, 10355);
    assert.deepEqual(
      revised.groups[0].items.map((i) => i.netPaise),
      [9500, 855],
    );
    // Exercise the actual command and the mobile acknowledgement check in
    // the same rolled-back transaction, including a half-paise discount.
    const sale = async (amount, needsSplit = false) => {
      const intent = randomUUID(),
        key = randomUUID();
      const quoted = await sales(
        db,
        "quote",
        actor,
        {
          shiftId: shift,
          saleIntentId: intent,
          cartRevision: 1,
          fulfilmentMode: "IMMEDIATE",
          groups: [{ groupId: "G1", items: [line(6), line(5)] }],
        },
        "",
        1,
        randomUUID(),
        {},
      );
      const entry = readMobilePayment(
        JSON.stringify({
          key,
          version: 1,
          totalPaise: quoted.totalPaise,
          lines: quoted.groups[0].items.map(({ skuId, title, quantity }) => ({
            skuId,
            title,
            quantity,
          })),
          body: {
            saleIntentId: intent,
            quoteId: quoted.quoteId,
            shiftId: shift,
            handoverConfirmed: true,
            tenders: [{ kind: "CASH", amountPaise: 50000 }],
          },
        }),
      );
      assert.ok(entry.request);
      const displayed = responses.quote.parse(
        JSON.parse(JSON.stringify(quoted)),
      );
      assert.equal(matchesCashQuote(entry.request.lines, 1, displayed), true);
      const checkout = (body) => sales(db, "checkout", actor, body, "", 1, key, {});
      assert.equal(quoted.totalPaise, amount);
      if (needsSplit) {
        // Keep half-paise discount arithmetic exact, but only the card can
        // settle the residual three paise. No cash-only sale was posted.
        await assert.rejects(checkout(entry.request.body), {
          code: "CASH_DENOMINATION", status: 422,
        });
        const paid = await checkout({
          ...entry.request.body,
          tenders: [
            { kind: "CASH", amountPaise: 20000 },
            { kind: "CARD", amountPaise: 5003, reference: randomUUID() },
          ],
        });
        assert.equal(paid.totalPaise, amount);
        assert.equal(paid.changePaise, 7500);
        return;
      }
      const posted = await checkout(entry.request.body);
      const receipt = responses.checkout.parse(
        JSON.parse(JSON.stringify(posted)),
      );
      assert.equal(receipt.totalPaise, amount);
      assert.equal(receipt.changePaise, 50000 - amount);
      assert.equal(matchesCashReceipt(entry.request, receipt), true);
      assert.equal(
        matchesCashReceipt(entry.request, {
          ...receipt,
          changePaise: receipt.changePaise - 1,
        }),
        false,
      );
    };
    await sale(20000);
    const discount = await sales(
      db,
      "proposeCounterDiscount",
      { uid: "admin", loc },
      {
        locationId: loc,
        kind: "PERCENT",
        value: 1250,
        minimumPaise: 0,
        previous: null,
        reason: "Counter discount check",
      },
      "",
      1,
      randomUUID(),
      {},
    );
    await sales(
      db,
      "decideCounterDiscount",
      { uid: "controller", loc },
      { approve: true },
      discount.id,
      1,
      randomUUID(),
      {},
    );
    await sale(17500);
    await client.query("update products set price=10004 where sku=$1", [
      sku + "6",
    ]);
    await sale(17503, true);
  } finally {
    await client.query("rollback");
    client.release();
    await pool.end();
  }
});
