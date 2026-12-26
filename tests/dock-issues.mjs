import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import Excel from "exceljs";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
import { project, timeline } from "../packages/workflow.ts";
if (process.env.APP_ENV !== "test") throw Error("Synthetic tests only");
const db = new pg.Client(target().config);
await db.connect();
after(() => db.end());
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
async function login(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, id, body = {}, version, key = uuid()) =>
    call(op, { base, token, id, body, version, key });
}
const [maker, reviewer, wh, other] = await Promise.all(
  ["admin", "controller", "buyer", "warehouse"].map(login),
);
const query = async (sql, ...args) => (await db.query(sql, args)).rows[0];
const loc = "warehouse";
const reason = "Physical evidence checked against the original report";
const skuId = "HOLD-" + uuid().slice(0, 8).toUpperCase();
const eta = new Date(Date.now() + 86400000).toISOString();
async function arrival() {
  await db.query(
    "insert into products(sku,title,category,price,cost,publisher) select $1,title,category,price,cost,publisher from products where sku='BK2'",
    [skuId],
  );
  const draft = await maker("purchase", undefined, {
    skuId,
    quantity: 3,
    reference: uuid(),
    publisher: "P3",
    destination: loc,
    expectedAt: eta,
  });
  const po = await reviewer("signPurchase", draft.id, {}, draft.version);
  const load = await wh(
    "addLoad",
    po.id,
    { carrier: "Eastern Carrier", lr: uuid(), mode: "PICKUP", cartons: 1, eta },
    po.version,
  );
  const { id } = (await wh("dockDesk", loc)).cartons.find(
    (c) => c.loadId === load.id,
  );
  await wh(
    "checkCarton",
    id,
    {
      checked: true,
      lines: [{ skuId, quantity: 2 }],
      exceptions: [
        { description: "Torn cover, additional copy", quantity: 2 },
        { description: "Check edition label and recount", quantity: 1 },
      ],
    },
    po.version,
  );
  return id;
}
const propose = "proposeDockIssue",
  decide = "reviewDockIssue";
const stock = () =>
  query(
    "select units,held,(select count(*)::int from journal) as postings from stock where loc=$1 and sku=$2",
    loc,
    skuId,
  );
