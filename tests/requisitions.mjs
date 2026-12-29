import {spawnSync} from "node:child_process";
import Excel from "exceljs";
import { test, after } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { call } from "../packages/api-client/index.ts";
assert.equal(process.env.APP_ENV, "test");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
after(() => db.end());
const read = async (sql, ...args) => (await db.query(sql, args)).rows[0];
const users = JSON.parse(readFileSync(".local/test/users.json"));
const base = "http://127.0.0.1:4100";
async function session(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body = {}, row = {}, key = randomUUID()) =>
    call(op, { base, token, body, id: row.id, version: row.version, key, query:row.query });
}
const [admin, controller, manager, buyer, warehouse] = await Promise.all(
  ["admin", "controller", "manager", "buyer", "warehouse"].map(session),
);
const days = (n) => new Date(Date.now() + n * 86400000).toISOString();
async function wait(sku, predicate) {
  let row;
  for (let i = 0; i < 80; i++) {
    row = (await admin("restock")).items.find((x) => x.skuId === sku);
    if (row && predicate(row)) return row;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.fail(JSON.stringify(row));
}
const settings = {
  target: 20,
  pack: 1,
  minimum: 0,
  neededBy: days(4),
  reason: "Training demand",
};
async function setup(sku) {
  const row = await wait(sku, () => true);
  const plan = await admin("supplyPlan", {}, row);
  await admin("revisePlan", settings, plan);
  return wait(sku, (x) => x.revision > row.revision);
}
const submit = (row, kind = "PURCHASE", planVersion = 2) =>
  admin(
    "submitRequisition",
    {
      kind,
      planVersion,
      quantity: kind === "TRANSFER" ? row.transfer : row.purchase,
      expectedAt: days(1),
      reason: "School preparation",
    },
    { id: row.id, version: row.revision },
  );
const approve = { decision: "APPROVED", reason: "Stock checked" };
test("review, reject, supersede stale requests and convert only once with partial receipt visibility", async () => {
  const row = await setup("BK10");
  const req = await submit(row);
  await assert.rejects(submit(row), { code: "OPEN_REQUISITION" });
  await assert.rejects(admin("reviewRequisition", approve, req), {
    status: 403,
  });
  await controller(
    "reviewRequisition",
    { ...approve, decision: "REJECTED" },
    req,
  );
  const stale = await submit(row);
  await admin(
    "revisePlan",
    { ...settings, target: 24 },
    { id: row.id, version: 2 },
  );
  await assert.rejects(controller("reviewRequisition", approve, stale), {
    status: 412,
  });
  await controller(
    "reviewRequisition",
    { ...approve, decision: "SUPERSEDED" },
    stale,
  );
  const next = await wait("BK10", (x) => x.need === 24);
  const active = await submit(next, "PURCHASE", 3);
  const approved = await controller("reviewRequisition", approve, active);
  const convert = (actor, key) =>
    actor("convertRequisition", { confirmed: true }, approved, key);
  await assert.rejects(convert(admin), { status: 403 });
  const key = randomUUID();
  const [one, two] = await Promise.all([
    convert(controller, key),
    convert(controller, key),
  ]);
  assert.equal(one.document, two.document);
  await assert.rejects(convert(controller), { status: 412 });
  const po = await read("select * from procurement where id=$1", one.document);
  assert.equal(po.creator, "admin");
  assert.equal(po.approver, "controller");
  assert.equal(po.quantity, 24);
  await wait("BK10", (x) => x.need === 0 && x.timely === 24);
  await warehouse("acceptGoods", { quantity: 3, reference: "REQ-IN" }, po);
  await wait("BK10", (x) => x.need === 0 && x.timely === 21);
  const record = (await admin("requisitions")).items.find(
    (x) => x.id === active.id,
  );
  assert.equal(record.received, 3);
  assert.equal(record.events.length, 3);
  await assert.rejects(buyer("requisitionExcel", {}, active), { status: 403 });
  const pdf = Buffer.from(
    await (await admin("requisitionPdf", {}, active)).arrayBuffer(),
  );
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  for (const [lang,title,tab] of [["hi","आंतरिक माँग पत्र","माँग पत्र"],["bn","অভ্যন্তরীণ চাহিদাপত্র","চাহিদাপত্র"]]){
    const ref={...active,id:active.id.toUpperCase(),query:{lang}};
    const input=Buffer.from(await(await admin("requisitionPdf",{},ref)).arrayBuffer());
    const extract=spawnSync("pdftotext",["-","-"],{input,encoding:"utf8"});
    if (extract.error) throw extract.error;
    assert.equal(extract.status,0,extract.stderr);
    assert.ok(extract.stdout.includes(title),extract.stdout);
    assert.ok(extract.stdout.includes(one.reference));
    assert.doesNotMatch(extract.stdout,/See Excel/);
    const wb=new Excel.Workbook();
    await wb.xlsx.load(await(await admin("requisitionExcel",{},ref)).arrayBuffer());
    assert.equal(wb.getWorksheet(tab).getCell("B1").value,title);
    assert.equal(wb.getWorksheet(tab).getSheetValues().find(r=>r?.[1]==="PURCHASE")[5],3);
  }
  const workbook = new Excel.Workbook();
  await workbook.xlsx.load(
    Buffer.from(
      await (await admin("requisitionExcel", {}, active)).arrayBuffer(),
    ),
  );
  const rows = workbook.getWorksheet("Requisition").getSheetValues();
  assert.equal(rows.find((r) => r?.[1] === "PURCHASE")[5], 3);
  assert.equal(rows.find((r) => r?.[1] === "At submission")[3], 0);
  assert.equal(rows.find((r) => r?.[1] === "Latest timely")[2], 21);
  assert.equal(
    rows.find((r) => r?.[1] === "Linked document")[2],
    one.reference,
  );
  await assert.rejects(manager("requisitions"), { status: 403 });
});
test("warehouse conversion requires source staff and protects the five-copy floor", async () => {
  // The worker must raise this shortage with one sellable copy still on hand.
  const early = await wait("BK5", (x) => x.need === 19);
  assert.equal(early.transfer, 8);
  assert.equal(early.purchase, 12);
  const row = await setup("BK5");
  assert.equal(row.transfer, 8);
  const req = await submit(row, "TRANSFER");
  const approval = await controller("reviewRequisition", approve, req);
  const [task] = (await buyer("requisitions")).items;
  assert.equal(task.id, req.id);
  assert.ok(!("unitCostPaise" in task));
  await assert.rejects(
    warehouse("convertRequisition", { confirmed: true }, approval),
    { status: 403 },
  );
  const sent = await buyer("convertRequisition", { confirmed: true }, approval);
  assert.equal(
    (await read("select units from stock where loc='warehouse' and sku='BK5'"))
      .units,
    5,
  );
  assert.equal(
    (await read("select quantity from consignments where id=$1", sent.document))
      .quantity,
    8,
  );
  await warehouse(
    "acknowledge",
    { quantity: 8, reference: "REQ-TRANSFER" },
    { id: sent.document, version: 1 },
  );
});

test("new independent inbound blocks conversion even if the worker has not refreshed the draft", async () => {
  const row = await wait(
    "BK5",
    (x) => x.transfer === 0 && x.purchase > 0 && x.timely === 0,
  );
  const req = await submit(row);
  const approved = await controller("reviewRequisition", approve, req);
  const po = await admin("purchase", {
    skuId: "BK5",
    destination: "shop",
    quantity: row.purchase,
    publisher: "P6",
    reference: "EXTERNAL-5",
    expectedAt: days(1),
  });
  await controller("signPurchase", {}, po);
  await assert.rejects(
    controller("convertRequisition", { confirmed: true }, approved),
    { status: 412 },
  );
  await wait("BK5", (x) => x.need === 0);
  const record = (await controller("requisitions")).items.find(
    (x) => x.id === req.id,
  );
  assert.equal(record.stale, true);
  assert.equal(record.currentQuantity, 0);
  assert.equal(record.document, null);
  await admin(
    "reviewRequisition",
    { decision: "SUPERSEDED", reason: "Supply already arranged" },
    approved,
  );
});

test("cancellation closes a pending order without creating a document or erasing decisions", async () => {
  const plan = await admin("supplyPlan", {}, await wait("BK10", () => true));
  await admin("revisePlan", { ...settings, target: 30 }, plan);
  const draft = await wait("BK10", (x) => x.need === 6);
  const req = await submit(draft, "PURCHASE", plan.version + 1);
  const stopped = await admin(
    "reviewRequisition",
    { decision: "CANCELLED", reason: "Demand withdrawn" },
    req,
  );
  await assert.rejects(
    controller("convertRequisition", { confirmed: true }, stopped),
    { status: 412 },
  );
  const item = (await admin("requisitions")).items.find((x) => x.id === req.id);
  assert.equal(item.state, "CANCELLED");
  assert.equal(item.document, null);
  await assert.rejects(
    db.query("delete from requisition_events where requisition=$1", [req.id]),
    { code: "P0001" },
  );
  await assert.rejects(
    db.query("update requisitions set quantity=1 where id=$1", [req.id]),
    { code: "P0001" },
  );
});

test("a changed supplier commitment updates its linked request and cancellation reopens only unmet demand", async () => {
  const row = await wait("BK10", (x) => x.need === 6);
  const plan = await admin("supplyPlan", {}, row);
  const req = await submit(row, "PURCHASE", plan.version);
  const approved = await controller("reviewRequisition", approve, req);
  const linked = await controller(
    "convertRequisition",
    { confirmed: true },
    approved,
  );
  const order = async () =>
    (await admin("stockDesk")).purchases.find((p) => p.id === linked.document);
  const request = async () =>
    (await admin("requisitions")).items.find((p) => p.id === req.id);
  await wait("BK10", (x) => x.need === 0);
  const amendment = await admin(
    "amendPurchase",
    {
      reference: "REDUCE-914",
      reason: "Supplier can send four",
      expectedAt: days(2),
      cancel: false,
      lines: [{ skuId: "BK10", quantity: 4 }],
    },
    await order(),
  );
  await controller(
    "reviewChange",
    { approve: true, reason: "Confirmed quantity" },
    amendment,
  );
  await wait("BK10", (x) => x.need === 2);
  assert.equal((await request()).quantity, 4);
  const cancel = await admin(
    "amendPurchase",
    {
      reference: "STOP-914",
      reason: "Supplier closed",
      cancel: true,
      expectedAt: null,
      lines: [],
    },
    await order(),
  );
  await controller(
    "reviewChange",
    { approve: true, reason: "No receipts or bills" },
    cancel,
  );
  const reopened = await wait("BK10", (x) => x.need === 6);
  assert.equal(reopened.id, row.id);
  assert.equal((await request()).state, "CANCELLED");
  assert.equal((await order()).remaining, 0);
});

test("a requisition preserves the approved rate, blocks repricing and resubmits at the new tier", async () => {
  const row = await wait("BK10", x => x.need === 6);
  const plan = await admin("supplyPlan", {}, row);
  const request = () => submit(row, "PURCHASE", plan.version);
  const term = async (reference, fields) => {
    const draft = await admin("proposePublisherTerm", {
      reference, publisher: "P11", minimum: 1, maximum: 100,
      starts: "2024-01-01", ends: "2099-01-01", reason: "Current publisher contract", ...fields,
    });
    await controller("reviewPublisherTerm", {approve:true,reason:"Publisher verified"}, draft);
  };
  const pending = await request();
  await term("PRICE-DEFAULT", { discountBps: 1500 });
  await assert.rejects(controller("reviewRequisition", approve, pending), { code: "REQUISITION_PRICE_CHANGED" });
  const supersede = q => admin("reviewRequisition", {...approve,decision:"SUPERSEDED"}, q);
  await supersede(pending);
  const frozen = await request();
  const get = async q => (await admin("requisitions")).items.find(x => x.id === q.id);
  assert.equal((await get(frozen)).unitCostPaise, 8500);
  assert.equal((await get(frozen)).stale, false);
  const signed = await controller("reviewRequisition", approve, frozen);
  await term("PRICE-TITLE", { sku:"BK10", fixedPaise:7200 });
  assert.equal((await get(frozen)).stale, true);
  const convert = q => controller("convertRequisition", {confirmed:true}, q);
  await assert.rejects(convert(signed), {code:"REQUISITION_PRICE_CHANGED"});
  assert.equal((await get(frozen)).document, null);
  await supersede(signed);
  const revised = await request();
  assert.equal((await get(revised)).unitCostPaise,7200);
  const linked = await convert(await controller("reviewRequisition",approve,revised));
  assert.deepEqual(await read("select unit_cost::int price,valuation_cost::int standard from procurement where id=$1",linked.document),
    {price:7200,standard:7000});
});
