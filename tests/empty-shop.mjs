import { countedDrawer } from "../scripts/count-fixture.mjs";
// Standalone acceptance test. Start a migrated, unseeded nbbh_test with
// a disposable NBBH_TEST_MFA_KEY. Email is captured in memory.
import { test, after } from "node:test";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { target } from "../database/target.mjs";
import { otp } from "../dist/apps/api/identity.js";
import { call } from "../packages/api-client/index.ts";
import { deliver } from "../scripts/invitation-delivery.mjs";
import { verifyPacked, verifyDispatch } from "./openings.mjs";
assert.equal(process.env.APP_ENV, "test");
assert.match(process.env.NBBH_TEST_MFA_KEY ?? "", /^[a-f0-9]{64}$/);
const db = new pg.Client(target().config);
await db.connect();
after(() => db.end());
const port = process.env.PORT || "4100";
assert.match(port, /^[1-9][0-9]{0,4}$/);
assert.ok(Number(port) <= 65535);
const base = "http://127.0.0.1:" + port;
const session =
  (token) =>
  (op, body = {}, row = {}) =>
    call(op, { base, token, body, id: row.id, version: row.version });
const reason = "Checked the synthetic school register";
const decision = { approve: true, checked: true, reason };
async function enrol(userId, role, locationId, admin) {
  const email = userId + "@example.invalid";
  const id = admin
    ? (await admin("inviteStaff", { userId, email, role, locationId })).id
    : execFileSync(
        process.execPath,
        ["scripts/staff-invites.mjs", "bootstrap", userId, email, locationId],
        { encoding: "utf8" },
      ).trim();
  let invitation;
  await deliver(
    db,
    id,
    { sender: "training@example.invalid", host: "staff.example.invalid" },
    async (m) => {
      assert.deepEqual(m.Destination.ToAddresses, [email]);
      invitation = m.Message.Body.Text.Data.split("#invite=")[1];
      return { MessageId: randomUUID() };
    },
  );
  const password = randomBytes(24).toString("hex");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const seed = Array.from(randomBytes(32), (b) => alphabet[b % 32]).join("");
  const code = (offset) => otp(seed, Math.floor(Date.now() / 30000) + offset);
  // Activation uses the prior step so the next code is fresh for sign-in.
  // Avoid sending the prior code just as its acceptance window closes.
  const untilNextStep = 30000 - Date.now() % 30000;
  if (untilNextStep < 4000)
    await new Promise(resolve => setTimeout(resolve, untilNextStep + 100));
  await call("activate", {
    base,
    body: { invitation, password, seed, otp: code(-1) },
  });
  const login = await call("login", {
    base,
    body: { userId, password, otp: code(0) },
  });
  assert.deepEqual([login.role, login.locations[0]], [role, locationId]);
  return session(login.token);
}

