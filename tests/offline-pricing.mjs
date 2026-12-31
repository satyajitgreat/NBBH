import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { after, test } from "node:test";
import { pool, sql } from "../dist/apps/api/core.js";
import { sales } from "../dist/apps/api/sales.js";
import { office } from "../dist/apps/api/office.js";
import { offline } from "../dist/apps/api/offline.js";
import { returnCost } from "../dist/apps/api/costing.js";
import { responses } from "../dist/packages/contracts/responses.js";
import { returnValue } from "../dist/packages/discount.js";
import {
  allocationStatus,
  basket,
  confirmOfflineReceipt,
  matchesReservation,
  prepareCash,
  refreshAllocation,
  validCashLedger,
} from "../dist/packages/offline.js";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
after(() => pool.end());

// Use real sales, ledger, pricing and allocation services. Each test owns
// a new shift in a transaction that will be rolled back in full.
async function counter(run) {
  const client = await pool.connect(),
    db = sql(client);
  const loc = "CounterQA",
    skuId = "TestReader",
    shiftId = uuid();
  const actor = {
    loc,
    uid: "PricingTest",
    device: uuid(),
    paired: true,
    shift: shiftId,
    role: "CASHIER",
  };
  const command = (op, body, id = "", user = actor) => sales(db, op, user, body, id, 1, uuid(), {});
  const quote = async (quantity = 1) => {
    const saleIntentId = uuid();
    const q = await command("quote", {
      shiftId,
      saleIntentId,
      cartRevision: 1,
      fulfilmentMode: "IMMEDIATE",
      groups: [{ groupId: "Loose", items: [{ skuId, quantity, disposition: "HAND_OVER" }] }],
    });
    return {
      total: q.totalPaise,
      pay: (tenders) =>
        command("checkout", {
          shiftId,
          saleIntentId,
          quoteId: q.quoteId,
          handoverConfirmed: true,
          tenders,
        }),
    };
  };
  let previous = null;
  const approve = async (value, minimumPaise = 0, kind = "PERCENT") => {
    const draft = await command(
      "proposeCounterDiscount",
      { locationId: loc, kind, value, minimumPaise, previous, reason: "Counter price test" },
      "",
      { uid: "admin", loc },
    );
    await command("decideCounterDiscount", { approve: true }, draft.id, { uid: "controller", loc });
    previous = draft.id;
    return draft.id;
  };
  const request = (quantity, bagIds = []) => ({
    shiftId,
    pricingVersion: 2,
    loose: quantity ? [{ skuId, quantity }] : [],
    bagIds,
  });
  const grant = async (body) =>
    responses.allocateOffline.parse(await offline(db, "allocateOffline", actor, body, "", uuid()));
  const sync = async (g, entry) =>
    responses.syncOffline.parse(
      await offline(db, "syncOffline", actor, entry, g.id, entry.saleIntentId),
    );
  try {
    await client.query("begin");
    await db.all(
      "insert into users(uid,role,loc,device,password) values($1,'CASHIER',$2,$3,'')",
      actor.uid,
      loc,
      actor.device,
    );
    const invite = uuid(),
      email = "pricing@example.invalid";
    await db.all(
      "insert into staff_invites(id,uid,email,role,loc,issuer,status) values($1,$2,$3,'CASHIER',$4,'fixture','USED')",
      invite,
      actor.uid,
      email,
      loc,
    );
    await db.all(
      "insert into staff_identity(uid,email,invitation,salt,factor,last_counter,binding) values($1,$2,$3,'fixture','fixture',0,$4)",
      actor.uid,
      email,
      invite,
      uuid(),
    );
    await db.all("insert into shifts(id,uid,loc,opening) values($1,$2,$3,0)", shiftId, actor.uid, loc);
    await db.all("insert into products(sku,title,price,cost) values($1,'Reader',10000,6000)", skuId);
    await db.all("insert into stock(loc,sku,units,held) values($1,$2,12,0)", loc, skuId);
    await run({ db, loc, skuId, shiftId, actor, command, quote, approve, request, grant, sync });
  } finally {
    await client.query("rollback");
    client.release();
  }
}

const cash = (amountPaise) => ({ kind: "CASH", amountPaise });
const card = (amountPaise) => ({ kind: "CARD", amountPaise, reference: uuid() });
const invalidCash = { code: "CASH_DENOMINATION", status: 422 };
const collect = (g, qty, tender = 10000) =>
  prepareCash({ grant: g, pending: [] }, qty, tender, Date.parse(g.issuedAt), uuid());

