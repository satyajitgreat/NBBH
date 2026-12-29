import { test, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import fs from "node:fs";
import { call } from "../packages/api-client/index.ts";
import { randomUUID as uuid } from "node:crypto";
if (process.env.APP_ENV !== "test") throw Error("test only");
const base = "http://127.0.0.1:4100";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
after(() => db.end());
const users = JSON.parse(fs.readFileSync(".local/test/users.json"));
async function login(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body = {}, row = {}, key = uuid()) =>
    call(op, { base, token, body, id: row.id, version: row.version, key });
}
const [admin, controller, warehouse, bags] = await Promise.all(
  ["admin", "controller", "warehouse", "bags"].map(login),
);
const expectedAt = new Date(Date.now() + 86400000).toISOString();
const reason = "Original supplier evidence checked",
  approve = { approve: true, reason };
const manager = await login("manager");

import Excel from "exceljs";
const desk = () => admin("attributionDesk"),
  bill = {
    reference: "COST01",
    proof: "PROOF01",
    payee: "Goods courier",
    amountPaise: 1001,
    reason,
  };
const plan = (row, reference, lines, basis = "MANUAL") =>
  admin(
    "proposeCostPlan",
    { reference, lines, basis, category: "FREIGHT", reason },
    row,
  );
const accept = (p) => controller("reviewCostPlan", approve, p);
const source = async () =>
  (await desk()).sources.find((x) => x.reference === bill.reference);
