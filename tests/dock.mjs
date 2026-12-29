import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import fs from "node:fs";
import pg from "pg";
import { call } from "../packages/api-client/index.ts";
import { allocate, draftLimit, eligibleCopies } from "../packages/sorting.ts";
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
  assert.deepEqual(
    result.coverage.map((r) => [r.label, r.available, r.forecast]),
    [
      ["A", 10, 10],
      ["B", 4, 6],
    ],
  );
  assert.equal(draftLimit(result.needs[0]), 0);
});
test("A pupil missing two titles counts once, drafts never count as stock", () => {
  const bin = {
    id: "5",
    school: "River",
    label: "RV-05-B",
    sets: 25,
    active: true,
    variant: "Class 5",
    due: "2030-01-05",
    items: [
      { skuId: "M", quantity: 1, placed: 12, sent: 3 },
      { skuId: "R", quantity: 2, placed: 25, sent: 5 },
    ],
  };
  const supply = [
    { skuId: "M", free: 0, pending: 7, incoming: [] },
    { skuId: "R", free: 3, incoming: [{ quantity: 2, eta: "2030-01-04" }] },
  ];
  const result = allocate(
    [bin, { ...bin, id: "closed", active: false }],
    [],
    supply,
    "2030-01-01",
  );
  assert.equal(result.coverage.length, 1);
  const [r] = result.coverage;
  assert.deepEqual(
    [r.assigned, r.available, r.forecast, r.sets - r.forecast],
    [15, 15, 15, 10],
  );
  assert.deepEqual(
    r.lines.map((x) => x.gap),
    [10, 15],
  );
  assert.equal(draftLimit(result.needs[0]), 3);
  assert.equal(eligibleCopies(result.coverage, "M", "2030-01-05"), 10);
  assert.equal(eligibleCopies(result.coverage, "M", "2030-01-06"), 0);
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
    await assert.rejects(admin("addBin", loc, {...fields, due:"0000-01-01"}), {status:422});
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
  for (const eta of ["0000-01-01T00:00:00Z", "2030-04-01T10:00:00+20:00"])
    await assert.rejects(wh("addLoad", po.id, {...input, eta}, po.version), {status:422});
  const load = await wh("addLoad", po.id, input, po.version);
  await assert.rejects(wh("addLoad", po.id, input, po.version), {
    status: 409,
  });
  const arrival = await read(),
    cartons = arrival.cartons.filter((c) => c.loadId === load.id);
  assert.equal(cartons.length, 2);
  const change = "updateCarrierEta";
  const delay = {
    eta: new Date(Date.now() + 86400000 * 8).toISOString(),
    reason: "Eastern Carrier depot confirmed a delay",
  };
  await assert.rejects(other(change, load.id, delay, 1), { status: 403 });
  await assert.rejects(
    wh(change, load.id, { ...delay, eta: new Date(0).toISOString() }, 1),
    { code: "ARRIVAL_IN_PAST" },
  );
  const changes = await Promise.allSettled(
    [admin, wh].map((actor) => actor(change, load.id, delay, 1)),
  );
  assert.equal(changes.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(changes.find((r) => r.status === "rejected").reason.status, 412);
  const delayed = await read();
  const late = delayed.cartons.find((x) => x.loadId === load.id);
  assert.deepEqual(
    [late.originalEta, late.eta, late.etaVersion],
    [eta, delay.eta, 2],
  );
  const expected = allocate(
    delayed.bins,
    delayed.stacks,
    delayed.supply,
    delayed.today,
  ).needs.find((x) => x.skuId === testSku);
  assert.deepEqual(
    [expected.gap, expected.review, expected.timely, draftLimit(expected)],
    [70, 80, 0, 0],
  );
  const schedule = await query(
    "select expected_at,remaining from scheduled_supply where sku=$1",
    testSku,
  );
  assert.deepEqual(
    [schedule.expected_at.toISOString(), schedule.remaining],
    [delay.eta, 80],
  );
  await wh(
    change,
    load.id,
    { eta, reason: "Rebooked on the original service" },
    2,
  );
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
  await wh("shelfStock", carton.toUpperCase(), shelf, 1);
  const b = lists[0],
    place = {
      label: b.label,
      carton: carton.toUpperCase(),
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
    second.id.toUpperCase(),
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
    [
      "LOAD",
      "ETA",
      "ETA",
      "CARTON",
      "SHELF",
      "PLACE",
      "PLACE",
      "RELEASE",
      "SEND",
      "ACK",
    ],
  );
  assert.equal(movement[1].lr, input.lr);
  assert.equal(movement[1].eta, delay.eta);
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

test("School shortages produce one draft per request, never an automatic order or receipt", async () => {
  const [admin, review, wh] = await Promise.all(
    ["admin", "controller", "buyer"].map(login),
  );
  const skuId = "GAP-" + ref,
    recipeId = "GAP-5-" + ref;
  await db.query(
    "insert into products(sku,title,category,price,cost,publisher) select $1,title,category,price,cost,publisher from products where sku='BK2'",
    [skuId],
  );
  await db.query(
    "insert into recipes(id,event,detail) select $1,event,jsonb_set(replace(detail::text,'BK2',$3)::jsonb,'{recipeId}',to_jsonb($1::text)) from recipes where id=$2",
    [recipeId, "A-5-Hindi", skuId],
  );
  await admin("addBin", loc, { label: "RV-" + ref, recipeId, sets: 10, due });
  const op = "draftShortagePurchase",
    body = {
      reference: "REQ-" + ref,
      publisher: "P3",
      expectedAt: eta,
      lines: [{ skuId, quantity: 10 }],
    };
  const need = async () => {
    const s = await wh("dockDesk", loc);
    return allocate(s.bins, s.stacks, s.supply, s.today).needs.find(
      (n) => n.skuId === skuId,
    );
  };
  assert.equal(draftLimit(await need()), 10);
  await assert.rejects(wh(op, loc, body), { status: 403 });
  await assert.rejects(admin(op, loc, { ...body, publisher: "P1" }), {
    code: "SHORTAGE_CHANGED",
  });
  await assert.rejects(
    admin(op, loc, { ...body, lines: [{ skuId, quantity: 11 }] }),
    { code: "SHORTAGE_CHANGED" },
  );
  await assert.rejects(
    admin(op, loc, {
      ...body,
      expectedAt: new Date(Date.now() + 86400000 * 8).toISOString(),
    }),
    { code: "ARRIVAL_AFTER_PACK_DATE" },
  );
  const attempts = [0, 1].map((i) => ({
    ...body,
    reference: body.reference + "-" + i,
  }));
  const keys = [uuid(), uuid()];
  const submit = (i) => admin(op, loc, attempts[i], undefined, keys[i]);
  const race = await Promise.allSettled([submit(0), submit(1)]);
  assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(
    race.find((x) => x.status === "rejected").reason.code,
    "SHORTAGE_CHANGED",
  );
  const i = race.findIndex((x) => x.status === "fulfilled"),
    draft = race[i].value;
  assert.equal(draft.state, "DRAFT");
  assert.equal((await submit(i)).id, draft.id);
  const waiting = await need();
  assert.deepEqual(
    [waiting.gap, waiting.pending, waiting.timely, draftLimit(waiting)],
    [10, 10, 0, 0],
  );
  await assert.rejects(admin("signPurchase", draft.id, {}, draft.version), {
    code: "INDEPENDENT_REVIEW",
  });
  assert.equal(draft.schoolDraft, true);
  // A different proposed purchase now covers part of the same shortage.
  const manual = await admin("purchase", undefined, {
    reference: "MAN-" + ref,
    publisher: body.publisher,
    expectedAt: eta,
    destination: loc,
    skuId,
    quantity: 4,
  });
  assert.equal(manual.schoolDraft, false);
  await assert.rejects(review("signPurchase", draft.id, {}, draft.version), {
    code: "SHORTAGE_CHANGED",
  });
  const close = "closePurchaseDraft",
    why = { reason: "Duplicate proposal for this title" };
  await assert.rejects(wh(close, manual.id, why, manual.version), {
    status: 403,
  });
  const withdrawn = await admin(close, manual.id, why, manual.version);
  assert.equal(withdrawn.state, "WITHDRAWN");
  assert.ok(withdrawn.lines.every(line => line.remaining === 0));
  assert.equal(withdrawn.closure.actor, "admin");
  await assert.rejects(
    review("signPurchase", manual.id, {}, withdrawn.version),
    { code: "DRAFT_CLOSED" },
  );
  assert.equal((await need()).pending, 10);
  const declined = await review(close, draft.id, why, draft.version);
  assert.equal(declined.state, "DECLINED");
  assert.ok(declined.lines.every(line => line.remaining === 0));
  assert.equal(declined.closure.reason, why.reason);
  assert.equal(draftLimit(await need()), 10);
  assert.equal(
    (await review("stockDesk")).purchases.find((x) => x.id === draft.id).state,
    "DECLINED",
  );
  const again = await admin(op, loc, { ...body, reference: "FRESH-" + ref });
  const signed = await review("signPurchase", again.id, {}, again.version);
  await assert.rejects(admin(close, signed.id, why, signed.version), {
    code: "REVIEW_ORDER",
  });
  const approved = await need();
  assert.deepEqual(
    [approved.gap, approved.pending, approved.timely, draftLimit(approved)],
    [0, 0, 10, 0],
  );
  await assert.rejects(admin(op, loc, body), { code: "SHORTAGE_CHANGED" });
  const concurrent = await admin("purchase", undefined, {
    reference: "RACE-" + ref,
    publisher: body.publisher,
    expectedAt: eta,
    destination: loc,
    skuId,
    quantity: 1,
  });
  const finish = await Promise.allSettled([
    admin(close, concurrent.id, why, concurrent.version),
    review("signPurchase", concurrent.id, {}, concurrent.version),
  ]);
  assert.equal(finish.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    finish.find((r) => r.status === "rejected").reason.code,
    "STALE_VERSION",
  );
  assert.equal(
    (
      await query(
        "select count(*)::int n from procurement p join purchase_draft_closures c on c.purchase_id=p.id where p.approver is not null",
      )
    ).n,
    0,
  );
  assert.equal(
    (await query("select count(*)::int n from moves where sku=$1", skuId)).n,
    0,
  );
});

test("Closing a purchase draft clears every open line and preserves original quantities", async () => {
  const { default: Excel } = await import("exceljs");
  const [admin, review, warehouse] = await Promise.all(
    ["admin", "controller", "warehouse"].map(login),
  );
  const lines = [
    { skuId: "BK5", quantity: 4 },
    { skuId: "BK110", quantity: 7 },
  ];
  for (const [state, close] of [
    ["WITHDRAWN", admin],
    ["DECLINED", review],
  ]) {
    const order = await admin("purchase", undefined, {
      reference: ref + "-" + state,
      publisher: "P6",
      destination: "shop",
      expectedAt: eta,
      lines,
    });
    assert.deepEqual(
      order.lines.map((row) => row.remaining),
      [4, 7],
    );
    const closed = await close(
      "closePurchaseDraft",
      order.id,
      { reason: "Synthetic duplicate order" },
      order.version,
    );
    const listed = (await admin("stockDesk")).purchases.find(
      (row) => row.id === order.id,
    );
    for (const row of [closed, listed]) {
      assert.equal(row.state, state);
      assert.equal(row.remaining, 0);
      assert.deepEqual(
        row.lines.map((l) => [l.quantity, l.received, l.remaining]),
        [
          [4, 0, 0],
          [7, 0, 0],
        ],
      );
    }
    const book = new Excel.Workbook();
    await book.xlsx.load(
      Buffer.from(await (await admin("purchaseExcel", order.id)).arrayBuffer()),
    );
    assert.deepEqual(
      book.worksheets[0]
        .getSheetValues()
        .slice(4)
        .map((row) => row.slice(1, 5)),
      [
        ["BK5", 4, 0, 0],
        ["BK110", 7, 0, 0],
      ],
    );
    for (const op of ["purchaseExcel", "purchasePdf"])
      await assert.rejects(warehouse(op, order.id), { status: 403 });
  }
});