test("a frozen 10% discount survives a rule change, reconnect, and lost acknowledgement", () =>
  counter(async ({ db, actor, quote, approve, request, grant, sync, shiftId }) => {
    const id = await approve(1000);
    const online = await (await quote()).pay([cash(10000)]);
    const body = request(2);
    await assert.rejects(grant({ ...body, pricingVersion: undefined }), {
      code: "UPDATE_OFFLINE_COUNTER",
    });
    const g = await grant(body);
    assert.equal(g.lines[0].pricing.counter.id, id);
    await approve(0);
    assert.equal((await quote()).total, 10000);
    const book = collect(g, [1]);
    assert.equal(online.totalPaise, 9000);
    assert.equal(book.latest.totalPaise, 9000);
    assert.equal(book.latest.tenderPaise - book.latest.totalPaise, 1000);
    const wrong = structuredClone(g);
    wrong.lines[0].pricing.counter.minimumPaise++;
    assert.equal(matchesReservation(body, g, wrong), false);
    assert.equal(refreshAllocation(book, wrong).grant.state, "QUARANTINED");
    await assert.rejects(sync(g, { ...book.latest, totalPaise: 10000 }), { code: "CASH_MISMATCH" });
    const receipt = await sync(g, book.latest);
    assert.equal(receipt.counterDiscount.ruleId, id);
    assert.equal(receipt.totalPaise, online.totalPaise);
    assert.equal(returnValue(receipt.groups[0].items, 0, 1), 9000);
    const updated = allocationStatus(
      responses.offlineStatus.parse(await offline(db, "offlineStatus", actor, {}, "", uuid())),
    );
    assert.equal(refreshAllocation(book, updated).grant.state, "OPEN");
    const changed = { ...receipt, counterDiscount: { ...receipt.counterDiscount, ruleId: uuid() } };
    assert.throws(() => confirmOfflineReceipt(book, changed), /Receipt mismatch/);
    assert.equal(book.pending.length, 1);
    assert.equal(confirmOfflineReceipt(book, receipt).pending.length, 0);
    await assert.rejects(sync(g, book.latest), { code: "SEQUENCE_MISMATCH" });
    assert.deepEqual(
      (await db.all("select amount::int as paid from receipts where shift=$1", shiftId)).map(
        (r) => r.paid,
      ),
      [9000, 9000],
    );
    assert.equal(await db.one("select 1 from offline_component_errors where id=$1", g.id), undefined);
  }));

test("minimum applies once to the loose subtotal and never to sealed sets", () =>
  counter(async ({ quote, approve, request, grant }) => {
    await approve(500, 20000, "AMOUNT");
    const g = await grant(request(4));
    const bag = {
      skuId: "BagItem",
      title: "Maths",
      pricePaise: 10000,
      quantity: 1,
      remaining: 1,
      bagId: "Sealed",
      recipeId: "MathSet",
      rateBps: 1000,
    };
    for (const n of [1, 2, 3]) {
      const expected = (await quote(n)).total;
      assert.equal(expected, n * 10000 - (n >= 2 ? 500 : 0));
      const sale = basket([...g.lines, bag], [n, 1]);
      assert.equal(sale.totalPaise, expected + 9000);
      assert.equal(sale.groups[1].pricing.discountPaise, 1000);
      assert.equal(returnValue(sale.groups[0].items, 0, n), expected);
    }
    // Components of an already opened bag are loose, including when the
    // first line of the grant has no copies left to sell.
    const opened = { ...bag, opened: true, quantity: 3, remaining: 2 };
    assert.equal(basket([{ ...g.lines[0], remaining: 0 }, opened], [0, 2]).totalPaise, 19500);
  }));

test("₹87.66 requires card or countable split, and the drawer closes exactly", () =>
  counter(async ({ db, shiftId, command, approve, quote }) => {
    await approve(1234);
    const q = await quote();
    assert.equal(q.total, 8766);
    await assert.rejects(q.pay([cash(10000)]), invalidCash);
    await assert.rejects(q.pay([cash(8766)]), invalidCash);
    await assert.rejects(q.pay([cash(9000), card(100)]), invalidCash);
    assert.equal(await db.one("select 1 from receipts where shift=$1", shiftId), undefined);
    const paid = await q.pay([cash(10000), card(1016)]);
    assert.equal(paid.changePaise, 2250);
    assert.equal((await (await quote()).pay([card(8766)])).changePaise, 0);
    const pieces = [5000, 2000, 500, 200, 50].map((valuePaise) => ({ valuePaise, quantity: 1 }));
    await command("closeShift", { countPaise: 7750, pieces }, shiftId);
    assert.deepEqual(
      await db.one(
        "select expected::int, counted::int, discrepancy,status from shift_control where id=$1",
        shiftId,
      ),
      { expected: 7750, counted: 7750, discrepancy: false, status: "READY" },
    );
  }));

test("new offline cash cannot introduce fractional drawer balances", () =>
  counter(async ({ db, approve, request, grant, sync }) => {
    await approve(1234);
    const g = await grant(request(1));
    assert.throws(() => collect(g, [1]), /50-paise/);
    const receipt = {
      sequence: 1,
      shiftId: g.shiftId,
      quantity: 1,
      quantities: [1],
      totalPaise: 8766,
      tenderPaise: 10000,
      soldAt: g.issuedAt,
      saleIntentId: uuid(),
      handoverConfirmed: true,
    };
    await assert.rejects(sync(g, receipt), invalidCash);
    assert.equal((await db.one("select remaining from offline_grants where id=$1", g.id)).remaining, 1);
  }));

