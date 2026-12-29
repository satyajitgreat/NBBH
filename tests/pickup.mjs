import { countedDrawer } from "../scripts/count-fixture.mjs";
import {verifyPacked,verifyDispatch} from "./openings.mjs";
import {receiptText} from "./pdf-text.mjs";
import Excel from "exceljs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import fs from "node:fs";
import { call } from "../packages/api-client/index.ts";
import { randomUUID as uuid } from "node:crypto";
import { spawnSync } from "node:child_process";
assert.equal(process.env.APP_ENV, "test");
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
    call(op, {
      base,
      token,
      body,
      id: row.id,
      version: row.version,
      key,
      query: row.query,
    });
};
const [school, wh, packer, remote] = await Promise.all(
  ["school", "bags", "packer", "warehouse"].map(login),
);
const me = await school("me");
const shiftId = me.activeShiftId ?? (await school("openShift",{deviceId:me.deviceId,locationId:"A",openingCashPaise:0})).shiftId;
const read = async (q, ...params) => (await db.query(q, params)).rows[0];
async function whileStockLocked(sku, invoice, action) {
  await db.query("begin");
  let pending;
  try {
    assert.ok(await read("select 1 from stock where loc='A' and sku=$1 for update",sku));
    pending = action();
    let waiting = false;
    for (let i=0; i<100 && !waiting; i++) {
      waiting = (await read("select exists(select from pg_stat_activity where pg_backend_pid()=any(pg_blocking_pids(pid))) waiting")).waiting;
      if (!waiting) await new Promise(resolve => setTimeout(resolve,20));
    }
    assert.ok(waiting);
    // A concurrent receipt can still acquire the pickup and finish allocating.
    assert.ok(await read("select 1 from pos_pickups where invoice=$1 for update nowait",invoice));
  } finally {
    await db.query("rollback");
    await pending;
  }
  return pending;
}
const quote = async (groups) => {
  const saleIntentId = uuid();
  const q = await school("quote", {
    saleIntentId,
    cartRevision: 1,
    shiftId,
    fulfilmentMode: "SEPARATE",
    groups,
  });
  return {
    q,
    body: {
      saleIntentId,
      shiftId,
      quoteId: q.quoteId,
      reservationConfirmed: true,
      tenders: [{ kind: "CASH", amountPaise: q.totalPaise }],
    },
  };
};
test("V04 last copy, proof rotation, role boundaries, competing releases and duplicate scan", async () => {
  const skuId = "BK42";
  await wh("receive", { skuId, quantity: 1, reference: "V04-STOCK" });
  const stock = async () => {
    const { usable, available } = await school(
      "availability",
      {},
      { query: { skuId } },
    );
    return [usable, available];
  };
  assert.deepEqual(await stock(), [1, 1]);
  const groups = [
    {
      groupId: "child",
      items: [{ skuId, quantity: 1, disposition: "HAND_OVER" }],
    },
  ];
  const { q, body } = await quote(groups);
  const other = await quote(groups);
  const { reservationConfirmed, ...immediate } = body;
  await assert.rejects(
    school("checkout", { ...immediate, handoverConfirmed: true }, q),
    { code: "MODE_MISMATCH" },
  );
  const key = uuid(),
    r = await school("checkout", body, q, key);
  assert.equal(r.fulfilmentStatus, "RESERVED");
  assert.ok(r.proof);
  assert.deepEqual(await stock(), [1, 0]);
  await assert.rejects(school("checkout", other.body, other.q), {
    code: "STOCK_CONFLICT",
  });
  const again = await school("checkout", body, q, key);
  assert.equal(again.receiptId, r.receiptId);
  assert.equal(again.proof, undefined);
  assert.equal(
    (await school("command", {}, { id: key })).result.proof,
    undefined,
  );
  await assert.rejects(
    school("refund", {
      skuId,
      quantity: 1,
      invoiceId: r.invoiceId,
      reason: "Before pickup",
    }),
    { code: "PICKUP_PENDING" },
  );
  const ref = { proof: r.proof };
  await assert.rejects(school("inspectPickup", ref), { status: 403 });
  await assert.rejects(remote("inspectPickup", ref), { status: 404 });
  // Present altered reservation rows to the actual inspection path without
  // changing the immutable database records.
  const { pickup } = await import("../dist/apps/api/pickup.js");
  const { sql } = await import("../dist/apps/api/core.js");
  const source = sql(db);
  for (const mismatch of [{ sku: "BK2" }, { loc: "A#OTHER" }, { backorder: true }, { allocated: 2 }]) {
    const changed = {
      ...source,
      async all(query, ...args) {
        const rows = await source.all(query, ...args);
        return query.includes("from pickup_readiness")
          ? rows.map(row => ({ ...row, ...mismatch })) : rows;
      },
    };
    await assert.rejects(
      pickup(changed, "inspectPickup", { uid: "packer", loc: "A" }, ref, "", 0),
      { code: "RESERVATION_MISMATCH" },
    );
    await assert.rejects(
      pickup(changed, "requestCancellation", { uid: "school", loc: "A", shift: shiftId },
        { reason: "Check reservation" }, r.invoiceId, 1),
      { code: "RESERVATION_MISMATCH" },
    );
  }
  const old = await packer("inspectPickup", ref);
  const pending = (await school("myPickups")).items.find(
    (x) => x.id === r.invoiceId,
  );
  assert.ok(pending);
  const { proof } = await school(
    "replacePickup",
    { reason: "Lost collection slip" },
    pending,
  );
  await assert.rejects(
    packer("issuePickup", { ...ref, confirmed: true }, old),
    { status: 404 },
  );
  assert.equal(
    (await school("myPickups")).items.find((x) => x.id === pending.id).dueAt,
    pending.dueAt,
  );
  const ticket = await wh("inspectPickup", { proof });
  assert.equal(ticket.version, 2);
  const release = { proof, confirmed: true };
  await assert.rejects(wh("issuePickup", release, old), { status: 412 });
  const controls = spawnSync(process.execPath, ["scripts/reconcile.mjs"], {
    encoding: "utf8",
  });
  const pendingReport = JSON.parse(controls.stdout);
  assert.equal(pendingReport.pending_pickups, "1");
  assert.equal(pendingReport.advances, String(q.totalPaise));
  assert.equal(pendingReport.owed, pendingReport.advances);
  assert.equal(pendingReport.pickup_drift, "0");
  const admin = await login("admin");
  const reports = async (issued) => {
    const summary = await admin("report");
    assert.equal(summary.reservedPickupPaise, issued ? 0 : q.totalPaise);
    const file = await admin("excel");
    const wb = new Excel.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const rows = wb
      .getWorksheet("Paid pickups")
      .getSheetValues()
      .filter((row) => row?.[1] === r.invoiceNumber);
    assert.equal(rows.length, 1);
    assert.equal(rows[0][9], issued ? "Issued" : "Reserved");
    assert.equal(
      wb
        .getWorksheet("Standalone items")
        .getSheetValues()
        .some((row) => row?.[3] === r.invoiceNumber),
      issued,
    );
  };
  await reports(false);
  await db.query(`create function fail_pickup_test() returns trigger language plpgsql as $$begin raise exception 'test rollback'; end$$;
  create trigger fail_pickup before insert on pos_issues for each row execute function fail_pickup_test()`);
  try {
    await assert.rejects(wh("issuePickup", release, ticket), { status: 500 });
    assert.deepEqual(await stock(), [1, 0]);
    assert.equal(
      (
        await read(
          "select count(*)::int n from journal where source=$1",
          "issue:" + r.invoiceId,
        )
      ).n,
      0,
    );
  } finally {
    await db.query(
      "drop trigger fail_pickup on pos_issues;drop function fail_pickup_test()",
    );
  }
  const statuses = await Promise.all(
    [wh, packer].map((f) => f("issuePickup", release, ticket)),
  );
  assert.deepEqual(statuses.map((x) => x.alreadyIssued).sort(), [false, true]);
  await reports(true);
  assert.equal(statuses[0].issuedAt, statuses[1].issuedAt);
  assert.deepEqual(await stock(), [0, 0]);
  assert.equal((await wh("issuePickup", release, ticket)).alreadyIssued, true);
  assert.deepEqual(await stock(), [0, 0]);
  assert.equal(
    (await school("invoice", {}, { id: r.invoiceId })).fulfilmentStatus,
    "FULFILLED",
  );
  assert.equal(
    (
      await read(
        "select count(*)::int n from moves where source=$1",
        "issue:" + r.invoiceId,
      )
    ).n,
    1,
  );
  assert.equal(
    (
      await read(
        "select count(*)::int n from journal where source=$1 and credit='Sales'",
        "issue:" + r.invoiceId,
      )
    ).n,
    1,
  );
  await assert.rejects(
    school("replacePickup", { reason: "Already collected" }, ticket),
    { status: 412 },
  );
});
test("mixed bag and loose pickup reserves only included items and restores exclusions immediately", async () => {
  const bagId = uuid();
  await wh("seal", { recipeId: "A-5-Hindi", bagId });
  await verifyPacked(await login("admin"),bagId);
  const bag = await school("bag", {}, { id: bagId });
  const items = bag.items.map(({ skuId, quantity }) => ({
    skuId,
    quantity,
    disposition: skuId === "BK3" ? "EXCLUDE" : "HAND_OVER",
  }));
  const { q, body } = await quote([
    { groupId: "A", bagId, items },
    {
      groupId: "B",
      items: [{ skuId: "BK6", quantity: 2, disposition: "HAND_OVER" }],
    },
  ]);
  const loose = async () =>
    (await read("select units from stock where loc='A' and sku='BK3'")).units;
  const before = await loose();
  const r = await school("checkout", body, q);
  assert.equal(await loose(), before + 1);
  const held = async () =>
    read(
      "select units,held from stock where loc=$1 and sku='BK2'",
      "A#" + bagId,
    );
  assert.deepEqual(await held(), { units: 1, held: 1 });
  const ticket = await packer("inspectPickup", { proof: r.proof });
  const bagLines = ticket.groups
    .find((g) => g.bagId)
    .items.filter((i) => i.disposition === "HAND_OVER")
    .map((i) => ({ line: i.pickupLine, quantity: i.quantity }));
  await assert.rejects(
    packer(
      "issuePickup",
      { proof: r.proof, confirmed: true, lines: bagLines.slice(0, 1) },
      ticket,
    ),
    { code: "WHOLE_BAG_REQUIRED" },
  );
  const visit = await packer(
    "issuePickup",
    { proof: r.proof, confirmed: true, lines: bagLines },
    ticket,
  );
  assert.equal(visit.remainingPaise, 20000);
  const evidence = (await db.query(
    "select loc,sku,units,moved,recorded from delivery_evidence where invoice=$1 order by sku",
    [r.invoiceId],
  )).rows;
  assert.deepEqual(evidence,items.filter(x=>x.disposition==="HAND_OVER")
    .map(({skuId:sku,quantity:n})=>({loc:"A",sku,units:n,moved:n,recorded:n}))
    .sort((a,b)=>a.sku.localeCompare(b.sku)));
  const rest = await wh("inspectPickup", { proof: visit.proof });
  assert.equal(rest.groups.length, 1);
  assert.equal(rest.groups[0].items[0].skuId, "BK6");
  await wh("issuePickup", { proof: visit.proof, confirmed: true }, rest);
  assert.deepEqual(await held(), { units: 0, held: 0 });
  assert.equal(await loose(), before + 1);
});
test("partial issue races, retains balance, rotates code and exports each visit once", async () => {
  const skuId = "BK7";
  const state = async () =>
    read("select units,held from stock where loc='A' and sku=$1", skuId);
  const before = await state();
  const { q, body } = await quote([
    { groupId: "C", items: [{ skuId, quantity: 4, disposition: "HAND_OVER" }] },
  ]);
  const sale = await school("checkout", body, q);
  const ref = { proof: sale.proof };
  const ticket = await packer("inspectPickup", ref);
  const line = ticket.groups[0].items[0].pickupLine;
  assert.equal(line, 1);
  const partial = { ...ref, confirmed: true, lines: [{ line, quantity: 1 }] };
  for (const lines of [
    [{ line, quantity: 5 }],
    [{ line: 3, quantity: 1 }],
    [...partial.lines, ...partial.lines],
  ]) {
    await assert.rejects(packer("issuePickup", { ...partial, lines }, ticket), {
      status: 422,
    });
  }
  const pair = await Promise.all(
    [packer, wh].map((f) => f("issuePickup", partial, ticket)),
  );
  const first = pair.find((x) => !x.alreadyIssued);
  assert.equal(pair.filter((x) => x.alreadyIssued).length, 1);
  assert.equal(first.state, "PART_RELEASED");
  assert.equal(first.releasePaise, 10000);
  assert.equal(first.remainingPaise, 30000);
  assert.ok(first.proof && first.proof !== sale.proof);
  assert.deepEqual(await state(), {
    units: before.units - 1,
    held: before.held + 3,
  });
  const replay = await packer("inspectPickup", ref);
  assert.equal(replay.alreadyIssued, true);
  assert.equal(replay.proof, undefined);
  assert.equal(replay.groups[0].items[0].quantity, 1);
  const live = await school("invoice", {}, { id: ticket.id });
  assert.equal(live.fulfilmentStatus, "PART_RELEASED");
  assert.equal(live.pendingPaise, 30000);
  assert.deepEqual(live.outstandingLines, [
    { skuId, units: 3, location: "A", ready: 3, waiting: 0 },
  ]);
  assert.deepEqual(
    (await school("myPickups")).items.find((x) => x.id === ticket.id)
      .outstandingLines,
    live.outstandingLines,
  );
  const pdf = await school("pdf", {}, { id: sale.receiptId });
  const text = await receiptText(pdf);
  assert.match(text, /3 x BK7/);
  assert.ok(!text.includes(first.proof) && !text.includes(sale.proof));
  const admin = await login("admin");
  async function outstanding(query){
    const file=new Excel.Workbook();
    await file.xlsx.load(await(await admin("schoolExcel",{},{query})).arrayBuffer());
    return file.getWorksheet("Remaining pickups").getSheetValues().filter(row=>row?.[3]===sale.receiptId);
  }
  const waiting=await outstanding({location:"A"});
  assert.equal(waiting.length,1);
  assert.deepEqual(waiting[0].slice(6),["Counter",skuId,3,3,0]);
  assert.equal((await outstanding({location:"B"})).length,0);
  assert.equal((await outstanding({end:"2000-01-01"})).length,0);
  assert.equal((await admin("report")).reservedPickupPaise, 30000);
  const report = await reconciledPickupReport();
  assert.equal(report.pickup_drift, "0");
  assert.equal(report.advances, "30000");
  assert.equal(report.owed, report.advances);
  const next = await wh("inspectPickup", { proof: first.proof });
  assert.equal(next.groups[0].items[0].quantity, 3);
  assert.equal(next.version, 2);
  const final = await wh(
    "issuePickup",
    { proof: first.proof, confirmed: true },
    next,
  );
  assert.equal(final.state, "ISSUED");
  assert.equal(final.releasePaise, 30000);
  assert.equal((await outstanding({})).length,0);
  assert.equal(final.remainingPaise, 0);
  assert.deepEqual(await state(), {
    units: before.units - 4,
    held: before.held,
  });
  const wb = new Excel.Workbook();
  await wb.xlsx.load(await (await admin("excel")).arrayBuffer());
  const rows = wb
    .getWorksheet("Pickup releases")
    .getSheetValues()
    .filter((r) => r?.[1] === ticket.invoiceNumber);
  assert.deepEqual(
    rows.map((r) => r.slice(6, 9)),
    [
      [1, 100, 300],
      [3, 300, 0],
    ],
  );
  assert.equal(
    (
      await read(
        "select count(*)::int n from receipts where intent=$1",
        body.saleIntentId,
      )
    ).n,
    1,
  );
});
test("V07 three paid backorders, five timely inbound, net need stays 18 as copies arrive and are collected", async () => {
  const skuId = "BK45";
  await db.query(
    "insert into policy(loc,sku,target,needed_by) values('A',$1,20,now()+interval '3 days')",
    [skuId],
  );
  const admin = await login("admin"),
    controller = await login("controller");
  const po = await admin("purchase", {
    reference: "V07-PO",
    destination: "A",
    publisher: "P46",
    skuId,
    quantity: 5,
    expectedAt: new Date(Date.now() + 86400000).toISOString(),
  });
  const approved = await controller("signPurchase", {}, po);
  async function buy(quantity) {
    const groups = [
      { groupId: "C", items: [{ skuId, quantity, disposition: "LATER" }] },
    ];
    const { q, body } = await quote(groups);
    await assert.rejects(school("checkout", body, q), {
      code: "CONFIRM_BACKORDER",
    });
    return school("checkout", { ...body, backorderConfirmed: true }, q);
  }
  let first;
  try {
    await db.query(
      "update pickup_review_policy set review_after=interval '1 millisecond',escalate_after=interval '1 millisecond'",
    );
    first = await buy(2);
  } finally {
    await db.query(
      "update pickup_review_policy set review_after=interval '168 hours',escalate_after=interval '24 hours'",
    );
  }
  const second = await buy(1);
  const watch = async () =>
    (await admin("pickupWatch")).items.find((x) => x.id === first.invoiceId);
  const overdue = await watch();
  assert.equal(overdue.priority, "ESCALATED");
  assert.equal(overdue.remainingPaise, 20000);
  assert.equal(
    (await school("myPickups")).items.find((x) => x.id === overdue.id).priority,
    "ESCALATED",
  );
  await assert.rejects(school("pickupWatch"), { status: 403 });
  const review = {
    reason: "Review inbound shipment",
    pickupVersion: overdue.pickupVersion,
  };
  await assert.rejects(school("reviewPickup", review, overdue), {
    status: 403,
  });
  const rivals = await Promise.allSettled([
    admin("reviewPickup", review, overdue),
    controller("reviewPickup", review, overdue),
  ]);
  assert.equal(rivals.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(rivals.find((x) => x.status === "rejected").reason.status, 412);
  const updated = await watch(),
    reviewKey = uuid();
  for (let n = 0; n < 2; n++)
    await admin("reviewPickup", review, updated, reviewKey);
  const latest = await watch();
  assert.equal(latest.version, 3);
  assert.equal(latest.dueAt, overdue.dueAt);
  assert.equal(latest.priority, "ESCALATED");
  assert.equal(latest.remainingPaise, 20000);
  assert.ok(!JSON.stringify(latest).includes(first.proof));
  await assert.rejects(
    db.query("delete from pickup_reviews where invoice=$1", [overdue.id]),
  );
  const ledger = new Excel.Workbook();
  await ledger.xlsx.load(await (await admin("excel")).arrayBuffer());
  assert.ok(
    ledger
      .getWorksheet("Pickup review")
      .getSheetValues()
      .some((x) => x[5] === "ESCALATED" && x[6] === 200),
  );
  assert.equal(
    ledger
      .getWorksheet("Review history")
      .getSheetValues()
      .filter((x) => x[1] === overdue.invoiceNumber).length,
    2,
  );
  const scan = (r) => packer("inspectPickup", { proof: r.proof });
  const waiting = await scan(first);
  assert.equal(waiting.state, "WAITING");
  await assert.rejects(
    packer("issuePickup", { proof: first.proof, confirmed: true }, waiting),
    { code: "NOT_READY" },
  );
  const state = () =>
    read("select units,held from stock where loc='A' and sku=$1", skuId);
  const sync = async (timely, waiting) => {
    for (let i = 0; i < 60; i++) {
      const row = (await school("restock")).items.find(
        (x) => x.skuId === skuId,
      );
      if (
        row?.timely === timely &&
        row.prepaidWaiting === waiting &&
        row.need === 18
      )
        return row.id;
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.fail("replenishment draft did not settle");
  };
  assert.deepEqual(await state(), { units: 0, held: 0 });
  const draft = await sync(5, 3);
  const receive = { reference: "V07-GR1", quantity: 1 },
    key = uuid();
  const [partial, retry] = await Promise.all(
    [1, 2].map(() => wh("acceptGoods", receive, approved, key)),
  );
  assert.equal(partial.version, retry.version);
  assert.deepEqual(await state(), { units: 1, held: 1 });
  assert.equal(await sync(4, 2), draft);
  const ok = await scan(first);
  assert.equal(ok.groups[0].items[0].quantity, 1);
  assert.equal((await scan(second)).state, "WAITING");
  await assert.rejects(
    packer(
      "issuePickup",
      {
        proof: first.proof,
        confirmed: true,
        lines: [{ line: 1, quantity: 2 }],
      },
      ok,
    ),
    { code: "NOT_READY" },
  );
  const part = await packer(
    "issuePickup",
    { proof: first.proof, confirmed: true },
    ok,
  );
  assert.equal(part.remainingPaise, 10000);
  assert.equal((await watch()).remainingPaise, 10000);
  assert.equal((await watch()).dueAt, overdue.dueAt);
  await assert.rejects(admin("reviewPickup", review, latest), { status: 412 });
  assert.deepEqual(await state(), { units: 0, held: 0 });
  await wh("acceptGoods", { reference: "V07-GR2", quantity: 4 }, partial);
  assert.deepEqual(await state(), { units: 4, held: 2 });
  assert.equal(await sync(0, 0), draft);
  for (const r of [part, second]) {
    const ticket = await scan(r);
    await packer("issuePickup", { proof: r.proof, confirmed: true }, ticket);
  }
  assert.equal(await watch(), undefined);
  assert.deepEqual(await state(), { units: 2, held: 0 });
  assert.equal(await sync(0, 0), draft);
  assert.equal(
    (
      await read(
        "select count(*)::int n from receipts join invoices using(intent) where invoices.id in ($1,$2)",
        first.invoiceId,
        second.invoiceId,
      )
    ).n,
    2,
  );
});
test("prepaid allocation rolls back on failure and two concurrent receipts cannot overfill a promise", async () => {
  const skuId = "BK46",
    groups = [
      { groupId: "C", items: [{ skuId, quantity: 1, disposition: "LATER" }] },
    ];
  await assert.rejects(
    school("quote", {
      saleIntentId: uuid(),
      cartRevision: 1,
      shiftId,
      fulfilmentMode: "IMMEDIATE",
      groups,
    }),
    { code: "BACKORDER_REQUIRES_LOOSE_PICKUP" },
  );
  const { q, body } = await quote(groups);
  const sale = await school(
    "checkout",
    { ...body, backorderConfirmed: true },
    q,
  );
  const available = () =>
    read("select units,held from stock where loc='A' and sku=$1", skuId);
  await db.query(`create function fail_alloc_test() returns trigger language plpgsql as $$begin raise exception 'allocation fault'; end$$;
 create trigger fail_allocation before insert on pos_allocations for each row execute function fail_alloc_test()`);
  const receive = (reference) =>
    wh("receive", { skuId, quantity: 1, reference });
  try {
    await assert.rejects(receive("V07-FAULT"), { status: 500 });
    assert.deepEqual(await available(), { units: 0, held: 0 });
    assert.equal(
      (
        await read(
          "select count(*)::int n from moves where source='GR:V07-FAULT'",
        )
      ).n,
      0,
    );
  } finally {
    await db.query(
      "drop trigger fail_allocation on pos_allocations; drop function fail_alloc_test()",
    );
  }
  await Promise.all([receive("V07-FAULT"), receive("V07-EXTRA")]);
  assert.deepEqual(await available(), { units: 2, held: 1 });
  const admin = await login("admin");
  const wb = new Excel.Workbook();
  await wb.xlsx.load(await (await admin("excel")).arrayBuffer());
  const rows = wb
    .getWorksheet("Backorder allocations")
    .getSheetValues()
    .filter((r) => r?.[1] === sale.invoiceNumber);
  assert.equal(rows.length, 1);
  assert.equal(rows[0][4], 1);
  const ticket = await packer("inspectPickup", { proof: sale.proof });
  await whileStockLocked(skuId,sale.invoiceId,() =>
    packer("issuePickup", { proof: sale.proof, confirmed: true }, ticket));
  assert.deepEqual(await available(), { units: 1, held: 0 });
});
async function reconciledPickupReport() {
  for(let i=0;i<100;i++){
    if(!(await read("select 1 from outbox where done is null limit 1"))) break;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  const result=spawnSync(process.execPath,["scripts/reconcile.mjs"],{encoding:"utf8"});
  assert.equal(result.status,0,result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}
async function approveRefund(row,reason) {
  const req=await school("requestCancellation",{reason},row);
  const admin=await login("admin");
  const decision=await admin("decideCancellation",{approve:true,reason:"Verified goods and receipt"},{id:req.id,version:row.version});
  assert.equal(decision.state,"APPROVED");
  return {requestId:req.id,countConfirmed:true};
}
test("cashier cancels a pending paid pickup, refunds the uncollected balance and blocks stale proof use", async () => {
  const packer=await login("packer");
  const skuId = "BK101";
  await wh("receive", { skuId, quantity: 4, reference: "CANCEL-STOCK" });
  const inventory = () =>
    read("select units,held from stock where loc='A' and sku=$1", skuId);
  const { q, body } = await quote([
    { groupId: "C", items: [{ skuId, quantity: 3, disposition: "HAND_OVER" }] },
  ]);
  body.tenders=[{kind:"CASH",amountPaise:25000},{kind:"CARD",amountPaise:5000,reference:"PICK-SLIP"}];
  const sale = await school("checkout", body, q);
  assert.deepEqual(await inventory(), { units: 4, held: 3 });
  const replay = await quote([{groupId:"D",items:[{skuId,quantity:1,disposition:"HAND_OVER"}]}]);
  await assert.rejects(school("checkout",{...replay.body,tenders:[{kind:"CARD",amountPaise:10000,reference:"pick-slip"}]},replay.q),{code:"CARD_SLIP_USED"});
  const first = await packer("inspectPickup", { proof: sale.proof });
  const line = first.groups[0].items[0].pickupLine;
  const part = await packer(
    "issuePickup",
    { proof: sale.proof, confirmed: true, lines: [{ line, quantity: 1 }] },
    first,
  );
  assert.equal(part.remainingPaise, 20000);
  assert.deepEqual(await inventory(), { units: 3, held: 2 });
  const lookup = {invoiceId:sale.invoiceId,receiptId:sale.receiptId};
  const eligibility = () => school("returnEligibility",lookup);
  assert.equal((await eligibility()).items[0].issued,1);
  const physical = {...lookup,skuId,reason:"Original book returned",quantity:1};
  await assert.rejects(school("refund",{...physical,quantity:2}),{code:"OVER_RETURN"});
  const other = await login("staffA");
  const pending = (await school("myPickups")).items.find(
    (x) => x.id === sale.invoiceId,
  );
  assert.equal(pending.version, 2);
  const reason="Customer cancelled remaining copies";
  await assert.rejects(school("cancelPickup",{requestId:uuid(),countConfirmed:true},pending),{code:"REFUND_APPROVAL_REQUIRED"});
  const request=await school("requestCancellation",{reason},pending);
  const decisionRow={id:request.id,version:pending.version};
  const decline={approve:false,reason:"Need the original receipt"};
  await assert.rejects(school("decideCancellation",decline,decisionRow),{status:403});
  await assert.rejects(packer("inspectPickup",{proof:part.proof}),{code:"REFUND_UNDER_REVIEW"});
  await assert.rejects(school("closeShift",countedDrawer(0),{id:shiftId,version:1}),{code:"REFUND_UNDER_REVIEW"});
  const reviewer=await login("controller");
  await reviewer("decideCancellation",decline,decisionRow);
  await assert.rejects(reviewer("decideCancellation",{...decline,approve:true},decisionRow),{status:412});
  assert.equal((await packer("inspectPickup",{proof:part.proof})).state,"RESERVED");
  const requested=await school("requestCancellation",{reason},{...pending,id:pending.id.toUpperCase()});
  const checker=await login("admin");
  const review=(reference)=>checker("decideCancellation",{approve:true,reason:"Verified goods and receipt",
    ...(reference?{cardException:{reference,reason:"Independent terminal check",noCardRefund:true}}:{})},{id:requested.id.toUpperCase(),version:pending.version});
  assert.equal((await checker("pickupWatch")).items.find(x=>x.id===sale.invoiceId).originalCardPaise,5000);
  await assert.rejects(review(),{code:"CARD_EXCEPTION_REQUIRED"});
  await assert.rejects(review("pick-slip"),{code:"ORIGINAL_SLIP_REUSED"});
  await review("EX-PICK");
  const cancel={requestId:requested.id.toUpperCase(),countConfirmed:true};
  assert.deepEqual(await inventory(),{units:3,held:2});
  await assert.rejects(other("cancelPickup", cancel, pending), { status: 403 });
  await assert.rejects(remote("cancelPickup", cancel, pending), { status: 403 });
  await assert.rejects(packer("cancelPickup", cancel, pending), { status: 403 });
  await assert.rejects(
    school("cancelPickup", cancel, { ...pending, version: 1 }),
    { status: 412 },
  );
  const key = uuid();
  const [r,duplicate] = await whileStockLocked(skuId,sale.invoiceId,() =>
    Promise.all([1,2].map(()=>school("cancelPickup",cancel,pending,key))));
  assert.equal(duplicate.cancelledAt,r.cancelledAt);
  assert.equal(r.state, "CANCELLED");
  assert.equal(r.refundPaise, 20000);
  assert.equal((await school("cancelPickup", cancel, pending, key)).refundPaise, 20000);
  await assert.rejects(school("cancelPickup", cancel, pending), {
    code: "PICKUP_CANCELLED",
  });
  assert.deepEqual(await inventory(), { units: 3, held: 0 });
  const cancelled = await read(
    "select * from pos_cancellations where invoice=$1",
    sale.invoiceId,
  );
  assert.equal(cancelled.version, 2);
  assert.equal(Number(cancelled.amount), 20000);
  assert.equal(
    (
      await read(
        "select count(*)::int n from journal where source=$1 and debit='Advances' and credit='Cash' and amount=20000",
        "cancel:" + sale.invoiceId,
      )
    ).n,
    1,
  );
  const live = await school("invoice", {}, { id: sale.invoiceId });
  assert.equal(live.fulfilmentStatus, "CANCELLED");
  assert.equal(live.refundPaise,20000);
  const pdf=await school("pdf",{},{id:sale.receiptId});
  assert.match(await receiptText(pdf),/Cash refund INR 200.00/);
  assert.equal(live.pendingPaise, 0);
  assert.deepEqual(live.outstandingLines, []);
  assert.equal(
    (await school("myPickups")).items.some((x) => x.id === sale.invoiceId),
    false,
  );
  const admin = await login("admin");
  assert.equal(
    (await admin("pickupWatch")).items.some((x) => x.id === sale.invoiceId),
    false,
  );
  const scan = await packer("inspectPickup", { proof: part.proof });
  assert.equal(scan.state, "CANCELLED");
  assert.equal(scan.refundPaise, 20000);
  assert.equal(scan.proof, undefined);
  await assert.rejects(
    packer("issuePickup", { proof: part.proof, confirmed: true }, scan),
    { code: "PICKUP_CANCELLED" },
  );
  await assert.rejects(
    school("replacePickup", { reason: "Lost slip" }, pending),
    { code: "PICKUP_CANCELLED" },
  );
  const wb = new Excel.Workbook();
  await wb.xlsx.load(await (await admin("excel")).arrayBuffer());
  const rows = wb
    .getWorksheet("Cancellations")
    .getSheetValues()
    .filter((x) => x?.[1] === sale.invoiceNumber);
  assert.equal(rows.length, 1);
  assert.equal(rows[0][6], reason);
  assert.equal(rows[0][9],requested.id);
  assert.equal(rows[0][10],"admin");
  assert.equal(rows[0][12],"Verified goods and receipt");
  assert.equal(rows[0][15],"EX-PICK");
  assert.equal(rows[0][7], 200);
  const paid = wb
    .getWorksheet("Paid pickups")
    .getSheetValues()
    .filter((x) => x?.[1] === sale.invoiceNumber);
  assert.equal(paid[0][9], "Cancelled");
  assert.equal(wb.getWorksheet("Pickup review").getSheetValues().find(x=>x?.[1]===sale.invoiceNumber)[5],"CANCELLED");
  const drawer=wb.getWorksheet("Drawer control").getSheetValues().find(x=>x?.[1]===shiftId);
  assert.equal(drawer,undefined,"No expected drawer balance before blind close");
  const eligible=(await eligibility()).items.find(x=>x.skuId===skuId);
  assert.equal(eligible.issued,1);
  assert.equal(eligible.remainingPaise,10000);
  const returned=await school("refund",physical);
  assert.equal(returned.refundPaise,10000);
  const approvePhysical=reference=>admin("authorize",{cardException:{reference,reason:"Checked terminal against original receipt",noCardRefund:true}},returned);
  await assert.rejects(approvePhysical("ex-pick"),{code:"PROOF_USED"});
  await approvePhysical("EX-PHYSICAL");
  assert.equal((await eligibility()).items[0].remainingPaise,0);
  await assert.rejects(school("refund",physical),{code:"OVER_RETURN"});
  assert.deepEqual(await inventory(),{units:3,held:0});
  await school("confirmReturnPayment",{reference:"CANCEL-PHYSICAL",amountPaise:10000,verified:true},returned);
  const report = await reconciledPickupReport();
  assert.equal(report.cancellation_drift, "0");
  assert.equal(report.pickup_drift, "0");
  assert.equal(report.ok, true);
  assert.equal(report.advances, report.owed);
});
test("cancelling a bag or allocated backorder releases holds and cannot receive later stock", async () => {
  const packer=await login("packer");
  const bagId = uuid();
  const before = await read(
    "select units from stock where loc='A' and sku='BK2'",
  );
  await wh("seal", { recipeId: "A-5-Hindi", bagId });
  await verifyPacked(await login("admin"),bagId);
  const bag = await school("bag", {}, { id: bagId });
  const { q, body } = await quote([
    {
      groupId: "B",
      bagId,
      items: bag.items.map(({ skuId, quantity }) => ({
        skuId,
        quantity,
        disposition: "HAND_OVER",
      })),
    },
  ]);
  const sale = await school("checkout", body, q);
  const bin = "A#" + bagId;
  assert.deepEqual(
    await read("select units,held from stock where loc=$1 and sku='BK2'", bin),
    { units: 1, held: 1 },
  );
  const pending = (await school("myPickups")).items.find(
    (x) => x.id === sale.invoiceId,
  );
  const r = await school(
    "cancelPickup",
    await approveRefund(pending,"Bag order cancelled"),
    pending,
  );
  assert.equal(r.state, "CANCELLED");
  assert.equal((await school("bag", {}, { id: bagId })).used, true);
  assert.deepEqual(
    await read("select units,held from stock where loc=$1 and sku='BK2'", bin),
    { units: 0, held: 0 },
  );
  assert.equal(
    (await read("select units from stock where loc='A' and sku='BK2'")).units,
    before.units,
  );
  const skuId = "BK102";
  const makeBackorder = async (quantity) => {
    const { q, body } = await quote([
      { groupId: "C", items: [{ skuId, quantity, disposition: "LATER" }] },
    ]);
    return school("checkout", { ...body, backorderConfirmed: true }, q);
  };
  const first = await makeBackorder(2);
  const second = await makeBackorder(1);
  await wh("receive", { skuId, quantity: 1, reference: "CANCEL-BO-1" });
  const stock = () =>
    read("select units,held from stock where loc='A' and sku=$1", skuId);
  assert.deepEqual(await stock(), { units: 1, held: 1 });
  const firstRow = (await school("myPickups")).items.find(
    (x) => x.id === first.invoiceId,
  );
  assert.deepEqual(firstRow.outstandingLines, [
    { skuId, units: 2, location: "A", ready: 1, waiting: 1 },
  ]);
  const cancel = await school(
    "cancelPickup",
    await approveRefund(firstRow,"Backorder cancelled"),
    firstRow,
  );
  assert.equal(cancel.refundPaise, 20000);
  // Releasing the cancelled hold lets the next waiting promise take the copy.
  assert.deepEqual(await stock(), { units: 1, held: 1 });
  assert.equal(
    (
      await read(
        "select coalesce(sum(waiting),0)::int n from backorder_demand where loc='A' and sku=$1",
        skuId,
      )
    ).n,
    0,
  );
  await wh("receive", { skuId, quantity: 1, reference: "CANCEL-BO-2" });
  assert.deepEqual(await stock(), { units: 2, held: 1 });
  for (const [invoiceId, expected] of [
    [first.invoiceId, 1],
    [second.invoiceId, 1],
  ]) {
    assert.equal(
      (
        await read(
          "select coalesce(sum(a.units),0)::int n from pos_allocations a where a.invoice=$1",
          invoiceId,
        )
      ).n,
      expected,
    );
  }
  const secondRow = (await school("myPickups")).items.find(
    (x) => x.id === second.invoiceId,
  );
  assert.deepEqual(secondRow.outstandingLines, [
    { skuId, units: 1, location: "A", ready: 1, waiting: 0 },
  ]);
  const scan = await packer("inspectPickup", { proof: second.proof });
  assert.equal(scan.state, "RESERVED");
  await packer("issuePickup", { proof: second.proof, confirmed: true }, scan);
  const report = await reconciledPickupReport();
  assert.equal(report.cancellation_drift, "0");
  assert.equal(report.pickup_drift, "0");
  assert.equal(report.allocation_drift, "0");
  assert.equal(report.ok, true);
  assert.equal(report.advances, report.owed);
});

test("later drawer funds a reviewed pickup refund without rewriting the closed shift",async()=>{
  const skuId="BK117";
  await wh("receive",{skuId,quantity:1,reference:"LATER-REFUND"});
  const {q,body}=await quote([{groupId:"D",items:[{skuId,quantity:1,disposition:"HAND_OVER"}]}]);
  const sale=await school("checkout",body,q);
  const row=(await school("myPickups")).items.find(x=>x.id===sale.invoiceId);
  await wh("receive",{skuId,quantity:1,reference:"LATER-RETURN"});
  const delivered=await quote([{groupId:"E",items:[{skuId,quantity:1,disposition:"HAND_OVER"}]}]);
  const paid=await school("checkout",delivered.body,delivered.q);
  const scan=await packer("inspectPickup",{proof:paid.proof});
  await packer("issuePickup",{proof:paid.proof,confirmed:true},scan);
  const returned={invoiceId:paid.invoiceId,skuId,quantity:1,reason:"Returned for inspection"};
  const {deviceId}=await school("me");
  const cash=await read(`select (opening+coalesce((select sum(amount-card) from receipts where shift=s.id),0)
    -coalesce((select sum(amount) from pos_cancellations where shift=s.id),0)
    -coalesce((select sum(f.amount) from return_drawers f where f.refund_shift=s.id and f.approved is not null),0))::int n
    from shifts s where id=$1`,shiftId);
  const close=(id,countPaise)=>school("closeShift",countedDrawer(countPaise),{id,version:1});
  const open=async openingCashPaise=>(await school("openShift",{deviceId,locationId:"A",openingCashPaise})).shiftId;
  await close(shiftId,cash.n);
  const original=await read("select * from shifts where id=$1",shiftId);
  const reason="Customer brought original receipt";
  await assert.rejects(school("requestCancellation",{reason},row),{code:"SHIFT_CLOSED"});
  const empty=await open(0);
  await assert.rejects(school("requestCancellation",{reason},row),{code:"INSUFFICIENT_DRAWER_CASH"});
  await assert.rejects(school("refund",returned),{code:"INSUFFICIENT_DRAWER_CASH"});
  await close(empty,0);
  const paying=await open(25000);
  const request=await approveRefund(row,reason);
  await assert.rejects(close(paying,15000),{code:"REFUND_UNDER_REVIEW"});
  const pay=()=>school("cancelPickup",request,row,request.requestId);
  assert.equal((await pay()).refundPaise,10000);
  assert.equal((await pay()).refundPaise,10000);
  const ret=await school("refund",returned);
  await assert.rejects(close(paying,15000),{code:"REFUND_UNDER_REVIEW"});
  const admin=await login("admin");
  const pending=(await admin("requests")).items.find(x=>x.id===ret.id);
  assert.equal(pending.refund_shift,paying);
  assert.equal(pending.payment_shift,shiftId);
  await admin("authorize",{},ret,ret.id);
  await admin("authorize",{},ret,ret.id);
  await assert.rejects(school("refund",returned),{code:"OVER_RETURN"});
  assert.equal((await read("select units from stock where loc='A#inspection' and sku=$1",skuId)).units,1);
  await close(paying,5000);
  const wb=new Excel.Workbook();
  await wb.xlsx.load(await (await admin("excel")).arrayBuffer());
  const drawer=wb.getWorksheet("Drawer control").getSheetValues().find(x=>x?.[1]===shiftId);
  assert.ok(drawer[7]>=200);
  assert.equal(drawer[8],drawer[4]+drawer[5]-drawer[6]-drawer[7]);
  assert.equal(drawer[9],cash.n/100);
  const counts=(await admin("report")).counts;
  for(const id of [shiftId,empty,paying])assert.equal(counts.find(x=>x.id===id).shortage,0);
  const returnedRow=wb.getWorksheet("Returns").getSheetValues().find(x=>x?.[2]===paid.invoiceNumber);
  assert.deepEqual(returnedRow.slice(6,8),[shiftId,paying]);
  const cancellation=wb.getWorksheet("Cancellations").getSheetValues().find(x=>x?.[1]===sale.invoiceNumber);
  assert.deepEqual(cancellation.slice(13,15),[shiftId,paying]);
  assert.deepEqual(await read("select * from shifts where id=$1",shiftId),original);
  assert.equal((await read("select shift from pos_cancellations where invoice=$1",sale.invoiceId)).shift,paying);
  const report=await reconciledPickupReport();
  assert.equal(report.cash_differences,"0");
  assert.equal(report.cancellation_drift,"0");
});
