import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import fs from "node:fs";
import pg from "pg";
import { call } from "../packages/api-client/index.ts";
import { allocate } from "../packages/sorting.ts";
import { project, timeline } from "../packages/workflow.ts";
import { target } from "../database/target.mjs";
if (process.env.APP_ENV !== "test") throw Error("Synthetic test only");
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
const db = new pg.Client(target().config);
await db.connect();
after(() => db.end());
const users = JSON.parse(fs.readFileSync(".local/test/users.json"));
async function login(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, id, body, version, key = uuid()) =>
    call(op, { base, id, body, version, token, key });
}
const ref = uuid().slice(0, 7).toUpperCase();
const due = new Date(Date.now() + 86400000 * 6).toISOString().slice(0, 10);
const eta = new Date(Date.now() + 86400000 * 2).toISOString();
const loc = "warehouse";
const query = async (sql, ...params) => (await db.query(sql, params)).rows[0];
const testSku = "BOOK-" + ref;
const stock = () =>
  query("select units,held from stock where loc=$1 and sku=$2", loc, testSku);
test("Shared book is split once, ordered by deadline, with loose and late supply separated", () => {
  const b = (label, due, sets) => ({
    label,
    id: label,
    due,
    sets,
    active: true,
    items: [{ skuId: "A", quantity: 2, placed: 0, sent: 0 }],
  });
  const bins = [b("B", "2030-02-05", 10), b("A", "2030-02-02", 10)];
  const result = allocate(
    bins,
    [{ carton: "C", skuId: "A", units: 24 }],
    [
      {
        skuId: "A",
        free: 5,
        incoming: [
          { eta: "2030-02-04", quantity: 3 },
          { eta: "2030-02-07", quantity: 15 },
        ],
      },
    ],
    "2030-02-01",
  );
  assert.deepEqual(
    result.routes.map((t) => [t.label, t.units]),
    [
      ["A", 20],
      ["B", 4],
      ["B", 5],
    ],
  );
  assert.deepEqual([result.needs[0].gap, result.needs[0].review], [8, 15]);
});
test("Approved PO → split carton → protected bins → school acknowledgement", async () => {
  const [admin, review, wh, other, cash, receiver] = await Promise.all(
    ["admin", "controller", "buyer", "warehouse", "cashier", "bags"].map(login),
  );
  const read = () => wh("dockDesk", loc);
  await assert.rejects(cash("dockDesk", loc), { status: 403 });
  await assert.rejects(other("dockDesk", loc), { status: 403 });
  await db.query(
    "insert into products(sku,title,category,price,cost,publisher) select $1,title,category,price,cost,publisher from products where sku='BK2'",
    [testSku],
  );
  const start = (await stock()) ?? { units: 0, held: 0 };
  const lists = [];
  for (const [event, qty] of [
    ["A", 40],
    ["B", 30],
  ]) {
    const recipeId = event + "-" + ref;
    await db.query(
      "insert into recipes(id,event,detail) select $1,event,jsonb_set(replace(detail::text,'BK2',$3)::jsonb,'{recipeId}',to_jsonb($1::text)) from recipes where id=$2",
      [recipeId, event + "-5-Hindi", testSku],
    );
    const label = event + "-" + ref;
    const fields = { label, recipeId, sets: qty, due };
    await assert.rejects(wh("addBin", loc, fields), { status: 403 });
    const bin = await admin("addBin", loc, fields);
    lists.push({ ...fields, id: bin.id });
  }
  const draft = await admin("purchase", undefined, {
    reference: "PO-" + ref,
    destination: loc,
    publisher: "P3",
    expectedAt: eta,
    lines: [
      { skuId: testSku, quantity: 80 },
      { skuId: "BK107", quantity: 3 },
    ],
  });
  const input = {
    carrier: "Example transport",
    lr: "LR/" + ref,
    mode: "PICKUP",
    cartons: 2,
    eta,
  };
  await assert.rejects(wh("addLoad", draft.id, input, draft.version), {
    status: 403,
  });
  const po = await review("signPurchase", draft.id, {}, draft.version);
  const load = await wh("addLoad", po.id, input, po.version);
  await assert.rejects(wh("addLoad", po.id, input, po.version), {
    status: 409,
  });
  const arrival = await read(),
    cartons = arrival.cartons.filter((c) => c.loadId === load.id);
  assert.equal(cartons.length, 2);
  assert(!JSON.stringify(arrival).includes("CostPaise"));
  assert.deepEqual((await stock()) ?? { units: 0, held: 0 }, start);
  await assert.rejects(
    wh(
      "acceptGoods",
      po.id,
      { reference: ref, lines: [{ skuId: testSku, quantity: 1 }] },
      po.version,
    ),
    { code: "USE_CARTON_RECEIPT" },
  );
  const carton = cartons[0].id;
  const body = {
    checked: true,
    lines: [
      { skuId: testSku, quantity: 60 },
      { skuId: "BK107", quantity: 3 },
    ],
    exceptions: [{ description: "Damaged " + testSku, quantity: 2 }],
  };
  await assert.rejects(other("checkCarton", carton, body, po.version), {
    status: 403,
  });
  await assert.rejects(
    wh(
      "checkCarton",
      carton,
      { ...body, lines: [{ skuId: testSku, quantity: 81 }] },
      po.version,
    ),
    { code: "EXCESS_RECEIPT" },
  );
  const key = uuid(),
    first = await wh("checkCarton", carton, body, po.version, key);
  assert.equal(
    (await wh("checkCarton", carton, body, po.version, key)).reference,
    first.reference,
  );
  await assert.rejects(wh("checkCarton", carton, body, po.version), {
    code: "CARTON_ALREADY_CHECKED",
  });
  assert.deepEqual(await stock(), {
    units: start.units + 60,
    held: start.held + 60,
  });
  const state = await read();
  assert.equal(
    state.orders
      .find((o) => o.id === po.id)
      .lines.find((x) => x.skuId === testSku).remaining,
    20,
  );
  const tasks = allocate(state.bins, state.stacks, state.supply, state.today);
  assert.deepEqual(
    tasks.routes.filter((r) => r.carton === carton).map((r) => r.units),
    [40, 20],
  );
  assert.equal(tasks.needs.find((n) => n.skuId === testSku).gap, 0);
  const shelf = {
    skuId: "BK107",
    checked: true,
    quantity: 3,
    reason: "Shelf Z1",
  };
  await wh("shelfStock", carton, shelf, 1);
  const b = lists[0],
    place = {
      label: b.label,
      carton,
      skuId: testSku,
      quantity: 40,
      checked: true,
    };
  await assert.rejects(
    wh("routeStock", b.id, { ...place, label: "OTHER" }, 1),
    { code: "WRONG_BIN" },
  );
  await assert.rejects(wh("routeStock", b.id, { ...place, quantity: 41 }, 1), {
    code: "CHECK_DESTINATIONS",
  });
  const race = await Promise.allSettled([
    wh("routeStock", b.id, place, 1),
    wh("routeStock", b.id, place, 1),
  ]);
  assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(race.find((x) => x.status === "rejected").reason.status, 412);
  assert.deepEqual(await stock(), {
    units: start.units + 60,
    held: start.held + 60,
  });
  const second = lists[1];
  await wh(
    "routeStock",
    second.id,
    { ...place, quantity: 20, label: second.label },
    1,
  );
  await wh(
    "releaseBin",
    second.id,
    {
      label: second.label,
      quantity: 1,
      skuId: testSku,
      reason: "Checked shelf",
      checked: true,
    },
    2,
  );
  assert.deepEqual(await stock(), {
    units: start.units + 60,
    held: start.held + 59,
  });
  const send = await wh(
    "sendBin",
    b.id,
    {
      skuId: testSku,
      label: b.label,
      reference: "S-" + ref,
      quantity: 40,
      expectedAt: eta,
      checked: true,
    },
    2,
  );
  await receiver(
    "acknowledge",
    send.id,
    { quantity: 40, reference: "IN-" + ref },
    1,
  );
  assert.deepEqual(await stock(), {
    units: start.units + 20,
    held: start.held + 19,
  });
  const now = await read();
  const history = await wh("schoolWorkflow");
  const movement = timeline(history).filter(
    (e) => e.po === "PO-" + ref || lists.some((bin) => bin.id === e.binId),
  );
  const run = project(
    history.plans,
    history.bins.filter((x) => lists.some((y) => x.id === y.id)),
    movement,
  );
  assert.deepEqual(
    movement.map((e) => e.kind),
    ["LOAD", "CARTON", "SHELF", "PLACE", "PLACE", "RELEASE", "SEND", "ACK"],
  );
  assert.equal(movement[1].lr, input.lr);
  assert.equal(run.total.books, 63);
  assert.equal(run.total.review, 2);
  assert.equal(run.total.assigned, 59);
  assert.equal(run.total.atDock, 0);
  // The missing components prevent complete sets, even after a bin transfer.
  assert.equal(run.total.sorted, 0);
  assert.equal(movement.at(-1).reference, "IN-" + ref);
  const station = await receiver("schoolWorkflow");
  assert.ok(
    station.events.some((e) => e.kind === "ACK" && e.reference === "IN-" + ref),
  );
  assert.ok(!station.events.some((e) => e.lr === input.lr));
  assert.ok(!JSON.stringify(await other("schoolWorkflow")).includes(testSku));
  assert.equal(
    now.bins.find((x) => x.id === b.id).items.find((i) => i.skuId === testSku)
      .sent,
    40,
  );
  assert.equal(
    (
      await query(
        "select count(*)::int n from journal where source like $1",
        "%" + first.reference + "%",
      )
    ).n,
    2,
  );
  assert.equal(
    (
      await query(
        "select count(*)::int n from stock full join (select loc,sku,sum(units) u,sum(held) h from moves group by loc,sku) m using(loc,sku) where units is distinct from u or held is distinct from h",
      )
    ).n,
    0,
  );
});
