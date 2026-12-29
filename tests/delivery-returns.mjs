import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID as uuid } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import Excel from "exceljs";
import { chromium } from "playwright-core";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
import { project, timeline } from "../packages/workflow.ts";
import { verifyPacked, verifyDispatch } from "./openings.mjs";
if (process.env.APP_ENV !== "test") throw Error("Only synthetic test data");
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
const db = new pg.Client(target().config);
await db.connect();
after(() => db.end());
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
async function login(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body = {}, row = {}, key = uuid()) =>
    call(op, { base, token, body, id: row.id, version: row.version, key });
}
const [admin, station, school, other, cash] = await Promise.all(
  ["admin", "bags", "warehouse", "buyer", "cashier"].map(login),
);
const deny = (p, code) => assert.rejects(p, { code });
async function copyList(recipe) {
  const id = uuid();
  const { rowCount } = await db.query(
    "insert into recipes(id,event,detail) select $1,event,detail||jsonb_build_object('recipeId',$1::text) from recipes where id=$2",
    [id, recipe],
  );
  assert.equal(rowCount, 1, "Missing booklist fixture " + recipe);
  return id;
}
const ids = [await copyList("A-5-Hindi"), await copyList("A-6-Hindi-French")];
const report = () => {
  const child = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../scripts/reconcile.mjs", import.meta.url))],
    { encoding: "utf8" },
  );
  if (child.error) throw child.error;
  assert.ok(child.stdout, child.stderr);
  return JSON.parse(child.stdout);
};
const before = report();
async function dispatch(bagId) {
  const { seal } = await verifyDispatch(admin, station, bagId, "shop");
  const payload = {
    bagId,
    destination: "shop",
    seal,
    reference: uuid(),
    expectedAt: new Date(Date.now() + 3600000).toISOString(),
    checked: true,
  };
  return { ...(await station("sendBag", payload)), seal };
}
const find = async (actor, id) =>
  (await actor("deliveryDesk")).cases.find((c) => c.id === id);