const evidence = (lineNo, quantity, action = "CARRIER_RETURN") => ({
  lineNo,
  quantity,
  action,
  checked: true,
  reference: uuid(),
  reason,
});
const verdict = (id, lineNo, approve) => ({
  proposalId: id,
  lineNo,
  approve,
  checked: true,
  reason,
});
test("Set-aside carton pieces stay outside inventory until independently accounted for", async () => {
  const initial = (await maker("report")).physical;
  const id = await arrival();
  const arrived = (await maker("report")).physical;
  assert.equal(arrived.openCopies,initial.openCopies+3);
  assert.equal(arrived.openCartons,initial.openCartons+1);
  assert.equal(arrived.toPlace,initial.toPlace+2);
  assert.equal(arrived.dockClear,false);
  const get = async (lineNo) =>
    (await wh("dockDesk", loc)).issues.find(
      (x) => x.carton === id && x.lineNo === lineNo,
    );
  const original = await stock();
  assert.deepEqual([original.units, original.held], [2, 2]);
  const info = await get(1);
  const checked = (await wh("dockDesk", loc)).cartons.find((c) => c.id === id);
  await assert.rejects(
    wh("updateCarrierEta", checked.loadId, { eta, reason }, 1),
    { code: "LOAD_COMPLETE" },
  );
  assert.deepEqual(
    [
      info.remaining,
      info.version,
      info.history.length,
      info.outstanding[0].remaining,
    ],
    [2, 1, 0, 1],
  );
  const back = evidence(1, 1);
  await assert.rejects(other(propose, id, back, 1), { status: 403 });
  await assert.rejects(maker(propose, id, back, 1), { status: 403 });
  await assert.rejects(wh(propose, id, { ...back, quantity: 3 }, 1), {
    code: "CHECK_ISSUE_QUANTITY",
  });
  await assert.rejects(
    wh(propose, id, { ...back, action: "RECOUNT", skuId, quantity: 2 }, 1),
    { code: "CHECK_PO_BALANCE" },
  );
  const pair = await Promise.allSettled(
    [1, 2].map(() => wh(propose, id, back, 1)),
  );
  assert.equal(pair.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(pair.find((r) => r.status === "rejected").reason.status, 412);
  const pending = (await get(1)).history[0];
  assert.equal(pending.approved, null);
  await assert.rejects(wh(propose, id, back, 2), { code: "REVIEW_PENDING" });
  await assert.rejects(wh(decide, id, verdict(pending.id, 1, true), 2), {
    status: 403,
  });
  await assert.rejects(maker(decide, id, verdict(pending.id, 2, true), 1), {
    status: 412,
  });
  await maker(decide, id, verdict(pending.id, 1, false), 2);
  assert.equal((await get(1)).remaining, 2);
  const res = await wh(propose, id, back, 3);
  await reviewer(decide, id, verdict(res.id, 1, true), 4);
  assert.equal((await get(1)).remaining, 1);
  await assert.rejects(wh(propose, id, back, 5), {
    code: "EVIDENCE_ALREADY_USED",
  });
  const next = await wh(propose, id, evidence(1, 1, "PUBLISHER_RETURN"), 5);
  await maker(decide, id, verdict(next.id, 1, true), 6);
  assert.equal((await get(1)).remaining, 0);
  await assert.rejects(wh(propose, id, back, 7), { code: "ISSUE_CLOSED" });
  assert.deepEqual(await stock(), original);
  const qty = { ...evidence(2, 1, "RECOUNT"), skuId };
  await assert.rejects(wh(propose, id, { ...qty, skuId: "BK2" }, 1), {
    code: "CHECK_PO_BALANCE",
  });
  const rec = await wh(propose, id, qty, 1);
  assert.deepEqual(await stock(), original);
  const review = verdict(rec.id, 2, true);
  const approvals = await Promise.allSettled(
    [maker, reviewer].map((actor) => actor(decide, id, review, 2)),
  );
  assert.equal(approvals.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    approvals.find((r) => r.status === "rejected").reason.status,
    412,
  );
  const accepted = (await get(2)).history[0];
  assert.match(accepted.receipt, /^RC-/);
  assert.equal((await get(2)).remaining, 0);
  assert.deepEqual(await stock(), {
    units: 3,
    held: 2,
    postings: original.postings + 1,
  });
  assert.equal(
    (
      await query(
        "select count(*)::int n from receiving_notes where reference=$1 and quantity=1",
        accepted.receipt,
      )
    ).n,
    1,
  );
  const book = new Excel.Workbook();
  await book.xlsx.load(Buffer.from(await (await maker("excel")).arrayBuffer()));
  const controls = Object.fromEntries(book.getWorksheet("Control").getSheetValues().slice(1).map(r=>[r[1],r[2]]));
  assert.equal(controls["physical.openCopies"],initial.openCopies);
  assert.equal(controls["physical.openCartons"],initial.openCartons);
  const rows = book
    .getWorksheet("Carton exceptions")
    .getSheetValues()
    .filter((x) => x?.[16] === id);
  const manifest = book
    .getWorksheet("Carrier arrivals")
    .getSheetValues()
    .find((x) => x?.[3] === info.lr);
  assert.deepEqual(manifest.slice(6, 9), [1, 1, 0]);
  assert.equal(
    manifest[9],
    new Date(Date.parse(eta) + 19800000)
      .toISOString()
      .slice(0, 16)
      .replace("T", " "),
  );
  assert.deepEqual(
    rows.map((x) => x.slice(11, 16)),
    [
      [2, 2, 0, 0, 0],
      [1, 0, 1, 0, 0],
    ],
  );
  assert.equal(
    book
      .getWorksheet("Carton decisions")
      .getSheetValues()
      .filter((x) => x?.[1] === id).length,
    4,
  );
  const movement = timeline(await wh("schoolWorkflow")).filter(
    (e) => e.lr === info.lr,
  );
  const totals = (n) => project([], [], movement.slice(0, n)).total;
  const summary = (n) => {
    const t = totals(n);
    return [t.review, t.books, t.recounted, t.handedBack, t.atDock];
  };
  assert.equal(movement.filter((e) => e.kind === "DOCK_CHECK").length, 4);
  assert.equal(movement.filter((e) => e.kind === "DOCK_REVIEW").length, 4);
  assert.deepEqual(summary(4), [3, 2, 0, 0, 2]);
  assert.deepEqual(summary(-1), [1, 2, 0, 2, 2]);
  assert.deepEqual(summary(movement.length), [0, 3, 1, 2, 2]);
  assert.equal(movement.at(-1).receipt, accepted.receipt);
  assert.ok(
    !(await other("schoolWorkflow")).events.some((e) => e.lr === info.lr),
  );
});