test("Vacant shop to one sealed school set, one paid family collection and zero supplier balance", async () => {
  assert.equal(
    (await db.query("select current_database() db")).rows[0].db,
    "nbbh_test",
  );
  for (const table of [
    "users",
    "publishers",
    "products",
    "events",
    "stock",
    "staff_invites",
    "orders",
    "journal",
  ]) {
    assert.equal(
      (await db.query("select from " + table + " limit 1")).rowCount,
      0,
      table + " must be empty",
    );
  }
  const admin = await enrol("first", "ADMIN", "office");
  const other = await enrol("second", "ADMIN", "office", admin);
  const station = "EAST-5",
    campus = "EAST-CAMPUS",
    destination = "central";
  const request = await admin("proposeSchool", {
    code: station,
    name: "Training School East",
    commissionBps: 500,
    expensePaise: 1000,
    reason,
    checked: true,
  });
  await other("decideSchool", decision, request);
  const dock = await enrol("central", "WAREHOUSE", destination, admin);
  const packing = await enrol("station", "WAREHOUSE", station, admin);
  const receiving = await enrol("campus", "WAREHOUSE", campus, admin);
  const reviewer = await enrol("reviewer", "REVIEWER", station, admin);
  const cashier = await enrol("cashier", "CASHIER", station, admin);
  const packer = await enrol("packer", "PACKER", station, admin);
  const publisher = "SUNRISE",
    skuId = "MAT5",
    invoice = "TRIAL-INV",
    reference = "TRIAL-PO";
  const csv =
    "skuId,title,pricePaise,publisher,publisherName,category,costPaise,barcode\n" +
    "MAT5,Mathematics 5,15000,SUNRISE,Sunrise Training Press,books,9500,008011235001";
  const batch = await admin("stage", { csv });
  const plan = await other("checkImport", {}, batch);
  assert.equal(plan.issueCount, 0);
  await other("publish", { reviewKey: plan.reviewKey }, batch);
  const recipe = await admin("proposeRecipe", {
    eventId: station,
    previous: null,
    academicYear: "2026-27",
    classLabel: "5",
    section: null,
    language2: "Bengali",
    language3: null,
    kind: "BOOKS",
    reason,
    items: [{ skuId, quantity: 1, edition: "2026", optional: false }],
  });
  await other("decideRecipe", { approve: true, reason }, recipe);
  const route = await admin("proposeSchoolRoute", {
    school: station,
    previous: null,
    destinations: [campus],
    checked: true,
    reason,
  });
  await other("decideSchoolRoute", decision, route);
  const family = session((await call("guestSession", { base })).token);
  assert.deepEqual((await family("events")).items, []);
  const expectedAt = new Date(Date.now() + 86400000).toISOString(),
    label = "ES-05-B";
  const bin = await admin(
    "addBin",
    { label, recipeId: recipe.id, sets: 2, due: expectedAt.slice(0, 10) },
    { id: destination },
  );
  const line = { skuId, quantity: 2 };
  const purchase = await admin("purchase", {
    reference,
    destination,
    publisher,
    expectedAt,
    lines: [line],
  });
  const signed = await other("signPurchase", {}, purchase);
  assert.equal(signed.totalCostPaise, 19000);
  const load = await dock(
    "addLoad",
    {
      carrier: "Eastern Carrier",
      mode: "PICKUP",
      lr: "EC-TRIAL",
      cartons: 1,
      eta: expectedAt,
    },
    signed,
  );
  const read = () => dock("dockDesk", {}, { id: destination });
  const desk = await read();
  const carton = desk.cartons.find((c) => c.loadId === load.id).id;
  assert.equal(desk.orders[0].lines[0].barcode, "008011235001");
  await dock(
    "checkCarton",
    { checked: true, lines: [line], exceptions: [] },
    { id: carton, version: signed.version },
  );
  const latest = (await read()).orders.find((p) => p.id === signed.id);
  const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  const bill = await admin(
    "matchInvoice",
    {
      reference: invoice,
      invoiceDate: today,
      lines: [{ ...line, unitPaise: 9500 }],
    },
    latest,
  );
  assert.equal(bill.state, "MATCHED");
  await dock(
    "routeStock",
    { ...line, carton, label, checked: true },
    { id: bin.id, version: 1 },
  );
  const transfer = await dock(
    "sendBin",
    { ...line, reference: "OUT-TRIAL", expectedAt, checked: true, label },
    { id: bin.id, version: 2 },
  );
  await packing(
    "acknowledge",
    { reference: "IN-TRIAL", quantity: 2 },
    { id: transfer.id, version: 1 },
  );
  const bags = await packing("bulkPack", {
    plans: [{ recipeId: recipe.id, quantity: 1 }],
    checked: true,
    reason,
  });
  const bagId = bags.items[0].id;
  await verifyPacked(admin, bagId);
  const { seal } = await verifyDispatch(other, packing, bagId, campus);
  const sent = await packing("sendBag", {
    bagId,
    destination: campus,
    seal,
    reference: "BAG-TRIAL",
    checked: true,
    expectedAt,
  });
  const received = await receiving(
    "receiveBag",
    { seal, bagId, reference: "OK-TRIAL", checked: true },
    sent,
  );
  assert.equal(received.receiver, "campus");
  const school = (await admin("schoolSetup")).schools[0];
  assert.deepEqual(school.receiving, [campus]);
  await admin("eventSwitch", { active: true, reason }, school);
  assert.equal((await family("events")).items[0].id, station);
  const draft = await family("draft", { eventId: station });
  const quote = await family(
    "estimate",
    { recipeId: recipe.id, exclude: [] },
    draft,
  );
  assert.equal(quote.totalPaise, 15000);
  const submitted = await family("submit", { quoteId: quote.quoteId }, quote);
  const verifyQueue = async (operator, expected) => {
    const result = await operator("queue", {}, {id:station});
    assert.equal(result.matched, expected ? 1 : 0);
    assert.equal(result.ready, expected && expected !== "WAIT" ? 1 : 0);
    assert.equal(result.items[0]?.action, expected);
    if (expected) {
      assert.equal(result.items[0].id, submitted.id);
      for (const field of ["proof","secret","claimant","owner"])
        assert.equal(field in result.items[0], false);
    }
  };
  await verifyQueue(reviewer, "CLAIM");
  await verifyQueue(cashier, "WAIT");
  const claimed = await reviewer("claim", {}, submitted);
  await verifyQueue(reviewer, "REVIEW");
  const approved = await reviewer("approve", {}, claimed);
  await verifyQueue(cashier, "WAIT");
  const tender = await family("tender", {}, approved);
  await verifyQueue(cashier, "CASH");
  const shift = await cashier("openShift", {
    locationId: station,
    deviceId: (await cashier("me")).deviceId,
    openingCashPaise: 0,
  });
  const paid = await cashier("cash", { amountPaise: 15000 }, tender);
  await verifyQueue(packer, "PACK");
  const packed = await packer(
    "pack",
    { books: true, notebooks: true, stationery: true },
    paid,
  );
  await verifyQueue(packer, "WAIT");
  const proof = await family("proof", {}, packed);
  await verifyQueue(packer, "RELEASE");
  const closed = await packer(
    "handover",
    { proof: proof.proof, skuIds: [skuId] },
    proof,
  );
  assert.equal(closed.state, "CLOSED");
  await verifyQueue(packer, undefined);
  await cashier(
    "closeShift",
    countedDrawer(15000),
    { id: shift.shiftId, version: 1 },
  );
  const drawer = async () =>
    (await other("cashDesk")).counts.find((row) => row.id === shift.shiftId);
  const closedDrawer = await drawer();
  assert.deepEqual(
    [closedDrawer.status, closedDrawer.expected, closedDrawer.latest],
    ["READY", 15000, 15000],
  );
  await other("signShift", {
    verified: true, proof: "TRAINING-COUNT-150", variancePaise: 0,
    reason: "Compared the counted drawer with the paid family receipt",
  }, closedDrawer);
  assert.equal((await drawer()).status, "SIGNED");
  const payment = await admin("supplierEntry", {
    kind: "PAYMENT",
    reference: "DEMO-190",
    purchaseReference: reference,
    expectedInvoice: invoice,
    amountPaise: 19000,
    reason,
  });
  await other(
    "supplierDecision",
    { approve: true, verified: true, reason },
    payment,
  );
  await admin("importSupplierStatement", {
    reference: "TRAINING-STATEMENT",
    reason,
    checked: true,
    csv:
      "date_ist,reference,counterparty,direction,amount_paise,currency,invoice\n" +
      today +
      ",DEMO-190,SUNRISE,DEBIT,19000,INR," +
      invoice,
  });
  const debit = (await other("supplierBank")).lines[0];
  const match = {
    decision: "MATCH",
    entryId: payment.id,
    checked: true,
    dateChecked: true,
    reason,
  };
  assert.equal(debit.version, 1);
  await assert.rejects(other("reviewBankDebit", match, { id: debit.id }), {
    code: "STALE_VERSION",
  });
  await assert.rejects(other("reviewBankDebit", match, { ...debit, version: 2 }), {
    code: "STALE_VERSION",
  });
  await other("reviewBankDebit", match, debit);
  const matched = (await other("supplierBank")).lines[0];
  assert.deepEqual([matched.id, matched.state, matched.version], [debit.id, "MATCHED", 2]);
  await assert.rejects(other("reviewBankDebit", match, debit), {
    code: "STALE_VERSION",
  });
  // The supplier ledger and the general bank book are reconciled independently.
  const journal = (await admin("bankDesk")).unmatched.find(j => j.reference === "DEMO-190");
  assert.equal(journal.amountPaise, 19000);
  const account = "TRAINING";
  const mapping = await admin("mapBankEntries", {
    account, rail: "BANK", journalIds: [journal.journalId], reason,
  });
  await other("reviewBankMap", { approve: true, reason }, mapping);
  await admin("importBankStatement", {
    account, reference: "TRAINING-BANK",
    rows: [{ date: today, rail: "BANK", direction: "OUT", reference: "DEMO-190", amountPaise: 19000 }],
  });
  const candidate = (await other("bankDesk")).items.find(row => row.reference === "DEMO-190");
  assert.equal(candidate.state, "SUGGESTED");
  await other("reviewBankRow", { approve: true, reason, journalId: journal.journalId }, candidate);
  execFileSync(process.execPath, ["scripts/wait-test-outbox.mjs"]);
  const report = JSON.parse(
    execFileSync(
      process.execPath,
      [
        "scripts/reconcile.mjs",
        "--require-school-clear",
        "--require-dock-clear",
        "--require-bank-match",
      ],
      { encoding: "utf8" },
    ),
  );
  assert.equal(Number(report.unsigned_shifts), 0);
  assert.equal(Number(report.open_investigations), 0);
  assert.equal(Number(report.cash_differences), 0);
  assert.equal(Number(report.open_merchant_statements), 0);
  assert.equal(Number(report.unmatched_bank_entries), 0);
  assert.deepEqual(
    [
      report.ok,
      report.bank_reconciled,
      report.physical.acknowledged,
      report.physical.verified,
    ],
    [true, true, 1, 1],
  );
  const cutover = JSON.parse(
    execFileSync(process.execPath, ["scripts/reconcile.mjs", "--cutover"], {
      encoding: "utf8",
    }),
  );
  assert.deepEqual(cutover.blocked, []);
  assert.equal(cutover.cleared, true);
  assert.equal(
    Number(
      (
        await db.query(
          "select sum(case when credit='Payable' then amount when debit='Payable' then -amount else 0 end) balance from journal",
        )
      ).rows[0].balance,
    ),
    0,
  );
});