const ack = (t) => ({
  bagId: t.bagId,
  seal: t.seal,
  reference: uuid(),
  checked: true,
});
test("Returns preserve custody, permit one matched replacement and reconcile without acknowledging the rejected original", async () => {
  await deny(cash("deliveryDesk"), "FORBIDDEN");
  for (const kind of ["DAMAGED_SEAL", "MISSING_BOOKS", "WRONG_CLASS"]) {
    const start = (await admin("report")).physical;
    const recipeId = ids[0],
      expected = ids[Number(kind === "WRONG_CLASS")];
    const [bag] = (
      await station("bulkPack", {
        plans: [{ recipeId, quantity: 1 }],
        reason: "Return test",
        checked: true,
      })
    ).items;
    await verifyPacked(admin, bag.id);
    const t = await dispatch(bag.id);
    const full = bag.items.map(({ skuId, quantity }) => ({ skuId, quantity }));
    const counted = full.map((x, i) => ({
      ...x,
      quantity: kind === "MISSING_BOOKS" && !i ? 0 : x.quantity,
    }));
    const issue = {
      bagId: bag.id,
      kind,
      expected,
      reason: "Delivery inspection",
      observed: kind === "MISSING_BOOKS" ? counted : [],
      checked: true,
    };
    await deny(other("rejectDelivery", issue, t), "FORBIDDEN");
    await deny(
      school("rejectDelivery", { ...issue, bagId: uuid() }, t),
      "WRONG_SEAL",
    );
    await deny(
      school("rejectDelivery", { ...issue, expected: "B-6-Hindi-French" }, t),
      "INVALID_REPLACEMENT_CLASS",
    );
    if (kind === "MISSING_BOOKS")
      await deny(
        school("rejectDelivery", { ...issue, observed: full }, t),
        "NO_SHORTAGE",
      );
    const key = uuid();
    const first = await school("rejectDelivery", issue, t, key);
    const rejected = (await admin("report")).physical;
    assert.equal(rejected.awaitingReturn,start.awaitingReturn+1);
    assert.equal(rejected.handoverComplete,false);
    assert.equal(rejected.consistentCounts,true);
    assert.deepEqual(
      await school("rejectDelivery", issue, t, key).then(({ id, bagId }) => ({
        id,
        bagId,
      })),
      { id: t.id, bagId: first.bagId },
    );
    await deny(school("rejectDelivery", issue, t), "DELIVERY_REJECTED");
    await deny(school("receiveBag", ack(t), t), "DELIVERY_REJECTED");
    assert.ok(
      !(await school("schoolFulfilment")).shipments.some((s) => s.id === t.id),
    );
    assert.ok(!(await school("bagTransfers")).items.some((s) => s.id === t.id));
    assert.equal(await find(other, t.id), undefined);
    assert.equal((await find(admin, t.id)).received, null);
    const action = { recipeId: expected, checked: true };
    await deny(station("packReplacement", action, t), "RETURN_REQUIRED");
    const handback = {
      bagId: bag.id,
      counted,
      reference: uuid(),
      checked: true,
    };
    await deny(school("returnDelivery", handback, t), "FORBIDDEN");
    await deny(
      station("returnDelivery", { ...handback, counted: counted.slice(1) }, t),
      "COUNT_EVERY_LINE",
    );
    await station("returnDelivery", handback, t);
    const returned = (await admin("report")).physical;
    assert.equal(returned.awaitingReturn,start.awaitingReturn);
    assert.equal(returned.awaitingReplacement,start.awaitingReplacement+1);
    assert.equal(returned.returnsClear,false);
    await deny(station("returnDelivery", handback, t), "ALREADY_RETURNED");
    await deny(
      station("packReplacement", { ...action, recipeId: uuid() }, t),
      "INVALID_REPLACEMENT_CLASS",
    );
    if (kind==="WRONG_CLASS") {
      const newer = uuid();
      await db.query("insert into recipes select $1,event,detail || jsonb_build_object('recipeId',$1::text) from recipes where id=$2",[newer,expected]);
      await db.query("insert into recipe_replacements values ($1,$2)",[expected,newer]);
      await deny(station("bulkPack",{plans:[{recipeId:expected,quantity:1}],checked:true,reason:"Another batch"}),"INVALID_RECIPE");
      await deny(station("packReplacement",{...action,recipeId:newer},t),"INVALID_REPLACEMENT_CLASS");
      const plan=(await station("schoolFulfilment")).plans.find(p=>p.id===expected);
      assert.ok(plan && !plan.active && plan.buildable>0);
    }
    const race = await Promise.allSettled([
      station("packReplacement", action, t),
      station("packReplacement", action, t),
    ]);
    assert.equal(
      race.filter((r) => r.status === "fulfilled").length,
      1,
      JSON.stringify(race),
    );
    const { bagId } = race.find((r) => r.status === "fulfilled").value;
    assert.notEqual(bagId, t.bagId);
    await verifyPacked(admin, bagId);
    await deny(
      station(
        "breakBag",
        { recipeId: null, checked: true, reason: "Wrong route" },
        { id: bagId },
      ),
      "WRONG_REPLACEMENT_ROUTE",
    );
    await deny(
      station("requestOpening", { bagId, destination: "warehouse" }),
      "WRONG_REPLACEMENT_ROUTE",
    );
    const next = await dispatch(bagId);
    const moving = (await admin("report")).physical;
    assert.equal(moving.inTransit,start.inTransit+1);
    assert.equal(moving.awaitingReplacement,start.awaitingReplacement);
    assert.equal(moving.originals,start.originals+1);
    assert.ok(
      !JSON.stringify(await school("deliveryDesk")).includes(next.seal),
    );
    const receipt = ack(next);
    await deny(
      school("receiveBag", receipt, next),
      "REPLACEMENT_COUNT_REQUIRED",
    );
    receipt.contentsChecked = true;
    await deny(
      school("receiveBag", { ...receipt, seal: uuid() }, next),
      "WRONG_SECURITY_SEAL",
    );
    await school("receiveBag", receipt, next);
    const received = (await admin("report")).physical;
    assert.equal(received.attempts,start.attempts+2);
    assert.equal(received.replacementsReceived,start.replacementsReceived+1);
    assert.equal(received.acknowledged,start.acknowledged+1);
    assert.equal(received.verified,start.verified+1);
    assert.equal(received.consistentCounts,true);
    await deny(school("receiveBag", receipt, next), "ALREADY_RECEIVED");
    await deny(
      school("rejectDelivery", { ...issue, bagId }, next),
      "ALREADY_RECEIVED",
    );
    const final = await find(school, t.id);
    assert.equal(final.receipt, receipt.reference.toUpperCase());
    assert.equal(final.seal, next.seal);
    assert.equal(final.newBag, bagId);
    assert.equal(final.expected, expected);
    assert.equal(
      (
        await db.query("select * from sealed_receipts where transfer_id=$1", [
          t.id,
        ])
      ).rowCount,
      0,
    );
  }
  const w = await admin("schoolWorkflow"),
    events = timeline(w).filter((e) => ids.includes(e.recipeId));
  assert.equal(events.filter((e) => e.kind === "RETURN").length, 3);
  const total = project(w.plans, w.bins, events);
  assert.equal(total.open.size, 0);
  assert.equal(total.total.received, 3);
  assert.equal(total.total.sent, 3);
  assert.deepEqual(total.total.school,{
    attempts:6, originals:3, rejections:3, returns:3, received:3, matched:3,
    replacementsReceived:3, inTransit:0,
  });
  assert.equal(total.lanes.find(x=>x.plan.id===ids[0]).school.rejections,3);
  assert.equal(total.lanes.find(x=>x.plan.id===ids[1]).school.replacementsReceived,1);
  const book=new Excel.Workbook();
  await book.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  const selectRows=sheet=>book.getWorksheet(sheet).getSheetValues().filter(x=>ids.includes(x?.[9]));
  const byClass=selectRows("Delivery by class").sort((a,b)=>Number(a[4])-Number(b[4]));
  assert.deepEqual(byClass.map(row=>[row[4],...row.slice(12,18)]),[
    ["5",5,3,0,2,2,2],
    ["6",1,0,0,1,1,1]
  ]);
  const history=selectRows("Transfer history");
  assert.equal(history.length,6);
  assert.equal(history.filter(x=>x[16]==="ACKNOWLEDGED" && x[18] && x[21]).length,3);
  assert(history.filter(x=>x[16]==="REJECTED").every(x=>!x[18] && x[25]));
  assert.equal(history.find(x=>x[22]==="WRONG_CLASS")[23],"6");
  const done = report();
  assert.deepEqual(done.physical,(await admin("report")).physical);
  assert.equal(done.physical.returnsClear,false);
  for (const key of [
    "return_drift",
    "seal_drift",
    "seal_check_drift",
    "stock_drift",
  ])
    assert.equal(done[key], "0", key);
  for (const [key, n] of Object.entries({
    warehouse_returns: 3,
    rejected_deliveries: 3,
    replacements_acknowledged: 3,
    quarantined_books: 8,
    missing_books: 1,
  }))
    assert.equal(+done[key] - Number(before[key]), n, key);
});

