import {verifyPacked,verifyDispatch} from "./openings.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import fs from "node:fs";
import { call } from "../packages/api-client/index.ts";
import { randomUUID as uuid } from "node:crypto";
import { spawnSync } from "node:child_process";
if (process.env.APP_ENV !== "test") throw Error("test only");
const base = "http://127.0.0.1:4100",
  db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
after(() => db.end());
const users = JSON.parse(fs.readFileSync(".local/test/users.json"));
const login = async (userId) => {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body = {}, row = {}, key = uuid()) =>
    call(op, { base, token, body, id: row.id, version: row.version, key });
};
const [admin, controller, buyer, warehouse, bags, cashier, manager, guest] =
  await Promise.all(
    [
      "admin",
      "controller",
      "buyer",
      "warehouse",
      "bags",
      "cashier",
      "manager",
      "school",
    ].map(login),
  );
const expectedAt = new Date(Date.now() + 86400000).toISOString();
const read = async (sql, ...p) => (await db.query(sql, p)).rows[0];
const units = async (loc, sku = "BK20") =>
  Number(
    (await read("select units from stock where loc=$1 and sku=$2", loc, sku))
      ?.units ?? 0,
  );
const report = () => {
  const r = spawnSync(process.execPath, ["scripts/reconcile.mjs"], {
    encoding: "utf8",
  });
  return JSON.parse(r.stdout);
};
test("PO 150, deliver 140, invoice 150, block until 10 arrive. No repeated payable", async () => {
  const po = await admin("purchase", {
    reference: "PO20",
    destination: "warehouse",
    publisher: "P21",
    skuId: "BK20",
    quantity: 150,
    expectedAt,
  });
  await assert.rejects(admin("signPurchase", {}, po), {
    code: "INDEPENDENT_REVIEW",
  });
  assert.equal(
    (await buyer("stockDesk")).purchases.some((x) => x.id === po.id),
    false,
  );
  const signed = await controller("signPurchase", {}, po);
  await assert.rejects(
    warehouse("acceptGoods", { quantity: 1, reference: "GR0" }, signed),
    { status: 403 },
  );
  const partial = await buyer(
    "acceptGoods",
    { quantity: 140, reference: "GR1" },
    signed,
  );
  assert.ok(!("unitCostPaise" in partial));
  assert.equal(partial.remaining, 10);
  const invoice = await admin(
    "matchInvoice",
    {
      quantity: 150,
      reference: "INV20",
      unitPaise: 7000,
      invoiceDate: "2026-12-01",
    },
    partial,
  );
  assert.equal(invoice.state, "DISPUTED");
  assert.equal(await units("warehouse"), 140);
  assert.equal(report().disputed_invoices, "1");
  await assert.rejects(
    buyer("acceptGoods", { quantity: 11, reference: "OVER" }, invoice),
    { code: "EXCESS_RECEIPT" },
  );
  const opts = { quantity: 10, reference: "GR2" },
    key = uuid();
  const finished = await buyer("acceptGoods", opts, invoice, key);
  assert.equal(finished.state, "MATCHED");
  assert.equal(
    (await buyer("acceptGoods", opts, invoice, key)).version,
    finished.version,
  );
  assert.equal(await units("warehouse"), 150);
  assert.equal(
    (
      await read(
        "select sum(amount)::int n from journal where source=$1 and credit='Payable'",
        po.id,
      )
    ).n,
    1050000,
  );
  assert.equal(report().disputed_invoices, "0");
});
test("100 dispatched, 98 received, 2 still in transit, stale and duplicate receipts blocked", async () => {
  const body = {
    reference: "SHIP1",
    skuId: "BK20",
    quantity: 100,
    destination: "shop",
    expectedAt,
  };
  await assert.rejects(cashier("dispatch", body), { status: 403 });
  const key = uuid();
  const t = await buyer("dispatch", body, {}, key);
  assert.equal((await buyer("dispatch", body, {}, key)).id, t.id);
  await assert.rejects(
    buyer("acknowledge", { quantity: 1, reference: "OTHER" }, t),
    { status: 403 },
  );
  // School receipts from other scenarios can exist. The warehouse → shop
  // shipment must be hidden and every visible transfer must involve this site.
  const { locations } = await bags("me");
  const { transfers } = await bags("stockDesk");
  assert.ok(!transfers.some((x) => x.id === t.id));
  assert.ok(transfers.every((x) =>
    locations.includes(x.destination) || locations.includes(x.origin)));
  const first = await warehouse(
    "acknowledge",
    { quantity: 98, reference: "SLIP1" },
    { ...t, id: t.id.toUpperCase() },
  );
  assert.equal(first.remaining, 2);
  assert.equal(await units("transit:" + t.id), 2);
  assert.equal(await units("warehouse"), 50);
  assert.equal(await units("shop"), 98);
  await assert.rejects(
    warehouse("acknowledge", { quantity: 2, reference: "SLIP1" }, first),
    { status: 409 },
  );
  const race = await Promise.allSettled(
    ["SLIP2", "SLIP3"].map((reference) =>
      warehouse("acknowledge", { quantity: 2, reference }, first),
    ),
  );
  assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(race.find((x) => x.status === "rejected").reason.status, 412);
  assert.equal(await units("shop"), 100);
  assert.equal(await units("transit:" + t.id), 0);
  assert.equal(report().transit_drift, "0");
});
test("first count hidden, discrepancy requires separate recount, no write-off, stale cutoff retained", async () => {
  const count = await manager("countStart", { skuId: "BK20" });
  assert.equal(count.expected, undefined);
  const check = await manager("countSubmit", { quantity: 99 }, count);
  assert.equal(check.state, "REVIEW");
  assert.equal(report().unresolved_counts, "1");
  const review = { quantity: 100, reason: "Recount with sealed bin separate" };
  await assert.rejects(manager("countReview", review, check), { status: 403 });
  assert.equal((await admin("countReview", review, check)).state, "CONFIRMED");
  assert.equal(await units("shop"), 100);
  const second = await warehouse("countStart", { skuId: "BK20" });
  await warehouse("receive", {
    reference: "COUNT1",
    skuId: "BK20",
    quantity: 1,
  });
  assert.equal(
    (await warehouse("countSubmit", { quantity: 100 }, second)).state,
    "STALE",
  );
  assert.equal(report().unresolved_counts, "0");
});
test("ADMIN pause affects only one event and retains existing guest access", async () => {
  const { token } = await call("guestSession", { base });
  const draft = await call("draft", { base, token, body: { eventId: "A" } });
  const event = (await admin("serviceEvents")).items.find((x) => x.id === "A");
  const req = { active: false, reason: "Rehearsal stock check" };
  await assert.rejects(guest("eventSwitch", req, event), { status: 403 });
  const paused = await admin("eventSwitch", req, event);
  await assert.rejects(call("draft", { base, token, body: { eventId: "A" } }), {
    code: "EVENT_CLOSED",
  });
  assert.ok((await call("events", { base })).items.some((x) => x.id === "B"));
  assert.equal(
    (await call("track", { base, token, id: draft.id })).id,
    draft.id,
  );
  await admin(
    "eventSwitch",
    { active: true, reason: "Count complete" },
    paused,
  );
});
test("reviewer revises, customer accepts, approved edit releases holds and requires fresh consent", async () => {
  const reviewer = await login("reviewer");
  const { token } = await call("guestSession", { base });
  const g = (op, body = {}, row = {}) =>
    call(op, { base, token, body, id: row.id, version: row.version });
  const draft = await g("draft", { eventId: "A" });
  const quote = await g(
    "estimate",
    { recipeId: "A-5-Hindi", exclude: [] },
    draft,
  );
  const submitted = await g("submit", { quoteId: quote.quoteId }, quote);
  const claimed = await reviewer("claim", {}, submitted);
  const proposal = await reviewer(
    "revise",
    { remove: ["BK3"], reason: "Wrong edition" },
    claimed,
  );
  assert.deepEqual(
    [proposal.state, proposal.previous.totalPaise, proposal.totalPaise],
    ["REVISION_REQUIRED", 100000, 70000],
  );
  await assert.rejects(reviewer("approve", {}, proposal), { status: 409 });
  await assert.rejects(g("submit", { quoteId: quote.quoteId }, proposal), {
    code: "REPRICE_REQUIRED",
  });
  const accepted = await g("submit", { quoteId: proposal.quoteId }, proposal);
  const held = async () =>
    Number((await read("select sum(held) n from stock where loc='A'")).n);
  assert.equal(await held(), 0);
  const approved = await reviewer(
    "approve",
    {},
    await reviewer("claim", {}, accepted),
  );
  assert.equal(await held(), 2);
  const due = await g("tender", {}, approved);
  const changed = await g("amend", { remove: ["BK4"] }, due);
  assert.equal(changed.cashDue, false);
  assert.equal(await held(), 0);
  await assert.rejects(guest("cash", { amountPaise: 70000 }, due), {
    status: 412,
  });
  const final = await g("submit", { quoteId: changed.quoteId }, changed);
  assert.equal(
    (
      await read(
        "select count(*)::int n from quote_consents where order_id=$1",
        final.id,
      )
    ).n,
    3,
  );
  await g("withdraw", { reason: "End of rehearsal" }, final);
  assert.equal(await held(), 0);
});
test("V05 full set 2137.50, removal 1970, stale discount refusal and net refund", async () => {
  const recipeId = "A-V05",
    reason = "Fixture set promotion";
  const items = [
    { skuId: "V05A", quantity: 1, title: "Core", pricePaise: 197000 },
    { skuId: "V05G", quantity: 1, title: "Geography", pricePaise: 28000 },
  ];
  await db.query("insert into recipes values($1,'A',$2)", [
    recipeId,
    { recipeId, classLabel: "5", items },
  ]);
  for (const i of items) {
    await db.query(
      "insert into products(sku,title,price,cost,publisher) values($1,$2,$3,1000,'P1')",
      [i.skuId, i.title, i.pricePaise],
    );
    await db.query("insert into stock values('A',$1,2,0)", [i.skuId]);
    await db.query(
      "insert into moves(loc,sku,units,held,source) values('A',$1,2,0,'V05')",
      [i.skuId],
    );
  }
  await db.query(
    "insert into journal(loc,source,debit,credit,amount) values('A','V05','Inventory','Opening',4000)",
  );
  const me = await guest("me");
  const shiftId = me.activeShiftId ?? (await guest("openShift", {
    deviceId: me.deviceId, locationId: "A", openingCashPaise: 0,
  })).shiftId;
  assert.ok(shiftId);
  const proposal = { recipeId, rateBps: 500, reason, previous: null };
  await assert.rejects(guest("proposePrice", proposal), { status: 403 });
  const draft = await admin("proposePrice", proposal);
  await assert.rejects(admin("decidePrice", { approve: true }, draft), {
    status: 403,
  });
  const group = (bagId, omit) => ({
    groupId: "child",
    bagId,
    items: items.map(({ skuId, quantity }) => ({
      skuId,
      quantity,
      disposition: omit && skuId === "V05G" ? "EXCLUDE" : "HAND_OVER",
    })),
  });
  const quote = (saleIntentId, bagId, cartRevision, omit = false) =>
    guest("quote", {
      saleIntentId,
      shiftId,
      cartRevision,
      fulfilmentMode: "IMMEDIATE",
      groups: [group(bagId, omit)],
    });
  const post = (saleIntentId, q) =>
    guest(
      "checkout",
      {
        saleIntentId,
        shiftId,
        quoteId: q.quoteId,
        handoverConfirmed: true,
        tenders: [{ kind: "CASH", amountPaise: q.totalPaise }],
      },
      q,
    );
  const intent = uuid(),
    bagId = uuid();
  await bags("seal", { bagId, recipeId });
  await verifyPacked(admin,bagId);
  const old = await quote(intent, bagId, 1);
  assert.equal(old.totalPaise, 225000);
  await controller("decidePrice", { approve: true }, draft);
  await assert.rejects(post(intent, old), { status: 409 });
  const full = await quote(intent, bagId, 2);
  assert.equal(full.totalPaise, 213750);
  const changed = await quote(intent, bagId, 3, true);
  assert.equal(changed.totalPaise, 197000);
  assert.equal(changed.groups[0].pricing.reductionPaise, 16750);
  const loose = await units("A", "V05G");
  await post(intent, changed);
  assert.equal(await units("A", "V05G"), loose + 1);
  const next = uuid(),
    second = uuid();
  await bags("seal", { bagId: second, recipeId });
  await verifyPacked(admin,second);
  const sale = await post(next, await quote(next, second, 1));
  const req = await guest("refund", {
    invoiceId: sale.invoiceId,
    skuId: "V05G",
    quantity: 1,
    reason: "Return Geography",
  });
  assert.equal(
    Number(
      (await read("select amount from refunds where id=$1", req.id)).amount,
    ),
    26600,
  );
  await controller("authorize", {}, req);
});
test("discount history retained and concurrent decisions cannot both succeed", async () => {
  const recipeId = "A-V05";
  const prior = (await admin("setPrices")).items.find((r) => r.id === recipeId);
  assert.equal(prior.rateBps, 500);
  const proposal = {
    recipeId,
    reason: "End full-set promotion",
    rateBps: 0,
    previous: prior.previous,
  };
  await assert.rejects(admin("proposePrice", { ...proposal, previous: null }), {
    status: 412,
  });
  const draft = await admin("proposePrice", proposal);
  const outcomes = await Promise.allSettled(
    [true, false].map((approve) =>
      controller("decidePrice", { approve }, draft),
    ),
  );
  assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
  assert.equal(
    outcomes.find((o) => o.status === "rejected").reason.status,
    412,
  );
  await assert.rejects(
    db.query("update set_prices set rate_bps=700 where id=$1", [
      prior.previous,
    ]),
    /immutable/,
  );
});