test("pre-upgrade receipts replay at the recorded price even under a new discount", () =>
  counter(async ({ db, skuId, approve, request, grant, sync }) => {
    await db.all("update products set price=8766 where sku=$1", skuId);
    const g = await grant(request(1));
    delete g.lines[0].pricing;
    await db.all("update offline_grants set lines=$2 where id=$1", g.id, JSON.stringify(g.lines));
    await approve(1000);
    const old = {
      sequence: 1,
      shiftId: g.shiftId,
      quantity: 1,
      quantities: [1],
      totalPaise: 8766,
      tenderPaise: 10000,
      soldAt: g.issuedAt,
      saleIntentId: uuid(),
      handoverConfirmed: true,
    };
    const saved = {
      grant: { ...g, remaining: 0, nextSequence: 2, lines: [{ ...g.lines[0], remaining: 0 }] },
      pending: [old],
      latest: old,
    };
    assert.equal(validCashLedger(saved, Infinity, g), true);
    assert.throws(() => collect(g, [1]), /50-paise/);
    const receipt = await sync(g, old);
    assert.equal(receipt.totalPaise, 8766);
    assert.equal(confirmOfflineReceipt(saved, receipt).pending.length, 0);
  }));

test("same SKU across editions keeps invoice order, original cost and partial return details", () =>
  counter(async ({ db, loc, skuId, grant, request, sync }) => {
    const ids = ["A-bag", "B-bag"];
    await db.all("insert into events(id,name,commission_bps,expense) values($1,'Test class',0,0)", loc);
    for (const [i, id] of ids.entries()) {
      const recipe = "Class" + i;
      const items = [{ skuId, quantity: 1, edition: String(2026 + i), recipeVersion: 1 }];
      await db.all(
        "insert into recipes(id,event,detail) values($1,$2,$3)",
        recipe,
        loc,
        JSON.stringify({ items }),
      );
      await db.all(
        "insert into bags(id,loc,recipe,items) values($1,$2,$3,$4)",
        id,
        loc,
        recipe,
        JSON.stringify(items),
      );
      await db.all("insert into stock(loc,sku,units,held) values($1,$2,1,0)", loc + "#" + id, skuId);
    }
    const g = await grant(request(0, ids));
    await db.all("update products set cost=6500 where sku=$1", skuId);
    const book = collect(g, [1, 1], 20000);
    const paid = await sync(g, book.latest);
    assert.deepEqual(
      paid.groups.map((x) => x.items[0].edition),
      ["2026", "2027"],
    );
    const rows = await db.all(
      "select edition,units,unit_cost::int from cost_history where invoice=$1 order by id",
      paid.invoiceId,
    );
    assert.deepEqual(
      rows,
      ["2026", "2027"].map((edition) => ({ edition, units: 1, unit_cost: 6000 })),
    );
    assert.deepEqual(
      await db.all("select units,held from moves where source=$1 and sku=$2", paid.invoiceId, skuId),
      [{ units: -2, held: -2 }],
    );
    await returnCost(db, loc, { invoice: paid.invoiceId, sku: skuId, id: uuid(), qty: 1 }, 1);
    assert.deepEqual(
      await db.one(
        "select edition,unit_cost::int,units from cost_history where invoice=$1 and units<0",
        paid.invoiceId,
      ),
      { edition: "2027", unit_cost: 6000, units: -1 },
    );
  }));

test("a return credit offsets the full replacement price before checking physical cash", () =>
  counter(async ({ db, loc, actor, skuId, quote, approve, shiftId }) => {
    await approve(1234);
    const initial = await (await quote()).pay([card(8766)]);
    const body = {
      invoiceId: initial.invoiceId,
      receiptId: initial.receiptId,
      quantity: 1,
      skuId,
      reason: "Edition correction",
    };
    // A standalone cash refund cannot be represented.
    await assert.rejects(office(db, "refund", actor, body, "", 1), invalidCash);
    // A like-priced replacement needs no cash at all.
    const replacementSkuId = "CorrectEdition";
    await db.all(
      "insert into products(sku,title,price,cost) values($1,'Updated edition',10000,6000)",
      replacementSkuId,
    );
    await db.all("insert into stock(loc,sku,units,held) values($1,$2,1,0)", loc, replacementSkuId);
    const exchange = await office(db, "refund", actor, { ...body, replacementSkuId }, "", 1);
    assert.equal(exchange.differencePaise, 0);
    await office(db, "authorize", { uid: "admin", role: "ADMIN", loc }, {}, exchange.id, 1);
    const posted = await office(
      db,
      "completeExchange",
      actor,
      { differencePaise: 0, verified: true },
      exchange.id,
      2,
    );
    assert.equal(posted.state, "EXCHANGED");
    const balance = await db.one("select refund_capacity($1,null,null)::int cash", shiftId);
    assert.equal(balance.cash, 0);
  }));