test("Both seal checks must belong to the recorded sender and receiver", async () => {
  const { schoolFulfilment } = await import("../dist/apps/api/fulfilment.js");
  const { deliveries } = await import("../dist/apps/api/deliveries.js");
  const { deliveryRegister } = await import("../dist/apps/api/deliveryRegister.js");
  const reader = { all: async (sql, ...params) => (await db.query(sql, params)).rows };
  const actor = { role: "ADMIN", loc: "shop" };
  const item = (await admin("deliveryDesk")).cases.find(
    (entry) => ids.includes(entry.recipeId) && entry.received && entry.seal,
  );
  assert.ok(item);
  await db.query("begin");
  try {
    await db.query("create temp table transfer_seal_checks on commit drop as select * from public.transfer_seal_checks");
    for (const stage of ["SEND", "RECEIVE"]) {
      await db.query("savepoint intact");
      const change = await db.query(
        "update pg_temp.transfer_seal_checks set actor='admin' where shipment=$1 and stage=$2 and actor<>'admin'",
        [item.shipment, stage],
      );
      assert.equal(change.rowCount, 1);
      const shipment = (await schoolFulfilment(reader, actor)).shipments.find((x) => x.id === item.shipment);
      assert.equal(shipment.verified, stage !== "SEND");
      assert.equal(shipment.seal, null);
      const desk = await deliveries(reader, "deliveryDesk", actor);
      assert.equal(desk.cases.find((x) => x.id === item.id).seal, null);
      const row = (await deliveryRegister(reader)).find((x) => x.id === item.shipment);
      assert.equal(row.seal_status, "CHECK EVIDENCE");
      await db.query("rollback to intact");
    }
  } finally {
    await db.query("rollback");
  }
});

