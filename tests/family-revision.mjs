import { test } from "node:test";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { pool, sql } from "../dist/apps/api/core.js";
import { orders } from "../dist/apps/api/orders.js";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");
test.after(() => pool.end());

async function session(siblings, run, twins = false) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const db = sql(client),
      loc = "Q-" + randomUUID().slice(0, 8);
    const guest = { uid: loc + "-guest", role: "GUEST", loc },
      reviewer = { uid: loc + "-review", role: "REVIEWER", loc };
    for (const { uid, role } of [guest, reviewer])
      await db.all(
        "insert into users(uid,role,loc,device,password) values($1,$2,$3,'QA','')",
        uid,
        role,
        loc,
      );
    await db.all(
      "insert into events(id,name,commission_bps,expense) values($1,'QA quote review',0,0)",
      loc,
    );
    const book = (title, optional = false) => ({
      skuId: loc + "-" + title,
      title,
      optional,
      pricePaise: 10000,
      quantity: 1,
    });
    const shared = book("Drawing"),
      primer = book("Primer"),
      geometry = book("Geometry"),
      atlas = book("Atlas", true);
    for (const item of [shared, primer, geometry, atlas]) {
      await db.all(
        "insert into products(sku,title,price,cost) values($1,$2,10000,6100)",
        item.skuId,
        item.title,
      );
      await db.all(
        "insert into stock(loc,sku,units,held) values($1,$2,10,0)",
        loc,
        item.skuId,
      );
    }
    const recipe = (classLabel, item) => ({
      classLabel,
      language2: classLabel === "LKG" ? "Hindi" : "Bengali",
      language3: "English",
      recipeId: loc + "-" + classLabel,
      recipeVersion: 1,
      items: [item, shared, { ...atlas, purchaseCost: 6100 }],
    });
    const sets = [recipe("LKG", primer), recipe("5", geometry)];
    for (const r of sets)
      await db.all(
        "insert into recipes(id,event,detail) values($1,$2,$3)",
        r.recipeId,
        loc,
        r,
      );
    let row = await orders(db, "draft", guest, { eventId: loc }, "", 0);
    const act = async (actor, op, b = {}) =>
      (row = await orders(db, op, actor, b, row.id, row.version));
    const choice = ({ recipeId }) => ({ recipeId, exclude: [atlas.skuId] });
    const estimate = await act(guest, "estimate", {
      ...choice(sets[0]),
      ...(siblings ? { siblings: [choice(sets[twins ? 0 : 1])] } : {}),
    });
    assert.ok(!JSON.stringify(estimate).includes("purchaseCost"));
    assert.equal(estimate.totalPaise, siblings ? 40000 : 20000);
    const approve = async (quoteId) => {
      await act(guest, "submit", { quoteId });
      await act(reviewer, "claim");
      return act(reviewer, "approve");
    };
    const holds = async () =>
      (await db.one("select sum(held)::int n from stock where loc=$1", loc)).n;
    const price = (amount) =>
      db.all(
        "update products set price=$1 where sku=$2",
        String(amount),
        shared.skuId,
      );
    const approved = await approve(estimate.quoteId);
    assert.equal(approved.state, "APPROVED");
    assert.equal(await holds(), siblings ? 4 : 2);
    await run({
      list: async (actor = guest) =>
        (await orders(db, "familyOrders", actor, {}, "", 0)).items,
      guest,
      reviewer,
      act,
      price,
      holds,
      shared,
      primer,
      geometry,
      atlas,
      approved,
      approve,
    });
  } finally {
    await client.query("rollback");
    client.release();
  }
}
for (const [siblings, twins, label, language] of [
  [true, false, "LKG + 5", null],
  [true, true, "LKG + LKG", "Hindi"],
  [false, false, "LKG", "Hindi"],
])
  test(
    "Family switcher identifies " + label + " without exposing order contents",
    async () => {
      await session(
        siblings,
        async ({ list, approved, guest, reviewer }) => {
          const rows = await list();
          assert.equal(rows.length, 1);
          const [item] = rows;
          assert.equal(item.classLabel, label);
          assert.equal(item.language2, language);
          assert.equal(item.language3, "English");
          assert.equal(item.id, approved.id);
          assert.equal(item.state, "APPROVED");
          assert.deepEqual(
            Object.keys(item).sort(),
            [
              "id",
              "eventId",
              "school",
              "classLabel",
              "language2",
              "language3",
              "state",
              "createdAt",
            ].sort(),
          );
          assert.deepEqual(
            await list({ ...guest, uid: guest.uid + "-other" }),
            [],
          );
          await assert.rejects(list(reviewer), { status: 403 });
        },
        twins,
      );
    },
  );
for (const number of [1, 2])
  test(
    "A sibling amendment preserves only child " +
      number +
      "'s removed title and requires fresh consent",
    async () => {
      await session(
        true,
        async ({ guest, act, holds, shared, approved, approve }) => {
          const revised = await act(guest, "amend", {
            childNumber: number,
            remove: [shared.skuId],
          });
          assert.equal(await holds(), 0);
          assert.equal(revised.state, "REVISION_REQUIRED");
          assert.equal(revised.totalPaise, 30000);
          assert.equal(revised.previous.totalPaise, 40000);
          assert.notEqual(revised.quoteId, approved.quoteId);
          const current = await act(guest, "track");
          const titles = (group) => group.omittedItems.map((x) => x.title);
          assert.deepEqual(titles(current.childGroups[number - 1]), [
            "Atlas",
            "Drawing",
          ]);
          assert.deepEqual(titles(current.childGroups[2 - number]), ["Atlas"]);
          assert.deepEqual(titles(current), titles(current.childGroups[0]));
          assert.equal(
            current.items.find((i) => i.skuId === shared.skuId).quantity,
            1,
          );
          assert.ok(!JSON.stringify(current).includes("purchaseCost"));
          await assert.rejects(
            act(guest, "submit", { quoteId: approved.quoteId }),
            { code: "REPRICE_REQUIRED" },
          );
          assert.equal((await approve(current.quoteId)).state, "APPROVED");
          assert.equal(await holds(), 3);
        },
      );
    },
  );
test("An over-limit single set cannot drop holds on amendment, while the exact boundary remains available", async () => {
  await session(
    false,
    async ({ guest, act, price, holds, primer, approved }) => {
      const amend = () => act(guest, "amend", { remove: [primer.skuId] });
      await price(1000000000001);
      await assert.rejects(amend(), { code: "ORDER_SIZE", status: 422 });
      assert.equal(await holds(), 2);
      const same = await act(guest, "track");
      assert.equal(same.state, "APPROVED");
      assert.equal(same.version, approved.version);
      assert.equal(same.quoteId, approved.quoteId);
      await price(1000000000000);
      const updated = await amend();
      assert.equal(updated.totalPaise, 1000000000000);
      assert.equal(await holds(), 0);
      assert.deepEqual(
        updated.omittedItems.map((x) => x.title),
        ["Atlas", "Primer"],
      );
    },
  );
});
test("A combined order rejects repricing above the same limit before releasing either child's books", async () => {
  await session(true, async ({ guest, act, price, holds, geometry }) => {
    await price(500000000000);
    await assert.rejects(
      act(guest, "amend", { childNumber: 2, remove: [geometry.skuId] }),
      { code: "ORDER_SIZE", status: 422 },
    );
    assert.equal(await holds(), 4);
  });
});
