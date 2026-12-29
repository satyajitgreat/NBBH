import pg from "pg";
import { target } from "../database/target.mjs";
import Excel from "exceljs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { call } from "../packages/api-client/index.ts";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
assert.equal(process.env.APP_ENV, "test");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const base = "http://127.0.0.1:4100";
async function session(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body, row = {}, key = randomUUID()) =>
    call(op, { base, token, key, body, id: row.id, version: row.version });
}
const [admin, controller, manager, cashier, warehouse] = await Promise.all(
  ["admin", "controller", "manager", "cashier", "warehouse"].map(session),
);
const days = (n) => new Date(Date.now() + 86400000 * n).toISOString();
async function waitFor(predicate) {
  let row;
  for (let i = 0; i < 60; i++) {
    row = (await admin("restock")).items.find((x) => x.skuId === "BK10");
    if (row && predicate(row)) return row;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  assert.fail(JSON.stringify(row));
}
test("deadline, minimum, pack, independent PO approval, late and partial supply", async () => {
  const draft = await waitFor(() => true);
  const plan = () => manager("supplyPlan", undefined, { id: draft.id });
  const initial = await plan();
  assert.equal(initial.target, null);
  const body = {
    target: 20,
    minimum: 19,
    pack: 6,
    neededBy: days(3),
    reason: "School opening",
  };
  await assert.rejects(cashier("supplyPlan", undefined, draft), {
    status: 403,
  });
  await assert.rejects(manager("revisePlan", body, initial), { status: 403 });
  await assert.rejects(
    admin("revisePlan", { ...body, neededBy: days(-1) }, initial),
    { status: 422 },
  );
  const key = randomUUID();
  const saved = await admin("revisePlan", body, initial, key);
  assert.equal(
    (await admin("revisePlan", body, initial, key)).version,
    saved.version,
  );
  await assert.rejects(controller("revisePlan", body, initial), {
    status: 412,
  });
  await waitFor((x) => x.need === 20 && x.purchase === 24);
  const order = (reference, n) =>
    admin("purchase", {
      reference,
      destination: "shop",
      publisher: "P11",
      skuId: "BK10",
      quantity: 5,
      expectedAt: days(n),
    });
  const early = await order("PLAN1", 1),
    late = await order("PLAN2", 4);
  assert.equal((await plan()).sources.length, 0);
  const approved = await controller("signPurchase", {}, early);
  await controller("signPurchase", {}, late);
  await waitFor(
    (x) =>
      x.need === 15 && x.timely === 5 && x.uncertain === 5 && x.purchase === 24,
  );
  await warehouse(
    "acceptGoods",
    { reference: "PLAN-GR", quantity: 2 },
    approved,
  );
  await waitFor((x) => x.need === 15 && x.timely === 3 && x.uncertain === 5);
  const latest = await plan();
  assert.deepEqual(
    latest.sources.map((s) => [s.reference, s.status, s.remaining]),
    [
      ["PLAN1", "TIMELY", 3],
      ["PLAN2", "LATE", 5],
    ],
  );
  assert.equal(latest.changes.length, 1);
  assert.equal(latest.history[0].timely, 3);
  assert.equal(latest.pending, false);
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  const rows = (name) =>
    wb
      .getWorksheet(name)
      .getSheetValues()
      .filter((r) => r);
  const draftRow = rows("Restock drafts").find((r) => r[6] === "BK10");
  assert.deepEqual(draftRow.slice(13, 21), [
    15,
    0,
    19,
    6,
    24,
    9,
    29,
    "DRAFT ONLY",
  ]);
  assert.deepEqual(
    rows("Incoming supply")
      .filter((r) => r[4] === "BK10")
      .map((r) => [r[6], r[7], r[10]]),
    [
      ["PLAN1", 3, "TIMELY"],
      ["PLAN2", 5, "LATE"],
    ],
  );
  await assert.rejects(manager("excel"), { status: 403 });
  await admin("revisePlan", { ...body, neededBy: null }, latest);
  await waitFor((x) => x.need === 18 && x.uncertain === 8 && x.timely === 0);
  assert.ok((await plan()).sources.every((x) => x.status === "NO_DEADLINE"));
});
test("concurrent edits preserve the winner and append-only local evidence", async () => {
  const draft = await waitFor(() => true);
  const before = await admin("supplyPlan", undefined, draft);
  const change = (actor, target) =>
    actor(
      "revisePlan",
      {
        target,
        minimum: 0,
        pack: 1,
        neededBy: null,
        reason: "Concurrent plan test",
      },
      before,
    );
  const result = await Promise.allSettled([
    change(admin, 27),
    change(controller, 28),
  ]);
  assert.equal(result.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(result.find((x) => x.status === "rejected").reason.status, 412);
  const after = await admin("supplyPlan", undefined, draft);
  assert.equal(after.version, before.version + 1);
  assert.equal(after.changes.length, before.changes.length + 1);
  await waitFor((row) => row.need === after.target - 2);
  const db = new pg.Client(target().config);
  await db.connect();
  try {
    const other = await db.query(
      "insert into shortages(loc,sku,need) values('A','BK4999',1) returning id",
    );
    await db.query("insert into policy(loc,sku,target) values('A','BK4999',1)");
    await assert.rejects(admin("supplyPlan", undefined, other.rows[0]), {
      status: 404,
    });
    await assert.rejects(
      controller(
        "revisePlan",
        {
          target: 5,
          pack: 1,
          minimum: 0,
          neededBy: null,
          reason: "Wrong location",
        },
        { ...other.rows[0], version: 1 },
      ),
      { status: 404 },
    );
    for (const table of ["shortage_history", "plan_changes"]) {
      await assert.rejects(
        db.query("delete from " + table + " where draft=$1", [draft.id]),
        { code: "P0001" },
      );
    }
  } finally {
    await db.end();
  }
});