test("A mixed return assigns both pools, enforces scope, splits by condition and reconciles one recovered and one lost copy", async () => {
  const start = report();
  const recipeId = uuid();
  await db.query(
    `insert into recipes(id,event,detail) select $1,event,
 jsonb_set(detail||jsonb_build_object('recipeId',$1::text),'{items,0,quantity}','4')
 from recipes where id='A-5-Hindi'`,
    [recipeId],
  );
  const [bag] = (
    await station("bulkPack", {
      plans: [{ recipeId, quantity: 1 }],
      checked: true,
      reason: "Mixed return custody",
    })
  ).items;
  await verifyPacked(admin, bag.id);
  const t = await dispatch(bag.id);
  const [first] = bag.items;
  const counted = bag.items.map(({ skuId, quantity }) => ({
    skuId,
    quantity: skuId === first.skuId ? 2 : quantity,
  }));
  await school(
    "rejectDelivery",
    {
      bagId: bag.id,
      kind: "MISSING_BOOKS",
      expected: recipeId,
      observed: counted,
      reason: "Two copies missing",
      checked: true,
    },
    t,
  );
  const body = { bagId: bag.id, counted, reference: uuid(), checked: true },
    key = uuid();
  await station("returnDelivery", body, t, key);
  await station("returnDelivery", body, t, key);
  const list = async (user) =>
    (await user("returnInventory")).items.filter((x) => x.transferId === t.id);
  const get = async (id, user = station) =>
    (await list(user)).find((x) => x.id === id);
  assert.equal((await list(other)).length, 0);
  assert.equal((await list(school)).length, 0);
  await deny(cash("returnInventory"), "FORBIDDEN");
  const tasks = await list(station);
  const balances = (await admin("stockHistory", {}, {id:first.skuId})).balances;
  for (const [prefix, condition] of [["shortage","Missing under investigation"],["quarantine","Return quarantine"]])
    assert.equal(balances.find(b=>b.loc===prefix+":"+t.id)?.condition,condition);
  assert.equal(tasks.length, bag.items.length + 1);
  const missing = tasks.find((x) => x.pool === "shortage"),
    held = tasks.find(
      (x) => x.pool === "quarantine" && x.skuId === first.skuId,
    );
  assert.deepEqual(
    [
      missing.remaining,
      missing.expected,
      missing.observed,
      missing.counted,
      held.remaining,
    ],
    [2, 4, 2, 2, 2],
  );
  const scan = async (row) => ({
    quantity: 1,
    condition: "GOOD",
    checked: true,
    reason: "Pages and binding intact",
    barcode: (
      await db.query("select barcode from products where sku=$1", [row.skuId])
    ).rows[0].barcode,
  });
  const check = await scan(held);
  const search = {
    place: "Shelf A5",
    reason: "Checked both counts and parcel. Found one with matching slip.",
    checked: true,
  };
  await deny(other("inspectReturn", check, held), "FORBIDDEN");
  await deny(school("searchReturn", search, missing), "FORBIDDEN");
  await deny(station("inspectReturn", check, missing), "SEARCH_REQUIRED");
  await deny(station("searchReturn", search, held), "SHORTAGE_REQUIRED");
  await deny(
    station("inspectReturn", { ...check, barcode: "wrong" }, held),
    "WRONG_BOOK",
  );
  await deny(
    station("inspectReturn", { ...check, quantity: 3 }, held),
    "EXCESS_RETURN_QUANTITY",
  );
  const raced = await Promise.allSettled([
    station("inspectReturn", check, held),
    station("inspectReturn", check, held),
  ]);
  assert.equal(raced.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    raced.find((r) => r.status === "rejected").reason.code,
    "STALE_VERSION",
  );
  const partial = await get(held.id);
  assert.equal(partial.remaining, 1);
  assert.equal(partial.inspections[0].valuePaise, null);
  assert.equal(partial.pending, 1);
  const bad = { ...check, condition: "DAMAGED", reason: "Pages detached" };
  await station("inspectReturn", bad, partial);
  const searchKey = uuid();
  await station("searchReturn", search, missing, searchKey);
  await station("searchReturn", search, missing, searchKey);
  const found = await get(missing.id);
  assert.equal(found.searches.length, 1);
  await deny(station("inspectReturn", check, missing), "STALE_VERSION");
  await deny(
    station("inspectReturn", { ...check, barcode: "wrong" }, found),
    "WRONG_BOOK",
  );
  const recKey = uuid();
  await station("inspectReturn", check, found, recKey);
  await station("inspectReturn", check, found, recKey);
  let rest = await get(missing.id);
  assert.equal(rest.remaining, 1);
  assert.equal(rest.inspections.length, 1);
  const loss = {
    reason: "No further copies found after recount",
    quantity: 1,
    checked: true,
  };
  await station("proposeReturnLoss", loss, rest);
  rest = await get(missing.id);
  assert.equal(rest.proposed, 1);
  assert.equal(rest.held, 1);
  await deny(station("inspectReturn", check, rest), "LOSS_REVIEW_PENDING");
  const review = {
    approved: false,
    loss: rest.losses[0].id,
    reason: "Recheck the picking area",
    checked: true,
  };
  await deny(station("reviewReturnLoss", review, rest), "FORBIDDEN");
  await admin("reviewReturnLoss", review, rest);
  rest = await get(missing.id);
  assert.equal(rest.held, 1);
  assert.equal(rest.proposed, 0);
  await station(
    "searchReturn",
    { ...search, reason: "Second search confirms one short" },
    rest,
  );
  await station("proposeReturnLoss", loss, await get(missing.id));
  rest = await get(missing.id, admin);
  const request = rest.losses.find((x) => x.approved === null);
  const approve = {
    ...review,
    loss: request.id,
    approved: true,
    reason: "Recount and shortage confirmed",
  };
  await admin("reviewReturnLoss", approve, rest);
  await deny(admin("reviewReturnLoss", approve, rest), "STALE_VERSION");
  assert.equal((await get(missing.id)).held, 0);
  for (const row of await list(station))
    if (row.remaining) await station("inspectReturn", await scan(row), row);
  const decisions = (await list(admin)).flatMap((x) => x.inspections);
  const damaged = decisions.find((x) => x.condition === "DAMAGED");
  const good = { outcome: "RESTOCK", reason: "Checked condition and quantity" };
  await deny(station("decideInspection", good, damaged), "FORBIDDEN");
  await deny(
    admin("decideInspection", good, damaged),
    "INSPECTION_CONDITION_MISMATCH",
  );
  for (const i of decisions)
    await admin(
      "decideInspection",
      { ...good, outcome: i.condition === "GOOD" ? "RESTOCK" : "WRITE_OFF" },
      i,
    );
  assert(
    (await list(admin)).every(
      (x) => !x.pending && !x.remaining && x.held === 0,
    ),
  );
  assert.equal((await find(school, t.id)).missingNow, 0);
  const done = report();
  for (const field of [
    "return_drift",
    "inspection_drift",
    "stock_drift",
    "orphan_return_inspections",
  ])
    assert.equal(done[field], "0", field);
  for (const [k, n] of Object.entries({
    return_restocked_books: 4,
    return_lost_books: 1,
    return_damaged_books: 1,
    recovered_books: 1,
    missing_books: 0,
    quarantined_books: 0,
    return_loss_paise: request.valuePaise,
    return_damage_paise: damaged.valuePaise,
  }))
    assert.equal(+done[k] - Number(start[k]), n, k);
  assert.equal(
    +start.inventory_value - Number(done.inventory_value),
    damaged.valuePaise + request.valuePaise,
  );
  assert.equal(done.inventory_value, done.inventory_ledger);
});