test("Independent bill approval books once, denies duplicates and limits access", async () => {
  await assert.rejects(manager("attributionDesk"), { status: 403 });
  const row = await admin("addCostBill", bill);
  await assert.rejects(admin("reviewCostBill", approve, row), { status: 403 });
  assert.equal((await desk()).sources.length, 0);
  const key = uuid();
  const canonical = row.id;
  row.id = canonical.toUpperCase();
  await controller("reviewCostBill", approve, row, key);
  await controller("reviewCostBill", approve, row, key);
  assert.equal((await source()).source, "COSTBILL:" + canonical);
  await assert.rejects(
    admin("addCostBill", { ...bill, reference: "COST02", proof: "proof01" }),
    { code: "EXPENSE_ALREADY_BOOKED" },
  );
  const declined = await admin("addCostBill", {
    ...bill,
    reference: "COST03",
    proof: "PROOF03",
  });
  await controller("reviewCostBill", { approve: false, reason }, declined);
  assert.equal((await desk()).unallocatedPaise, 1001);
});
test("Verified credit changes the unit basis and prevents stale approval", async () => {
  const lines = [
    { skuId: "BK450", quantity: 3 },
    { skuId: "BK555", quantity: 2 },
  ];
  const draft = await admin("purchase", {
    reference: "PO101",
    destination: "shop",
    publisher: "P31",
    lines,
    expectedAt,
  });
  const signed = await controller("signPurchase", {}, draft);
  const received = await warehouse(
    "acceptGoods",
    { reference: "GR101", lines },
    signed,
  );
  await admin(
    "matchInvoice",
    {
      reference: "BILL101",
      invoiceDate: "2026-12-05",
      lines: lines.map((l) => ({ ...l, unitPaise: 7000 })),
    },
    received,
  );
  const targets = (await desk()).purchases.map((g) => ({
    kind: "LANDED",
    target: g.id.toUpperCase(),
  }));
  const row = await source(),
    stale = await plan(row, "OLD101", targets, "VALUE");
  const damage = await warehouse("isolateStock", {
    reference: "ISO101",
    skuId: "BK450",
    quantity: 1,
    origin: "LOOSE",
    reason,
  });
  const allowed = await admin(
    "decideInspection",
    { outcome: "RETURN", purchaseReference: "PO101", reason },
    damage,
  );
  const sent = await warehouse(
    "dispatchReturn",
    { reference: "DIS101" },
    allowed,
  );
  await controller(
    "verifyCredit",
    { reference: "CN101", creditPaise: 7000, quantity: 1, reason },
    sent,
  );
  await assert.rejects(accept(stale), { code: "STALE_COST_BASIS" });
  await controller("reviewCostPlan", { approve: false, reason }, stale);
  const proposal = await plan(row, "NEW101", targets, "UNITS"),
    other = await plan(row, "ALT101", targets.reverse(), "VALUE");
  await assert.rejects(admin("reviewCostPlan", approve, proposal), {
    status: 403,
  });
  await accept(proposal);
  await assert.rejects(accept(other), { status: 412 });
  const d = await desk();
  assert.equal(
    d.credits[0].purchase,
    d.purchases.find((x) => x.sku === "BK450").id,
  );
  assert.deepEqual(
    d.purchases
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((x) => x.landedPaise),
    [14501, 14500],
  );
  assert.equal(d.unallocatedPaise, 0);
});
test("Manual revision replaces an estimate once, separates overhead and preserves unassigned paise", async () => {
  const estimate = (
    await db.query(
      "insert into journal(loc,source,debit,credit,amount) values('A','EST101','Expense','Accrued',400) returning id",
    )
  ).rows[0].id;
  const row = await source(),
    direct = { kind: "DIRECT", target: "A", amountPaise: 600, estimate },
    shared = { kind: "SHARED", target: "B", amountPaise: 300 };
  await assert.rejects(plan(row, "BAD101", [direct, direct]), {
    code: "DUPLICATE_TARGET",
  });
  await assert.rejects(
    plan(row, "BAD102", [direct, { ...shared, amountPaise: 402 }]),
    { code: "OVERALLOCATED_COST" },
  );
  await assert.rejects(plan(row, "BAD103", [{ ...direct, target: "B" }]), {
    code: "ESTIMATE_UNAVAILABLE",
  });
  await accept(await plan(row, "SCH101", [direct, shared]));
  const d = await desk(),
    results = (await admin("economics")).items;
  assert.equal(d.unallocatedPaise, 101);
  assert.equal(d.plans.filter((x) => x.state === "SUPERSEDED").length, 1);
  assert.ok(d.purchases.every((x) => !x.chargesPaise));
  const a = results.find((x) => x.loc === "A"),
    b = results.find((x) => x.loc === "B");
  assert.equal(a.contribution, -600);
  assert.equal(a.margin, null);
  assert.equal(b.afterOverheadPaise, -300);
  assert.equal(b.contribution, 0);
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from journal where source like 'COSTBILL:%'",
      )
    ).rows[0].n,
    1,
  );
  await assert.rejects(db.query("delete from cost_parts"));
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  assert.equal(wb.getWorksheet("Landed goods").rowCount, 3);
  assert.equal(
    wb.getWorksheet("Credit attribution").getCell("A2").value,
    "CN101",
  );
  assert.equal(wb.getWorksheet("School margins").getCell("I2").value, -600);
});
test("Cash proof is unique across books and released assignments return to the pool", async () => {
  const cashier = await login("cashier");
  const shift = await cashier("openShift", {
    locationId: "shop",
    deviceId: (await cashier("me")).deviceId,
    openingCashPaise: 10000,
  });
  const req = await cashier("requestPayout", {
    shiftId: shift.id,
    reference: "CASH101",
    amountPaise: 501,
    reason,
    payee: "Freight supplier",
  });
  const ok = await admin("reviewPayout", approve, req);
  await assert.rejects(
    cashier("finishPayout", { paid: true, reason, proof: bill.proof }, ok),
    { status: 409 },
  );
  await cashier("finishPayout", { paid: true, reason, proof: "CASHSLIP" }, ok);
  await assert.rejects(
    admin("addCostBill", { ...bill, proof: "cashslip", reference: "DUP101" }),
    { code: "EXPENSE_ALREADY_BOOKED" },
  );
  const cash = async () =>
    (await desk()).sources.find((x) => x.reference === "CASH101");
  const row = await cash();
  assert.equal(row.remainingPaise, 501);
  const targets = (await desk()).purchases.map((p) => ({
    kind: "LANDED",
    target: p.id,
  }));
  const a = await plan(row, "TIED101", targets, "VALUE"),
    b = await plan(row, "TIED102", targets.reverse(), "VALUE");
  const pending = (await desk()).plans.filter((x) =>
    x.reference.startsWith("TIED"),
  );
  const shares = (p) =>
    Object.fromEntries(p.lines.map((x) => [x.target, x.amountPaise]));
  assert.deepEqual(shares(pending[0]), shares(pending[1]));
  const outcomes = await Promise.allSettled([accept(a), accept(b)]);
  assert.equal(outcomes.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(
    outcomes.find((x) => x.status === "rejected").reason.status,
    412,
  );
  assert.equal((await cash()).remainingPaise, 0);
  await accept(await plan(await cash(), "RELEASE101", []));
  assert.equal((await cash()).remainingPaise, 501);
  assert.equal((await desk()).unallocatedPaise, 602);
});
test("Negotiated partial credits retain their variance and fully credited goods keep residual charges", async () => {
  const p = (await desk()).purchases.find((x) => x.sku === "BK555");
  const row = (await desk()).sources.find((x) => x.reference === "CASH101");
  const targets = [{ kind: "LANDED", target: p.id }];
  await accept(await plan(row, "SHIPCHARGE", targets, "VALUE"));
  const isolated = await warehouse("isolateStock", {
    reference: "ISO102",
    skuId: p.sku,
    quantity: 2,
    origin: "LOOSE",
    reason,
  });
  const accepted = await admin(
    "decideInspection",
    { outcome: "RETURN", reason, purchaseReference: "PO101" },
    isolated,
  );
  const sent = await warehouse(
    "dispatchReturn",
    { reference: "SHIP102" },
    accepted,
  );
  const claim = { reference: "CN102", quantity: 1, creditPaise: 6500, reason };
  await controller(
    "reviewChange",
    approve,
    await admin("negotiateCredit", claim, sent),
  );
  const partial = await desk(),
    line = partial.purchases.find((x) => x.id === p.id);
  assert.equal(line.units, 1);
  assert.equal(line.landedPaise, 8001);
  assert.equal(
    partial.plans.find((x) => x.reference === "SHIPCHARGE").lines[0].changed,
    true,
  );
  await controller(
    "reviewChange",
    approve,
    await admin(
      "negotiateCredit",
      { ...claim, creditPaise: 7100, reference: "CN103" },
      { ...sent, version: 4 },
    ),
  );
  const final = await desk(),
    full = final.purchases.find((x) => x.id === p.id);
  assert.equal(full.units, 0);
  assert.equal(full.goodsPaise, 400);
  assert.equal(full.landedPaise, 901);
  assert.equal(final.credits.filter((x) => x.purchase === p.id).length, 2);
  await assert.rejects(
    plan(
      final.sources.find((x) => x.id === row.id),
      "INVALID102",
      targets,
      "UNITS",
    ),
    { code: "NO_RETAINED_GOODS" },
  );
});

test("A linked estimate must be released before an approved correction", async () => {
  const estimate = (await db.query(
    "insert into journal(loc,source,debit,credit,amount,at) values('A','ESTCLOSE','Expense','Accrued',400,'2000-01-01') returning id",
  )).rows[0].id;
  const review = (row) => controller("reviewAccounting", approve, row);
  await review(await admin("requestPeriodClose", {
    reason, reference: "CLOSEEST", ends: "2000-01-02",
  }));
  const correction = await admin("correctExpense", {
    reason, reference: "FIXEST", journalId: estimate, replacementPaise: 0,
  });
  await accept(await plan(await source(), "USEEST", [
    { kind: "DIRECT", target: "A", amountPaise: 600, estimate },
  ]));
  await assert.rejects(review(correction), { code: "RELEASE_COST_PLAN_FIRST" });
  await accept(await plan(await source(), "FREEEST", []));
  await review(correction);
  assert.ok(!(await desk()).estimates.some((x) => x.id === estimate));
});