async function mobileSites() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  const click = (p, name) =>
    p.getByRole("button", { name, exact: true }).click();
  async function staff(userId, view) {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultTimeout(14000);
    page.on("dialog", (d) => d.accept());
    await page.goto(
      "http://127.0.0.1:" + Number(process.env.NBBH_TEST_WEB_PORT || 4101),
    );
    await page.getByLabel("Staff ID").fill(userId);
    await page.getByLabel("Password").fill(users[userId]);
    await click(page, "Sign in");
    await click(page, view);
    return page;
  }
  return { browser, click, staff };
}
test(
  "Mobile staff reject a torn bag, confirm return and accept only a counted replacement",
  { skip: process.env.NBBH_FULFILMENT_BROWSER !== "yes" },
  async () => {
    const { browser, click, staff } = await mobileSites();
    try {
      const [original] = (
        await station("bulkPack", {
          plans: [{ recipeId: ids[0], quantity: 1 }],
          checked: true,
          reason: "Mobile delivery exception",
        })
      ).items;
      await verifyPacked(admin, original.id);
      const t = await dispatch(original.id);
      const campus = await staff("warehouse", "Mobile handover");
      await campus.getByLabel("Scan incoming bag").fill(original.id);
      await click(campus, "Report a delivery problem");
      await campus
        .getByRole("combobox", { name: "Problem", exact: true })
        .selectOption("DAMAGED_SEAL");
      await campus
        .getByLabel("Rejection notes")
        .fill("Outer tamper strip torn");
      await campus.getByRole("checkbox", { name: /isolated the bag/ }).check();
      await campus.getByLabel("Rejection notes").fill("Tamper strip torn on arrival");
      assert.equal(await campus.getByRole("checkbox", { name: /isolated the bag/ }).isChecked(), false);
      await campus.getByRole("checkbox", { name: /isolated the bag/ }).check();
      await click(campus, "Reject delivery");
      await campus.getByText(/School rejection recorded/).waitFor();
      const bench = await staff("bags", "Delivery exceptions");
      await bench
        .getByRole("combobox", { name: "Delivery case" })
        .selectOption(t.id);
      await bench.getByLabel("Returned bag ID").fill(original.id);
      await bench.getByLabel("Return reference").fill(uuid());
      for (const [i, line] of original.items.entries())
        await bench
          .locator('input[name="line' + i + '"]')
          .fill(String(line.quantity));
      await bench.getByRole("checkbox", { name: /custody/ }).check();
      const firstCount = bench.locator('input[name="line0"]');
      await firstCount.fill("0");
      assert.equal(await bench.getByRole("checkbox", { name: /custody/ }).isChecked(), false);
      await firstCount.fill(String(original.items[0].quantity));
      await bench.getByRole("checkbox", { name: /custody/ }).check();
      await click(bench, "Confirm warehouse return");
      await bench.getByRole("checkbox", { name: /verified the class/ }).check();
      await click(bench, "Pack replacement");
      await bench.getByText(/Replacement packed\. Request/).waitFor();
      const { newBag } = await find(station, t.id);
      await verifyPacked(admin, newBag);
      const shipped = await dispatch(newBag);
      await click(campus, "Refresh cases");
      await campus.getByLabel("Scan incoming bag").fill(newBag);
      await campus.getByLabel("Physical seal ID on arrival").fill(shipped.seal);
      await campus
        .getByRole("checkbox", { name: /intact physical seal/ })
        .check();
      await click(campus, "Acknowledge bag");
      assert.equal((await find(school, t.id)).received, null);
      await campus
        .getByRole("checkbox", { name: /counted every title/ })
        .check();
      const arrivedSeal = campus.getByLabel("Physical seal ID on arrival");
      await arrivedSeal.fill("RECHECK");
      assert.equal(await campus.getByRole("checkbox", { name: /counted every title/ }).isChecked(), false);
      await arrivedSeal.fill(shipped.seal);
      await campus.getByRole("checkbox", { name: /intact physical seal/ }).check();
      await campus.getByRole("checkbox", { name: /counted every title/ }).check();
      await click(campus, "Acknowledge bag");
      await campus.getByText(/Replacement acknowledged ·/).waitFor();
      await click(campus, "Replay case");
      await campus.getByText(/Read-only replay/).waitFor();
      assert.equal((await find(school, t.id)).seal, shipped.seal);
      await click(bench, "View return inspection");
      const task = (await station("returnInventory")).items.find(
        (x) => x.transferId === t.id,
      );
      const selector = (p) =>
        p.getByRole("combobox", { name: "Inspection task", exact: true });
      await selector(bench).selectOption(task.id);
      await bench.getByLabel("Book barcode").fill("wrong");
      await bench
        .getByRole("combobox", { name: "Condition", exact: true })
        .selectOption("GOOD");
      await bench
        .getByLabel("Binding, edition and page checks")
        .fill("Pages complete, clean and saleable");
      await bench
        .getByRole("checkbox", { name: /I have these copies/ })
        .check();
      await click(bench, "Send for independent review");
      await bench.getByText(/Book code does not match/).waitFor();
      const { barcode } = (
        await db.query("select barcode from products where sku=$1", [
          task.skuId,
        ])
      ).rows[0];
      await bench.getByLabel("Book barcode").fill(barcode);
      const inspected = bench.getByRole("checkbox", { name: /I have these copies/ });
      assert.equal(await inspected.isChecked(), false);
      await inspected.check();
      await click(bench, "Send for independent review");
      await bench.getByText(/Copies isolated for independent review/).waitFor();
      const review = await staff("admin", "Return inspection");
      await selector(review).selectOption(task.id);
      await review
        .getByLabel("Independent review notes")
        .fill("Edition and return reference matched");
      await review.getByRole("checkbox", { name: /approve release/ }).check();
      await click(review, "Restore saleable copies");
      await review.getByText(/Saleable stock restored/).waitFor();
      assert.equal(
        (await admin("returnInventory")).items.find((x) => x.id === task.id)
          .restocked,
        1,
      );
      assert.equal((await find(school, t.id)).seal, shipped.seal);
      // The two other titles in the same rejected bag take different publisher routes.
      const accounts = await staff("controller", "Return inspection");
      const signer = await login("controller");
      const watch = async (page, id) => {
        await click(page, "Refresh balances");
        await selector(page).selectOption(id);
      };
      const remaining = (await station("returnInventory")).items.filter(
        (x) => x.transferId === t.id && x.remaining,
      );
      assert.equal(remaining.length, 2);
      for (const [index, line] of remaining.entries()) {
        const { barcode, publisher, cost } = (
          await db.query(
            "select barcode,publisher,cost from products where sku=$1",
            [line.skuId],
          )
        ).rows[0];
        const reference = uuid(),
          quantity = 1;
        const order = await admin("purchase", {
          publisher,
          reference,
          destination: line.origin,
          expectedAt: new Date(Date.now() + 86400000).toISOString(),
          lines: [{ skuId: line.skuId, quantity }],
        });
        const signed = await signer("signPurchase", {}, order);
        const gr = await station(
          "acceptGoods",
          { quantity, reference: uuid() },
          signed,
        );
        await admin(
          "matchInvoice",
          {
            quantity,
            reference: uuid(),
            unitPaise: Number(cost),
            invoiceDate: "2026-12-02",
          },
          gr,
        );
        await station(
          "inspectReturn",
          {
            quantity,
            barcode,
            condition: "DAMAGED",
            checked: true,
            reason: "Torn binding",
          },
          line,
        );
        await watch(review, line.id);
        await review
          .getByText("Request publisher return", { exact: true })
          .click();
        await review
          .getByLabel("Matched purchase order reference")
          .fill(reference);
        await review
          .getByLabel("Reason for publisher return")
          .fill("Damaged on arrival");
        await review
          .getByRole("checkbox", { name: /verified the purchase/ })
          .check();
        await click(review, "Approve publisher return");
        await review.getByText(/Publisher return approved/).waitFor();
        await watch(bench, line.id);
        await bench
          .getByLabel("Return consignment reference", { exact: true })
          .fill(uuid());
        await bench
          .getByRole("checkbox", { name: /handed these copies/ })
          .check();
        await click(bench, "Confirm publisher dispatch");
        await bench.getByText(/Return dispatched/).waitFor();
        const before = report();
        if (index === 0) {
          await bench
            .getByText("Receive publisher replacement", { exact: true })
            .click();
          await bench.getByLabel("Replacement receipt reference").fill(uuid());
          await bench
            .getByLabel("Replacement barcode or unbarcoded SKU")
            .fill(barcode);
          await bench
            .getByLabel("Edition, condition and publisher slip")
            .fill("Current edition, sealed parcel");
          await bench
            .getByRole("checkbox", { name: /counted the parcel/ })
            .check();
          await click(bench, "Hold replacement for review");
          await bench.getByText(/Replacement isolated/).waitFor();
          assert.equal(report().publisher_replacement_drift, "0");
          await watch(accounts, line.id);
          await accounts.getByLabel("Replacement decision").selectOption("yes");
          await accounts
            .getByLabel("Independent replacement checks")
            .fill("Correct edition and intact pages");
          await accounts
            .getByRole("checkbox", { name: /checked the receipt/ })
            .check();
          const verified = accounts.getByRole("checkbox", { name: /checked the receipt/ });
          await accounts.getByLabel("Replacement decision").selectOption("no");
          assert.equal(await verified.isChecked(), false);
          await accounts.getByLabel("Replacement decision").selectOption("yes");
          await verified.check();
          await click(accounts, "Record replacement decision");
          await accounts.getByText(/Replacement released/).waitFor();
        } else {
          await watch(accounts, line.id);
          await accounts
            .getByText("Verify publisher credit note", { exact: true })
            .click();
          await accounts.getByLabel("Credit note reference").fill(uuid());
          await accounts
            .getByLabel("Verified credit in paise")
            .fill(String(cost));
          await accounts
            .getByLabel("Invoice and credit evidence")
            .fill("Matched supplier note");
          await accounts
            .getByRole("checkbox", { name: /verified this note/ })
            .check();
          await click(accounts, "Apply publisher credit");
          await accounts.getByText(/Publisher credit posted/).waitFor();
        }
        const after = report(),
          delta = index ? Number(cost) : 0;
        assert.equal(
          +before.inventory_value - Number(after.inventory_value),
          delta,
        );
        assert.equal(
          +before.purchase_payable - Number(after.purchase_payable),
          delta,
        );
        assert.equal(after.purchase_payable, after.purchase_ledger);
        assert.equal(after.inventory_value, after.inventory_ledger);
        assert.equal(after.publisher_replacement_drift, "0");
        assert.equal(after.inspection_drift, "0");
        assert.equal(after.return_drift, "0");
        const local = (await station("returnInventory")).items.find(
          (x) => x.id === line.id,
        ).inspections[0];
        assert.equal(local.claim.accounts, null);
        assert.equal(local.state, index ? "CREDITED" : "REPLACED");
        assert.equal((await find(school, t.id)).seal, shipped.seal);
      }
      assert.equal((await find(admin, t.id)).inventoryOpen, 0);
    } finally {
      await browser.close();
    }
  },
);

test(
  "Mobile staff distinguish class lists, replace the right set and recover a shortage",
  { skip: process.env.NBBH_FULFILMENT_BROWSER !== "yes" },
  async () => {
    const { browser, click, staff } = await mobileSites();
    const problems = [];
    const checkWidth = async (page, step) => {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      if (overflow > 1) problems.push(step + " overflowed by " + overflow);
    };
    try {
      const campus = await staff("warehouse", "Delivery exceptions");
      const bench = await staff("bags", "Delivery exceptions");
      const review = await staff("admin", "Return inspection");
      const tasks = (page) =>
        page.getByRole("combobox", { name: "Inspection task", exact: true });
      const field = (page, name) => page.getByLabel(name, { exact: true });
      const casePicker = (page) => page.getByRole("combobox", { name: "Delivery case" });
      const count = async (page, items, missing) => {
        for (const [i, line] of items.entries()) {
          await page.locator('input[name="line' + i + '"]').fill(
            String(line.skuId === missing ? 0 : line.quantity),
          );
        }
      };
      // The custody test retires ids[1] to verify historical fulfilment.
      // Exercise a new rejection with a separate active list of the same name.
      const classSix = await copyList("A-6-Hindi-French");
      for (const kind of ["WRONG_CLASS", "MISSING_BOOKS"]) {
        const wrong = kind === "WRONG_CLASS";
        const expected = wrong ? classSix : ids[0];
        const [bag] = (await station("bulkPack", {
          plans: [{ recipeId: ids[0], quantity: 1 }],
          reason: "Mobile class and shortage verification",
          checked: true,
        })).items;
        await verifyPacked(admin, bag.id);
        const t = await dispatch(bag.id);
        const { lists } = await school("deliveryDesk");
        const original = lists.find((x) => x.id === ids[0]);
        const target = lists.find((x) => x.id === expected);
        const missing = wrong ? null : original.items[0].skuId;
        await click(campus, "Refresh cases");
        await field(campus, "Incoming bag ID").fill(bag.id);
        await campus.getByRole("combobox", { name: "Problem", exact: true }).selectOption(kind);
        if (wrong) {
          const choice = campus.locator('select[name="expected"]');
          assert.ok(target?.active, "The mobile replacement must be an active booklist");
          const options = await choice.locator("option").evaluateAll((rows) =>
            rows.map((row) => row.value),
          );
          assert.ok(options.includes(expected));
          for (const list of lists.filter((list) => !list.active))
            assert.ok(!options.includes(list.id), "Retired booklists cannot be selected");
          const labels = await choice.locator("option").allTextContents();
          if (new Set(labels).size !== labels.length)
            problems.push("Different active class lists have identical labels");
          await choice.selectOption("A-6-Hindi-French");
          const checkClass = campus.getByRole("checkbox", { name: /isolated the bag/ });
          await checkClass.check();
          await choice.selectOption(expected);
          assert.equal(await checkClass.isChecked(), false);
          const form = campus.locator("form").filter({ has: choice });
          const shown = await form.innerText();
          assert.ok(shown.includes(expected));
          if (!target.items.every((x) => shown.includes(x.skuId) && shown.includes(x.title)))
            problems.push("Staff cannot verify the intended titles before rejection");
          await checkWidth(campus, "class choice");
        } else {
          await count(campus, original.items, null);
        }
        await field(campus, "Rejection notes").fill(wrong ? "Expected class six" : "Short on arrival");
        await campus.getByRole("checkbox", { name: /isolated the bag/ }).check();
        if (!wrong) {
          await click(campus, "Reject delivery");
          await campus.getByText(/All copies are present/).waitFor();
          assert.equal(await find(school, t.id), undefined);
          await count(campus, original.items, missing);
          const verified = campus.getByRole("checkbox", { name: /isolated the bag/ });
          assert.equal(await verified.isChecked(), false);
          await verified.check();
        }
        const confirmations = [];
        campus.once("dialog", (d) => confirmations.push(d.message()));
        await click(campus, "Reject delivery");
        await campus.getByText(/School rejection recorded/).waitFor();
        await casePicker(campus).selectOption(t.id);
        if (wrong && !confirmations[0]?.includes(target.description))
          problems.push("Confirmation omits the expected class");
        const rejected = await find(school, t.id);
        assert.equal(rejected.expected, expected);
        assert.equal(rejected.received, null);
        assert.equal(await campus.getByText("View return inspection").count(), 0);
        await click(bench, "Refresh cases");
        await casePicker(bench).selectOption(t.id);
        await field(bench, "Returned bag ID").fill(bag.id);
        await field(bench, "Return reference").fill(uuid());
        await count(bench, original.items, missing);
        await bench.getByRole("checkbox", { name: /custody/ }).check();
        if (wrong) {
          await bench.route("**/api/v1/delivery-exceptions", (route) => route.abort(), { times: 1 });
        }
        await click(bench, "Confirm warehouse return");
        if (wrong) {
          await bench.getByText(/Refresh the case list before continuing/).waitFor();
          await bench.getByText(/Warehouse return confirmed/).waitFor();
          assert.equal(await bench.getByText("Pack replacement").count(), 0);
          await click(bench, "Refresh cases");
          await casePicker(bench).selectOption(t.id);
          assert.ok((await bench.locator("article.sf-panel").innerText()).includes(expected));
        }
        await bench.getByRole("checkbox", { name: /verified the class/ }).check();
        await checkWidth(bench, "replacement list");
        await click(bench, "Pack replacement");
        await bench.getByText(/Replacement packed\. Request/).waitFor();
        const { newBag } = await find(station, t.id);
        await verifyPacked(admin, newBag);
        const shipment = await dispatch(newBag);
        await click(campus, "Refresh cases");
        await field(campus, "Scan incoming bag").fill(newBag);
        assert.equal((await find(school, t.id)).seal, null);
        await field(campus, "Physical seal ID on arrival").fill(shipment.seal);
        await campus.getByRole("checkbox", { name: /intact physical seal/ }).check();
        await campus.getByRole("checkbox", { name: /counted every title/ }).check();
        await click(campus, "Acknowledge bag");
        await campus.getByText(/Replacement acknowledged ·/).waitFor();
        const accepted = await find(school, t.id);
        assert.equal(accepted.seal, shipment.seal);
        assert.equal(accepted.missingNow, wrong ? 0 : 1);
        const rows = (await school("schoolFulfilment")).shipments;
        assert.ok(!rows.some((x) => x.id === t.id));
        assert.equal(rows.find((x) => x.id === shipment.id && x.received)?.recipeId, expected);

        const assigned = (await station("returnInventory")).items.filter(
          (x) => x.transferId === t.id,
        );
        assert.equal(assigned.length, original.items.length);
        for (const item of assigned) {
          const { barcode } = (await db.query(
            "select barcode from products where sku=$1", [item.skuId],
          )).rows[0];
          if (item.pool === "shortage") {
            assert.equal(item.skuId, missing);
            await click(bench, "View return inspection");
            await tasks(bench).selectOption(item.id);
            await bench.getByText(/Dispatch list 1 · School 0 · Warehouse return 0/).waitFor();
            assert.equal(await bench.getByText("Inspect recovered copies").count(), 0);
            await field(bench, "Location searched").fill("Tray 12");
            await field(bench, "Search findings and evidence reference").fill("Matched loose copy to packing record");
            await bench.getByRole("checkbox", { name: /compared the counts/ }).check();
            const attempts = [];
            await bench.route("**/inventory/returns/*/search", async (route) => {
              const result = await route.fetch();
              attempts.push([result.status(), route.request().headers()["idempotency-key"]]);
              if (attempts.length === 1) return route.abort();
              await route.fulfill({ response: result });
            });
            await click(bench, "Record search");
            await bench.getByText(/Refresh balances to check/).waitFor();
            assert.equal(attempts.length, 1);
            await click(bench, "Record search");
            await bench.getByText(/Search recorded/).waitFor();
            assert.equal(attempts.length, 2);
            assert.ok(attempts[0][1] && attempts[0][0] < 300 && attempts[1][0] < 300);
            assert.equal(attempts[0][1], attempts[1][1]);
            const refreshed = (await station("returnInventory")).items.find((x) => x.id === item.id);
            assert.equal(refreshed.searches.length, 1);
            await field(bench, "Book barcode").fill(barcode);
            await bench.getByRole("combobox", { name: "Condition", exact: true }).selectOption("GOOD");
            await field(bench, "Recovery evidence and condition").fill("Matched clean copy");
            await bench.getByRole("checkbox", { name: /I have these copies/ }).check();
            await checkWidth(bench, "shortage investigation");
            await click(bench, "Recover and send for review");
            await bench.getByText(/Copies isolated for independent review/).waitFor();
            assert.equal((await find(school, t.id)).missingNow, 0);
            assert.equal(await bench.getByText(/Recorded cost|Payables ledger/).count(), 0);
            await click(review, "Refresh balances");
            await tasks(review).selectOption(item.id);
            await field(review, "Independent review notes").fill("Physical copy verified");
            await review.getByRole("checkbox", { name: /approve release/ }).check();
            await click(review, "Restore saleable copies");
            await review.getByText(/Saleable stock restored/).waitFor();
            await checkWidth(review, "independent release");
          } else {
            await station("inspectReturn", {
              quantity: item.remaining, barcode, checked: true,
              condition: "GOOD", reason: "Correct edition, all pages present",
            }, item);
            const current = (await admin("returnInventory")).items.find((x) => x.id === item.id);
            await admin("decideInspection", {
              outcome: "RESTOCK", reason: "Independent physical verification",
            }, current.inspections[0]);
          }
        }
        assert.equal((await find(admin, t.id)).inventoryOpen, 0);
      }
      const end = report();
      assert.equal(end.return_drift, "0");
      assert.equal(end.inspection_drift, "0");
      assert.equal(end.inventory_value, end.inventory_ledger);
      assert.deepEqual(problems, []);
    } finally {
      await browser.close();
    }
  },
);
