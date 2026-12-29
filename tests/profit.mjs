import { test, after } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
assert.equal(process.env.APP_ENV, "test");
const db = new pg.Client(target().config);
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
  return (op, body = {}, row = {}, key = randomUUID(), query) =>
    call(op, {
      base,
      token,
      query,
      body,
      id: row.id,
      version: row.version,
      key,
    });
}
const [admin, controller, manager, warehouse] = await Promise.all(
  ["admin", "controller", "manager", "warehouse"].map(session),
);
import Excel from "exceljs";
const reason = "Bank reconciliation evidence";
const review = (q, approve = true, user = controller) =>
  user("reviewAccounting", { approve, reason }, q);
const deskRow = async (q) =>
  (await admin("accountingDesk")).items.find((x) => x.id === q.id);
const propose = (school, terms, reference = "FEE-" + school) =>
  admin("proposeCommission", {
    school,
    reference,
    reason,
    starts: "2024-01-01",
    ends: "2099-12-31",
    excluded: [],
    ...terms,
  });
async function sell(uid, skuId, quantity = 1) {
  const f = await session(uid),
    m = await f("me");
  const shiftId =
    m.activeShiftId ??
    (
      await f("openShift", {
        deviceId: m.deviceId,
        locationId: m.locations[0],
        openingCashPaise: 0,
      })
    ).shiftId;
  const saleIntentId = randomUUID();
  const q = await f("quote", {
    saleIntentId,
    cartRevision: 1,
    shiftId,
    fulfilmentMode: "IMMEDIATE",
    groups: [
      {
        groupId: "G1",
        items: [skuId]
          .flat()
          .map((s) => ({ skuId: s, quantity, disposition: "HAND_OVER" })),
      },
    ],
  });
  return f(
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
}

const today = (
  await read("select (now() at time zone 'Asia/Kolkata')::date::text d")
).d;
const next = (
  await read("select ((now() at time zone 'Asia/Kolkata')::date+1)::text d")
).d;
const pay = (q, reference, amountPaise) =>
  admin("requestCommissionPayment", {
    agreement: q.id,
    reference,
    amountPaise,
    reason,
  });
const authorize = (p) =>
  controller("reviewCommissionPayment", { approve: true, reason }, p);
const finish = (p, proof, key) =>
  admin("finishCommissionPayment", { paid: !!proof, proof, reason }, p, key);
const report = (query = {}, user = admin) =>
  user("schoolProfit", {}, {}, randomUUID(), query);
test("Prospective agreement replaces percentage with fixed fee once across counters", async () => {
  const old = await propose("A", { bps: 1000, additional: ["D"] });
  await review(old);
  const change = {
    predecessor: old.id,
    starts: today,
    fixedPaise: 10000,
    payee: "School trust",
    additional: ["D"],
  };
  const revision = await propose("A", change, "REV1"),
    competing = await propose("A", change, "REV2");
  await review(revision);
  await assert.rejects(review(competing), { code: "STALE_AGREEMENT" });
  await review(competing, false);
  assert.equal((await deskRow(old)).successor, "REV1");
  await Promise.all([sell("staffA", "BK2"), sell("staffD", "BK3")]);
  const updated = await deskRow(revision);
  assert.equal(updated.commissionPaise, 10000);
  assert.equal(updated.payee, "School trust");
  assert.equal((await deskRow(old)).commissionPaise, 0);
  const doubled = await propose(
    "A",
    { ...change, predecessor: revision.id, starts: next },
    "DOUBLE",
  );
  await assert.rejects(review(doubled), { code: "FIXED_FEE_ALREADY_ACCRUED" });
  const backdated = await propose(
    "A",
    { predecessor: revision.id, additional: ["D"], bps: 200, starts: today },
    "RETRO",
  );
  await assert.rejects(review(backdated), { code: "SALES_ALREADY_POSTED" });
});
test("Competing reservations, independent approval, proof rollback, cancellation and retry", async () => {
  const row = (await admin("accountingDesk")).items.find(
    (q) => q.reference === "REV1",
  );
  const outcomes = await Promise.allSettled([
    pay(row, "FEE001", 7000),
    pay(row, "FEE002", 7000),
  ]);
  assert.equal(outcomes.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(outcomes.find((r) => r.status === "rejected").reason.code, "INSUFFICIENT_COMMISSION");
  const request = outcomes.find((r) => r.status === "fulfilled").value;
  await assert.rejects(
    admin("reviewCommissionPayment", { approve: true, reason }, request),
    { status: 403 },
  );
  const approved = await authorize(request),
    key = randomUUID();
  await assert.rejects(
    controller(
      "finishCommissionPayment",
      { paid: true, reason, proof: "BANK001" },
      approved,
    ),
    { status: 403 },
  );
  await assert.rejects(
    admin("finishCommissionPayment", { paid: true, reason }, approved),
    { status: 422 },
  );
  await finish(approved, "BANK001", key);
  await finish(approved, "BANK001", key);
  const other = await authorize(await pay(row, "FEE003", 3000));
  await assert.rejects(finish(other, "bank001"), { status: 409 });
  await finish(other);
  const updated = await deskRow(row);
  assert.deepEqual(
    [updated.balancePaise, updated.reservedPaise, updated.paidPaise],
    [3000, 0, 7000],
  );
  assert.equal(
    (
      await read(
        "select count(*)::int n from bank_book where reference='BANK001' and amount=7000 and direction='OUT'",
      )
    ).n,
    1,
  );
  await assert.rejects(db.query("delete from commission_results"), { code: "P0001" });
});
test("P07 Geography returns stay with predecessor and expose an overpayment without a second bank posting", async () => {
  const old = await read(
    "insert into accounting_requests(id,reference,maker,reason,ends,school,starts,bps,excluded) values(gen_random_uuid(),'LEGACY-B','admin','Legacy contract','2099-12-31','B','2020-01-01',1000,array['BK4']) returning id,1 version",
  );
  await review(old);
  const sale = await sell("staffB", ["BK2", "BK3", "BK4"]);
  const bill = await admin("addCostBill", {
    reference: "PACKB",
    payee: "Delivery company",
    proof: "VOUCHERB",
    amountPaise: 3000,
    reason,
  });
  const decision = { approve: true, reason };
  await controller("reviewCostBill", decision, bill);
  const source = (await admin("attributionDesk")).sources.find(
    (x) => x.reference === "PACKB",
  );
  await controller(
    "reviewCostPlan",
    decision,
    await admin(
      "proposeCostPlan",
      {
        reference: "B-EXP",
        basis: "MANUAL",
        category: "PACKING",
        reason,
        lines: [{ kind: "DIRECT", amountPaise: 3000, target: "B" }],
      },
      source,
    ),
  );
  const economics = async () => {
    const x = (await report({ location: "B" })).items[0];
    return [x.sales, x.cost, x.direct, x.commission, x.contribution, x.margin];
  };
  assert.deepEqual(await economics(), [100000, 74000, 3000, 8000, 15000, 15]);
  const newer = await propose(
    "B",
    { predecessor: old.id, bps: 500, starts: next, payee: "New school payee" },
    "FUTURE",
  );
  await review(newer);
  const amount = (await deskRow(old)).commissionPaise;
  const initial = await admin("requestCommissionPayment", {
    agreement: old.id,
    amountPaise: amount - 100,
    reference: "B1",
    reason,
    legacyPayee: "Verified B school",
  });
  await assert.rejects(
    admin("requestCommissionPayment", {
      agreement: old.id,
      amountPaise: 100,
      reference: "COMPETE",
      reason,
      legacyPayee: "Other B school",
    }),
    { code: "LEGACY_PAYEE_REVIEW_REQUIRED" },
  );
  const first = await authorize(initial),
    second = await authorize(await pay(old, "B2", 100));
  assert.equal((await deskRow(old)).payee, "Verified B school");
  await finish(first, "BANK002");
  const refund = await (
    await session("staffB")
  )("refund", { invoiceId: sale.invoiceId, skuId: "BK3", quantity: 1, reason });
  await admin("authorize", {}, refund);
  await assert.rejects(finish(second, "BANK003"), {
    code: "INSUFFICIENT_COMMISSION",
  });
  await finish(second);
  assert.equal((await deskRow(old)).balancePaise, -2900);
  assert.deepEqual(await economics(), [70000, 50000, 3000, 5000, 12000, 17.14]);
  assert.equal((await deskRow(newer)).commissionPaise, 0);
});
test("IST period totals tie to all-time economics, fee sources, SKU costs and scoped workbook", async () => {
  await assert.rejects(report({}, manager), { status: 403 });
  for (const q of [{start:"0000-01-01"}, {asOf:"0000-01-01T00:00:00Z"}, {asOf:"2025-01-01T12:00:00+20:00"}])
    await assert.rejects(report(q), {status:422});
  await assert.rejects(report({ start: next, end: today }), { status: 422 });
  const current = await report({ start: today, end: today }),
    prior = await report({ start: next });
  assert.equal(prior.items[0].margin, null);
  const rows = current.items.slice(0, -1),
    total = current.items.at(-1);
  assert.equal(
    total.sales,
    rows.reduce((n, x) => n + x.sales, 0),
  );
  assert.equal(
    total.margin,
    Math.round((total.contribution * 10000) / total.sales) / 100,
  );
  assert.equal(
    current.fees.filter((x) => x.fixed).reduce((n, x) => n + x.delta, 0),
    10000,
  );
  assert.equal(prior.items[0].commission, 0);
  for (const r of (await admin("economics")).items)
    assert.equal(
      rows.find((x) => x.loc === r.loc).contribution,
      r.contribution,
    );
  const filtered = await report({ location: "B" });
  assert.ok(filtered.lines.length > 0);
  assert.equal(
    filtered.entries.find((e) => e.kind === "SALES").channel,
    "COUNTER",
  );
  assert.ok(
    filtered.entries.find((e) => e.kind === "COMMISSION" && e.amount > 0)
      .invoice,
  );
  for (const x of [...filtered.lines, ...filtered.fees, ...filtered.entries])
    assert.equal(x.loc, "B");
  const wb = new Excel.Workbook();
  await wb.xlsx.load(
    Buffer.from(
      await (
        await admin("profitExcel", {}, {}, randomUUID(), { location: "B" })
      ).arrayBuffer(),
    ),
  );
  assert.equal(
    wb.getWorksheet("Fee detail").rowCount,
    filtered.fees.length + 1,
  );
  assert.equal(wb.getWorksheet("Provisional margins").getCell("A2").value, "B");
});
test("P02 full and broken order, one fixed fee, actual expenses and 17.65 percent contribution", async () => {
  const first = await propose("C", { bps: 1000, excluded: ["BK4"] });
  await review(first);
  const fixed = await propose(
    "C",
    {
      predecessor: first.id,
      starts: today,
      fixedPaise: 10000,
      excluded: ["BK4"],
    },
    "FIXED-C",
  );
  await review(fixed);
  await sell("staffC", ["BK2", "BK3", "BK4"]);
  await sell("staffC", ["BK2", "BK4"]);
  const doc = await admin("addCostBill", {
    reference: "PACKC",
    payee: "Delivery company",
    proof: "VOUCHERC",
    amountPaise: 6000,
    reason,
  });
  const decision = { approve: true, reason };
  await controller("reviewCostBill", decision, doc);
  const row = (await admin("attributionDesk")).sources.find(
    (s) => s.reference === "PACKC",
  );
  const plan = await admin(
    "proposeCostPlan",
    {
      reference: "C-EXP",
      basis: "MANUAL",
      category: "PACKING",
      reason,
      lines: [{ kind: "DIRECT", amountPaise: 6000, target: "C" }],
    },
    row,
  );
  await controller("reviewCostPlan", decision, plan);
  const r = (await report({ location: "C", start: today, end: today }))
    .items[0];
  assert.deepEqual(
    [r.sales, r.cost, r.direct, r.commission, r.contribution, r.margin],
    [170000, 124000, 6000, 10000, 30000, 17.65],
  );
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  assert.equal(wb.getWorksheet("Commission transfers").rowCount, 5);
  assert.ok(wb.getWorksheet("Commission balances").rowCount >= 6);
});
test("Historical agreements require independent beneficiary confirmation and prevent a later substitution", async () => {
  const legacy = await read(
    "insert into accounting_requests(id,reference,maker,reason,ends,school,starts,bps) values(gen_random_uuid(),'LEGACY-E','admin','Legacy contract','2099-12-31','E','2020-01-01',500) returning id",
  );
  await db.query(
    "insert into accounting_reviews(request_id,reviewer,approved,reason) values($1,'controller',true,'Legacy approval')",
    [legacy.id],
  );

  await assert.rejects(pay(legacy, "UNKNOWN-E", 100), {
    code: "LEGACY_PAYEE_REVIEW_REQUIRED",
  });
  const bound = (await admin("accountingDesk")).items.find(
    (x) => x.reference === "REV1",
  );
  await assert.rejects(
    admin("requestCommissionPayment", {
      agreement: bound.id,
      reference: "SUBSTITUTE",
      reason,
      amountPaise: 100,
      legacyPayee: "Another payee",
    }),
    { code: "PAYEE_ALREADY_SET" },
  );
});
test("Commission proof routes to a unique outgoing statement match without changing contribution", async () => {
  const before = await report();
  const journalId = (await admin("accountingDesk")).payments.find(
    (x) => x.proof === "BANK001",
  ).journalId;
  const map = await admin("mapBankEntries", {
    account: "Shop",
    rail: "BANK",
    journalIds: [journalId],
    reason,
  });
  await controller("reviewBankMap", { approve: true, reason }, map);
  await admin("importBankStatement", {
    reference: "FEE-BATCH",
    account: "Shop",
    rows: [
      {
        amountPaise: 7000,
        rail: "BANK",
        direction: "OUT",
        reference: "BANK001",
        date: today,
      },
    ],
  });
  const row = async () =>
    (await admin("bankDesk")).items.find((x) => x.reference === "BANK001");
  assert.equal((await row()).state, "SUGGESTED");
  await controller(
    "reviewBankRow",
    { approve: true, reason, journalId },
    await row(),
  );
  assert.equal((await row()).journalId, journalId);
  assert.deepEqual((await report()).items, before.items);
});
test("Future publisher pricing preserves original Geography cost and protected reports", async () => {
  const scope = { location: "B" },
    before = await report(scope);
  const term = await admin("proposePublisherTerm", {
    reference: "GEO-FUTURE",
    reason,
    publisher: "P4",
    sku: "BK3",
    minimum: 1,
    maximum: 100,
    starts: next,
    ends: "2099-12-31",
    fixedPaise: 19000,
  });
  await controller("reviewPublisherTerm", { approve: true, reason }, term);
  const later = await report(scope);
  assert.deepEqual(later.lines, before.lines);
  assert.deepEqual(later.items, before.items);
  const history = later.lines.filter((x) => x.sku === "BK3");
  assert.equal(history.length, 2);
  assert.ok(history.every((x) => x.unitPaise === 24000));
  assert.equal(
    history.reduce((n, x) => n + x.units, 0),
    0,
  );
  await assert.rejects(manager("profitExcel"), { status: 403 });
  await assert.rejects(report({ location: "shop" }), {
    code: "UNKNOWN_SCHOOL",
  });
  const agreement = (await admin("accountingDesk")).items.find(
    (x) => x.reference === "REV1",
  ).id;
  await assert.rejects(
    manager("requestCommissionPayment", {
      agreement,
      reference: "NOACCESS",
      reason,
      amountPaise: 100,
    }),
    { status: 403 },
  );
  const request = await admin("requestCommissionPayment", {
    agreement,
    reference: "REFUSED",
    reason,
    amountPaise: 100,
  });
  await controller(
    "reviewCommissionPayment",
    { approve: false, reason },
    request,
  );
  await assert.rejects(authorize(request), { status: 412 });
  assert.equal((await deskRow({ id: agreement })).reservedPaise, 0);
});
const paid = async (proof) =>
  (await admin("accountingDesk")).payments.find((x) => x.proof === proof);
const amend = (row, reference, kind, amountPaise, proof) =>
  admin(
    "changeCommission",
    { reference, kind, amountPaise, proof, reason },
    { id: row.id, version: row.revision },
  );
const decide = (row, approve = true, key = randomUUID()) =>
  controller("decideCommissionChange", { reason, approve }, row, key);
test("Matched vouchers stay protected. Corrections reverse and replace without duplicating statement candidates", async () => {
  const matched = await paid("BANK001");
  await assert.rejects(amend(matched, "COR1", "CORRECTION", 0), {
    code: "UNDO_BANK_MATCH_FIRST",
  });
  const p = await paid("BANK002");
  const correction = await amend(p, "COR2", "CORRECTION", 7600, "B-REVISED");
  await assert.rejects(amend(p, "COR3", "CORRECTION", 0), { status: 412 });
  await assert.rejects(
    admin("decideCommissionChange", { approve: true, reason }, correction),
    { status: 403 },
  );
  assert.equal(
    await read("select from mapped_book where reference='BANK002'"),
    undefined,
  );
  const key = randomUUID();
  await decide(correction, true, key);
  await decide(correction, true, key);
  const changed = await paid("BANK002");
  assert.deepEqual(
    [
      changed.amountPaise,
      changed.grossPaise,
      changed.activeProof,
      changed.revision,
    ],
    [7900, 7600, "B-REVISED", 4],
  );
  assert.equal((await deskRow({ id: p.agreement })).balancePaise, -2600);
  assert.equal(
    (
      await read(
        "select amount from mapped_book where reference='B-REVISED' and direction='OUT'",
      )
    ).amount,
    "7600",
  );
  assert.equal(
    await read("select from mapped_book where reference='BANK002'"),
    undefined,
  );
  await assert.rejects(amend(p, "COR4", "CORRECTION", 0), { status: 412 });
});
test("Partial bank recoveries are reviewed, capped and isolated from contribution", async () => {
  const p = await paid("BANK002"),
    before = await report({ location: "B" });
  await assert.rejects(amend(p, "OVR", "RECOVERY", 2601, "BANK009"), {
    code: "EXCESS_RECOVERY",
  });
  await assert.rejects(amend(p, "DUPE", "RECOVERY", 100, "bank001"), {
    code: "DUPLICATE_PROOF",
  });
  const proposals = await Promise.allSettled([
    amend(p, "REC1", "RECOVERY", 1600, "REC01"),
    amend(p, "REC2", "RECOVERY", 1600, "REC02"),
  ]);
  assert.equal(proposals.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(proposals.find((x) => x.status === "rejected").reason.status, 412);
  await decide(proposals.find((x) => x.status === "fulfilled").value);
  const partial = await paid("BANK002");
  assert.equal(partial.recoveredPaise, 1600);
  await assert.rejects(amend(partial, "BAD", "CORRECTION", 0), {
    code: "BELOW_RECOVERED_AMOUNT",
  });
  await decide(await amend(partial, "FINAL", "RECOVERY", 1000, "FINAL-BANK"));
  const current = await paid("BANK002");
  assert.equal(current.netPaise, 5000);
  assert.equal((await deskRow({ id: p.agreement })).balancePaise, 0);
  assert.equal(
    (
      await read(
        "select amount from bank_remaining where reference='FINAL-BANK' and direction='IN'",
      )
    ).amount,
    "1000",
  );
  assert.deepEqual((await report({ location: "B" })).items, before.items);
  await assert.rejects(amend(current, "EXTRA", "RECOVERY", 1, "EXTRABANK"), {
    code: "EXCESS_RECOVERY",
  });
  await assert.rejects(db.query("delete from commission_decisions"), { code: "P0001" });
});
test("Declining a void restores the original bank candidate and approval reopens only the original payable", async () => {
  const fixed = (await admin("accountingDesk")).items.find(
    (x) => x.reference === "FIXED-C",
  );
  await finish(await authorize(await pay(fixed, "VOIDME", 1000)), "VOIDPROOF");
  const voucher = await paid("VOIDPROOF");
  await decide(await amend(voucher, "DECLINEVOID", "CORRECTION", 0), false);
  assert.ok(
    await read("select 1 from mapped_book where reference='VOIDPROOF'"),
  );
  await decide(await amend(voucher, "APPROVEVOID", "CORRECTION", 0));
  assert.equal((await deskRow(fixed)).balancePaise, 10000);
  assert.equal((await paid("VOIDPROOF")).activeEntry, null);
  assert.equal(
    await read("select from mapped_book where reference='VOIDPROOF'"),
    undefined,
  );
});
const directory = () => admin("schoolDirectory");
const link = async (
  id,
  reference,
  year,
  schoolCode = "TRUST",
  name = "Central School",
) =>
  admin(
    "linkSchool",
    {
      reference,
      reason,
      ...(year ? { year, schoolCode, name } : { unlink: true }),
    },
    (await directory()).events.find((x) => x.id === id),
  );
const approveLink = (p, approve = true) =>
  controller("decideSchoolLink", { reason, approve }, p);
test("Reviewed school identity and academic year grouping keep unmapped events distinct", async () => {
  await assert.rejects(manager("schoolDirectory"), { status: 403 });
  const a = await link("A", "LINKA", 2025),
    stale = await link("A", "OLDLINK", 2026);
  await assert.rejects(
    admin("decideSchoolLink", { reason, approve: true }, a),
    { status: 403 },
  );
  await approveLink(a);
  await assert.rejects(approveLink(stale), { status: 412 });
  await approveLink(stale, false);
  await assert.rejects(link("B", "MISMATCH", 2026, "TRUST", "Other School"), {
    code: "SCHOOL_NAME_CONFLICT",
  });
  await approveLink(await link("B", "LINKB", 2026));
  await approveLink(await link("C", "LINKC", 2026));
  const all = await report({ schoolCode: "trust" });
  assert.deepEqual(
    all.years.map((x) => x.events),
    [["A"], ["B", "C"]],
  );
  assert.equal(all.years[1].contribution, 42000);
  assert.equal(all.years[1].margin, 17.5);
  const year = await report({ schoolCode: "TRUST", year: "2026" });
  assert.equal(year.items.at(-1).sales, 240000);
  assert.ok(year.lines.every((x) => ["B", "C"].includes(x.loc)));
  assert.ok((await report()).unlinked.includes("D"));
  await assert.rejects(report({ location: "A", year: "2026" }), {
    code: "NO_SCHOOL_MAPPING",
  });
  await approveLink(await link("C", "RELINKC", 2027));
  assert.equal((await report({ year: "2026" })).items.at(-1).sales, 70000);
  await approveLink(await link("C", "UNLINKC"));
  assert.ok((await report()).unlinked.includes("C"));
  assert.equal(
    (await directory()).links.filter((x) => x.state === "SUPERSEDED").length,
    2,
  );
  const workbook = new Excel.Workbook();
  await workbook.xlsx.load(
    Buffer.from(
      await (
        await admin("profitExcel", {}, {}, randomUUID(), {
          schoolCode: "TRUST",
        })
      ).arrayBuffer(),
    ),
  );
  assert.equal(workbook.getWorksheet("Academic years").rowCount, 3);
  assert.equal(workbook.getWorksheet("Event mapping").rowCount, 3);
});
test("Admin workbook retains corrected voucher and superseded school link history", async () => {
  const book = new Excel.Workbook();
  await book.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  assert.equal(book.getWorksheet("School link history").rowCount, 7);
  assert.equal(book.getWorksheet("Commission corrections").rowCount, 6);
  const transfers = book.getWorksheet("Commission transfers");
  assert.equal(transfers.getCell("V1").value, "Current journal");
  const paidB = transfers
    .getRows(2, transfers.rowCount - 1)
    .find((row) => row.getCell(16).value === "BANK002");
  assert.deepEqual(paidB.values.slice(18, 22), [7600, 2600, 5000, "B-REVISED"]);
});
test("Corrections retain verified receipts, reject a payout below funds already recovered and allow a proof correction", async () => {
  const voucher = await paid("BANK002");
  await assert.rejects(
    amend(voucher, "BADTOTAL", "CORRECTION", 2599, "CORRECTED"),
    { code: "BELOW_RECOVERED_AMOUNT" },
  );
  await decide(
    await amend(voucher, "REPROOF", "CORRECTION", 7600, "UPDATED-BANK"),
  );
  const after = await paid("BANK002");
  assert.deepEqual(
    [after.netPaise, after.recoveredPaise, after.activeProof],
    [5000, 2600, "UPDATED-BANK"],
  );
  assert.equal(
    await read("select from bank_remaining where reference='B-REVISED'"),
    undefined,
  );
  assert.equal(
    (
      await read(
        "select amount from bank_remaining where reference='UPDATED-BANK'",
      )
    ).amount,
    "7600",
  );
  assert.equal(
    (
      await read(
        "select amount from bank_remaining where reference='FINAL-BANK'",
      )
    ).amount,
    "1000",
  );
});
const fixReceipt = async (reference, recovery, amountPaise, proof) => {
  const p = await paid("BANK002");
  return admin(
    "changeCommission",
    { reference, recovery, kind: "RECEIPT", amountPaise, proof, reason },
    { id: p.id, version: p.revision },
  );
};
test("Recovery receipt correction, retry, partial amount, proof replacement and void preserve the payout", async () => {
  const r = (await admin("accountingDesk")).recoveries.find(
    (x) => x.proof === "FINAL-BANK",
  );
  await assert.rejects(fixReceipt("TOO-HIGH", r.id, 1001, "FINAL-BANK"), {
    code: "INSUFFICIENT_COMMISSION",
  });
  await assert.rejects(fixReceipt("DUPPROOF", r.id, 950, "BANK001"), {
    code: "DUPLICATE_PROOF",
  });
  const p = await fixReceipt("REC-FIX", r.id, 900, "FINAL-BANK");
  await assert.rejects(
    admin("decideCommissionChange", { approve: true, reason }, p),
    { status: 403 },
  );
  assert.equal(
    await read("select from bank_remaining where reference='FINAL-BANK'"),
    undefined,
  );
  const key = randomUUID();
  await decide(p, true, key);
  await decide(p, true, key);
  assert.equal((await paid("BANK002")).recoveredPaise, 2500);
  assert.equal(
    (
      await read(
        "select amount from bank_remaining where reference='FINAL-BANK'",
      )
    ).amount,
    "900",
  );
  await decide(await fixReceipt("REPROOF-R", r.id, 1000, "REC-FIXED"));
  await decide(await fixReceipt("VOID-R", r.id, 0), false);
  assert.equal((await paid("BANK002")).recoveredPaise, 2600);
  await decide(await fixReceipt("VOID-R2", r.id, 0));
  assert.equal((await paid("BANK002")).recoveredPaise, 1600);
  await assert.rejects(fixReceipt("VOID-R3", r.id, 0), {
    code: "INVALID_RECOVERY",
  });
  await decide(
    await amend(
      await paid("BANK002"),
      "R-RESTORED",
      "RECOVERY",
      1000,
      "NEW-RECEIPT",
    ),
  );
  assert.equal((await paid("BANK002")).netPaise, 5000);
});
test("Corrected bank debit and separate recovery credits match exactly once", async () => {
  const p = await paid("BANK002");
  const recovery = (await admin("accountingDesk")).recoveries.filter(
    (x) => x.payment === p.id && x.journalId,
  );
  assert.equal(recovery.length, 2);
  const movements = [
    {
      proof: p.activeProof,
      journalId: p.activeEntry,
      amountPaise: p.grossPaise,
      direction: "OUT",
    },
    ...recovery.map((x) => ({
      proof: x.proof,
      journalId: x.journalId,
      amountPaise: x.amountPaise,
      direction: "IN",
    })),
  ];
  const route = await admin("mapBankEntries", {
    account: "Shop",
    rail: "BANK",
    reason,
    journalIds: movements.map((x) => x.journalId),
  });
  await controller("reviewBankMap", { reason, approve: true }, route);
  await admin("importBankStatement", {
    account: "Shop",
    reference: "CORRECTED-BANK",
    rows: movements.map((x) => ({
      reference: x.proof,
      date: today,
      rail: "BANK",
      direction: x.direction,
      amountPaise: x.amountPaise,
    })),
  });
  for (const x of movements) {
    const row = (await admin("bankDesk")).items.find(
      (r) => r.reference === x.proof,
    );
    assert.equal(row.state, "SUGGESTED");
    await controller(
      "reviewBankRow",
      { approve: true, reason, journalId: x.journalId },
      row,
    );
    assert.equal(
      (
        await read(
          "select available from bank_remaining where id=$1",
          x.journalId,
        )
      ).available,
      "0",
    );
  }
  await assert.rejects(fixReceipt("BLOCKED", recovery[0].id, 0), {
    code: "UNDO_BANK_MATCH_FIRST",
  });
  await assert.rejects(amend(p, "REPEAT", "CORRECTION", 7600, "REPEAT-UTR"), {
    code: "UNDO_BANK_MATCH_FIRST",
  });
  assert.equal((await deskRow({ id: p.agreement })).balancePaise, 0);
});
const tradeDesk = () => admin("tradeSchools");
const proposeTrade = async (reference, invoice, event, unlink = false) => {
  const data = await tradeDesk(),
    a = data.accounts.find((x) => x.id === "School-A"),
    row = invoice ? data.invoices.find((x) => x.id === invoice) : a;
  const d = (await directory()).events.find((x) => x.id === event);
  return admin("proposeTradeLink", {
    reference,
    reason,
    debtor: a.id,
    accountVersion: a.version,
    revision: row.version,
    invoice,
    event,
    eventVersion: d?.version,
    schoolCode: unlink ? undefined : "TRUST",
    unlink,
  });
};
const approveTrade = (p, approve = true) =>
  controller("reviewTradeLink", { reason, approve }, p);
test("Explicit account plus routed invoice links attribute V09 once and keep debt and custody separate", async () => {
  const before = await report({ location: "B" }),
    moves = await read("select count(*) from moves");
  const draft = await admin("tradeDraft", {
    channel: "ROUTED",
    reference: "V09ROUTE",
    debtor: "School-A",
    skuId: "BK2",
    quantity: 1000,
    unitPaise: 37500,
    costPaise: 32500,
    dueDate: "2027-03-20",
    proof: "delivery1",
    authority: "collector1",
  });
  await controller("reviewRouteCheck",{approve:true,reason,fingerprint:"a".repeat(64)},await admin("checkRepresentative",{debtor:"School-A",authority:"collector1",representative:"Collector-A",displayName:"Example Agent",expires:"2099-12-31",disabled:false,reason:"Checked school authorization",reference:"ID61",issuer:"School office",issued:"2025-01-01",proof:"LETTER61",revision:0,fingerprint:"a".repeat(64)}));
  await controller("reviewRouteTerms",{approve:true,reason,fingerprint:"b".repeat(64)},await admin("proposeRouteTerms",{issuer:"School office",issued:"2025-01-01",fingerprint:"b".repeat(64),debtor:"School-A",authority:"collector1",representative:"Collector-A",methods:["REMIT"],publishers:[],reference:"REMIT60",reason:"Checked authority",proof:"PROOF60",expires:"2099-12-31",revision:0}));
  let x = await controller("tradeConfirm", {}, draft);
  for (const [kind, amountPaise] of [
    ["COLLECT", 20000000],
    ["REMIT", 15000000],
  ]) {
    const req = await admin(
      "collection",
      { kind, amountPaise, reference: kind + "-ROUTE", proof: "proof1" },
      x,
    );
    x = await controller("verifyCollection", {}, req);
  }
  await assert.rejects(manager("tradeSchools"), { status: 403 });
  await assert.rejects(
    admin("proposeTradeLink", {
      reference: "WHOLE",
      reason,
      debtor: "Bookseller-A",
      schoolCode: "TRUST",
      revision: 1,
      accountVersion: 1,
    }),
    { code: "SCHOOL_ACCOUNT_REQUIRED" },
  );
  const account = await proposeTrade("ACC-A");
  await assert.rejects(
    admin("reviewTradeLink", { reason, approve: true }, account),
    { status: 403 },
  );
  assert.equal((await approveTrade({...account,id:account.id.toUpperCase()})).id,account.id);
  assert.deepEqual((await report({ location: "B" })).items, before.items);
  const assign = await proposeTrade("ASSIGN-B", draft.id, "B"),
    stale = await proposeTrade("COMPETE", draft.id, "A");
  await approveTrade(assign);
  await assert.rejects(approveTrade(stale), { status: 412 });
  await approveTrade(stale, false);
  await assert.rejects(
    proposeTrade("UNLINK-ACCOUNT", undefined, undefined, true),
    { code: "UNLINK_INVOICES_FIRST" },
  );
  await assert.rejects(link("B", "REMAP-B", 2027), {
    code: "UNLINK_INVOICES_FIRST",
  });
  const linked = await report({ location: "B" }),
    row = (await tradeDesk()).invoices.find((r) => r.id === draft.id);
  assert.deepEqual(
    [
      row.invoicePaise,
      row.collectedPaise,
      row.remittedPaise,
      row.outstandingPaise,
      row.custodyPaise,
    ],
    [37500000, 20000000, 15000000, 17500000, 5000000],
  );
  assert.equal(
    linked.items[0].contribution - before.items[0].contribution,
    5000000,
  );
  assert.equal(linked.items[0].commission, before.items[0].commission);
  assert.equal(linked.entries.filter((x) => x.channel === "ROUTED").length, 2);
  assert.equal(linked.lines.find((x) => x.invoice === "V09ROUTE").units, 1000);
  assert.deepEqual(await read("select count(*) from moves"), moves);
  await approveTrade(await proposeTrade("DETACH", draft.id, undefined, true));
  assert.deepEqual((await report({ location: "B" })).items, before.items);
  await approveTrade(await proposeTrade("REASSIGN", draft.id, "B"));
});
test("Direct school invoice, credit, reversal and receipt of physical stock reconcile to the event", async () => {
  const scope = { location: "A" },
    before = (await report(scope)).items[0];
  const draft = await admin("tradeDraft", {
    channel: "SCHOOL",
    reference: "DIRECT28",
    debtor: "School-A",
    proof: "POD",
    authority: "NONE",
    dueDate: today,
    lines: [{ skuId: "BK1", quantity: 2, unitPaise: 9000, costPaise: 7000 }],
  });
  const sale = await controller("tradeConfirm", {}, draft);
  await approveTrade(await proposeTrade("DIRECT-A", sale.id, "A"));
  const current = async () => (await report(scope)).items[0];
  assert.equal((await current()).sales - before.sales, 18000);
  const note = await admin(
    "customerCreditNote",
    {
      reference: "DISC28",
      proof: "ADJ28",
      reason,
      lines: [{ skuId: "BK1", amountPaise: 500 }],
    },
    sale,
  );
  await controller("reviewSettlement", { reason, approve: true }, note);
  const noteTime = await stamp();
  assert.equal((await current()).sales - before.sales, 17500);
  const doc = (await admin("settlementDesk")).items.find(
    (x) => x.id === note.id,
  );
  const undo = await admin(
    "requestSettlementReversal",
    { reference: "UNDO28", proof: "EVIDENCE28", reason },
    doc,
  );
  await controller("reviewCustomerAction", { reason, approve: true }, undo);
  assert.equal((await current()).sales - before.sales, 18000);
  const row = (await admin("tradeList")).items.find((x) => x.id === sale.id);
  const ret = await admin(
    "receiveCustomerReturn",
    {
      reference: "BACK28",
      proof: "RETURN28",
      reason,
      lines: [{ skuId: "BK1", quantity: 1, damaged: 0 }],
    },
    row,
  );
  await controller("reviewCustomerAction", { reason, approve: true }, ret);
  const frozenNote = new Excel.Workbook();
  await frozenNote.xlsx.load(
    await (
      await admin("profitExcel", {}, {}, randomUUID(), {
        location: "A",
        asOf: noteTime,
      })
    ).arrayBuffer(),
  );
  assert.equal(
    frozenNote.getWorksheet("School supplies").getCell("N2").value,
    17500,
  );
  const net = await current();
  assert.deepEqual(
    [
      net.sales - before.sales,
      net.cost - before.cost,
      net.contribution - before.contribution,
    ],
    [9000, 7000, 2000],
  );
  assert.equal(
    (await admin("economics")).items.find((x) => x.loc === "A").contribution,
    net.contribution,
  );
});
test("Trade workbook scopes collections, exposure, credits and source lines to the selected school event", async () => {
  const book = new Excel.Workbook();
  await book.xlsx.load(
    Buffer.from(
      await (
        await admin("profitExcel", {}, {}, randomUUID(), {
          location: "B",
          year: "2026",
          schoolCode: "TRUST",
        })
      ).arrayBuffer(),
    ),
  );
  const supplies = book.getWorksheet("School supplies");
  assert.equal(supplies.rowCount, 2);
  assert.equal(supplies.getCell("C2").value, "V09ROUTE");
  assert.deepEqual(
    supplies.getRow(2).values.slice(11, 15),
    [20000000, 15000000, 5000000, 17500000],
  );
  assert.equal(book.getWorksheet("Verified collections").rowCount, 3);
  const lines = (await report({ location: "A" })).lines.filter(
    (x) => x.invoice === "DIRECT28",
  );
  assert.equal(
    lines.reduce((n, x) => n + x.units * x.unitPaise, 0),
    7000,
  );
  const exportBook = new Excel.Workbook();
  await exportBook.xlsx.load(
    Buffer.from(await (await admin("excel")).arrayBuffer()),
  );
  assert.equal(exportBook.getWorksheet("School trade exposure").rowCount, 3);
  assert.equal(exportBook.getWorksheet("Recovery receipts").rowCount, 4);
  const assignments = exportBook.getWorksheet("School trade links");
  assert.equal(assignments.rowCount, 7);
  assert.equal(assignments.getSheetValues().find(row => row?.[1] === "ASSIGN-B")[14], 2026);
  const r = (await admin("accountingDesk")).recoveries.find(
    (x) => x.proof === "NEW-RECEIPT",
  );
  await assert.rejects(fixReceipt("MATCHED-R", r.id, 0), {
    code: "UNDO_BANK_MATCH_FIRST",
  });
});
test("Changing an event year invalidates a pending trade reassignment without changing historical debt", async () => {
  const d = await tradeDesk(),
    r = d.invoices.find((x) => x.reference === "V09ROUTE");
  await approveLink(await link("D", "YEAR-D", 2026));
  const pending = await proposeTrade("R-TO-D", r.id, "D");
  await approveLink(await link("D", "NEW-YEAR-D", 2027));
  await assert.rejects(approveTrade(pending), { code: "STALE_SCHOOL_LINK" });
  await approveTrade(pending, false);
  await assert.rejects(approveTrade(pending), { status: 412 });
  await approveLink(await link("D", "UNLINK-D"));
  const prior = (await tradeDesk()).history.find(x => x.reference === "R-TO-D");
  assert.equal(prior.eventYear, 2026);
  assert.equal(prior.eventVersion, 2);
  const live = (await tradeDesk()).invoices.find((x) => x.id === r.id);
  assert.deepEqual(
    [live.event, live.custodyPaise, live.outstandingPaise],
    ["B", 5000000, 17500000],
  );
  await assert.rejects(db.query("delete from trade_link_reviews"), { code: "P0001" });
});
test("Unconfirmed sales cannot be linked and an unrelated school cannot receive the account’s sales", async () => {
  await approveLink(
    await link("E", "OTHER-E", 2026, "ELSEWHERE", "Other School"),
  );
  const account = (await tradeDesk()).accounts.find((x) => x.id === "School-A");
  const invoice = (await tradeDesk()).invoices.find(
    (x) => x.reference === "DIRECT28",
  );
  const e = (await directory()).events.find((x) => x.id === "E");
  const body = {
    reference: "WRONG-EVENT",
    debtor: account.id,
    invoice: invoice.id,
    event: e.id,
    eventVersion: e.version,
    schoolCode: e.code,
    reason,
    accountVersion: account.version,
    revision: invoice.version,
  };
  await assert.rejects(admin("proposeTradeLink", body), {
    code: "ACCOUNT_SCHOOL_MISMATCH",
  });
  const draft = await admin("tradeDraft", {
    channel: "ROUTED",
    reference: "PENDING-R",
    debtor: "School-A",
    skuId: "BK2",
    quantity: 1,
    unitPaise: 37500,
    costPaise: 32500,
    dueDate: today,
    proof: "delivery",
    authority: "NONE",
  });
  await assert.rejects(
    admin("proposeTradeLink", { ...body, invoice: draft.id }),
    { code: "CONFIRMED_INVOICE_REQUIRED" },
  );
  assert.equal((await report({ schoolCode: e.code })).items.at(-1).sales, 0);
  await approveLink(await link("E", "REMOVE-E"));
});
const snapshot = async (query) => {
  const { requestId, serverTime, ...values } = await report(query);
  return values;
};
const decideCost = (q, approve = true, user = controller) =>
  user("reviewSaleCost", { approve, reason }, q);
const stamp = async () =>
  (await read(`select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as stamp`)).stamp;
test("Matched supplier charges adjust sales once and historical reports retain the approved basis", async () => {
  const lines = [{ skuId: "BK2", quantity: 2 }];
  const draft = await admin("purchase", {
    reference: "COSTPO",
    destination: "shop",
    publisher: "P3",
    lines,
    expectedAt: new Date(Date.now() + 86400000).toISOString(),
  });
  const received = await warehouse(
    "acceptGoods",
    { reference: "COSTGR", lines },
    await controller("signPurchase", {}, draft),
  );
  await admin(
    "matchInvoice",
    {
      reference: "COSTINV",
      invoiceDate: "2026-12-05",
      lines: [{ ...lines[0], unitPaise: 35000 }],
    },
    received,
  );
  const desk = await admin("saleCosts"),
    sale = desk.lines.find((x) => x.loc === "A" && x.sku === "BK2"),
    purchase = desk.purchases.find((x) => x.sku === "BK2").id;
  const body = {
    reference: "SCLINK",
    reason,
    source: sale.source,
    line: sale.id,
    purchase,
  };
  await assert.rejects(manager("requestSaleCost", body), { status: 403 });
  const q = await admin("requestSaleCost", body);
  await assert.rejects(decideCost(q, true, admin), {
    code: "INDEPENDENT_REVIEW",
  });
  const asOf = await stamp();
  const before = await snapshot({ location: "A", asOf });
  await decideCost(q);
  await assert.rejects(decideCost(q), { code: "STALE_VERSION" });
  const bill = await admin("addCostBill", {
    reference: "SCBILL",
    payee: "Delivery company",
    proof: "SCVCH",
    amountPaise: 1001,
    reason,
  });
  await controller("reviewCostBill", { approve: true, reason }, bill);
  const row = (await admin("attributionDesk")).sources.find(
    (x) => x.reference === "SCBILL",
  );
  const plan = await admin(
    "proposeCostPlan",
    {
      reference: "SCPLAN",
      basis: "VALUE",
      category: "FREIGHT",
      reason,
      lines: [{ kind: "LANDED", target: purchase }],
    },
    row,
  );
  await controller("reviewCostPlan", { approve: true, reason }, plan);
  const current = await snapshot({ location: "A" });
  assert.equal(current.variances[0].delta, 501);
  assert.equal(current.items[0].cost, before.items[0].cost + 501);
  assert.deepEqual(await snapshot({ location: "A", asOf }), before);
  const frozen = await stamp();
  const unlink = await admin("requestSaleCost", {
    ...body,
    reference: "UNLINK1",
    purchase: undefined,
  });
  await decideCost(unlink);
  assert.deepEqual((await snapshot({ location: "A" })).variances, []);
  assert.deepEqual(await snapshot({ location: "A", asOf: frozen }), current);
  await decideCost(
    await admin("requestSaleCost", { ...body, reference: "RELINK1" }),
  );
  const creditCutoff = await stamp(),
    linked = await snapshot({ location: "A" });
  const damage = await warehouse("isolateStock", {
    reference: "SCDAMAGE",
    skuId: "BK2",
    quantity: 1,
    origin: "LOOSE",
    reason,
  });
  const allowed = await admin(
    "decideInspection",
    { outcome: "RETURN", purchaseReference: "COSTPO", reason },
    damage,
  );
  const sent = await warehouse(
    "dispatchReturn",
    { reference: "SCDISPATCH" },
    allowed,
  );
  await controller(
    "verifyCredit",
    { reference: "SCCREDIT", creditPaise: 35000, quantity: 1, reason },
    sent,
  );
  const revised = await snapshot({ location: "A" });
  assert.equal(revised.variances[0].delta, 1001);
  assert.equal(revised.items[0].cost - linked.items[0].cost, 500);
  assert.equal(
    revised.entries.find((x) => x.category === "CREDIT:SCCREDIT").amount,
    500,
  );
  assert.deepEqual(
    (
      await db.query(
        "select change::int amount from supplier_adjustments order by id",
      )
    ).rows.map((x) => x.amount),
    [501, -501, 501, 500],
  );
  await assert.rejects(db.query("delete from supplier_adjustments"), { code: "P0001" });
  assert.deepEqual(
    await snapshot({ location: "A", asOf: creditCutoff }),
    linked,
  );
  const second = desk.lines.find((x) => x.loc === "B" && x.sku === "BK2");
  await assert.rejects(
    admin("requestSaleCost", {
      ...body,
      reference: "OVERLINK",
      source: second.source,
      line: second.id,
    }),
    { code: "INSUFFICIENT_RETAINED_UNITS" },
  );
  const wb = new Excel.Workbook();
  await wb.xlsx.load(
    await (
      await admin("profitExcel", {}, {}, randomUUID(), {
        location: "A",
        asOf: frozen,
      })
    ).arrayBuffer(),
  );
  assert.equal(wb.getWorksheet("Cost adjustments").getCell("J2").value, 501);
  assert.equal(wb.getWorksheet("Supplier basis").getCell("L2").value, 501);
  assert.equal(wb.getWorksheet("School supplies").getCell("N2").value, 9000);
  await assert.rejects(report({ asOf: "2099-01-01T00:00:00Z" }), {
    code: "FUTURE_CUTOFF",
  });
});
test("Missing and short journal costs require review, reject duplicates and preserve earlier totals", async () => {
  for (const start of [0, 40000]) {
    const source = await historicalSale(db, "lines");
    if (start)
      await read(
        "insert into journal(loc,source,debit,credit,amount) values('A',$1,'COGS','Inventory',$2)",
        source,
        start,
      );
    const asOf = await stamp(),
      before = await snapshot({ location: "A", asOf });
    const propose = (reference) =>
      admin("requestSaleCost", {
        source,
        reference: reference + start,
        reason,
      });
    const a = await propose("REPAIR"),
      b = await propose("SECOND");
    await assert.rejects(decideCost(a, true, admin), {
      code: "INDEPENDENT_REVIEW",
    });
    await decideCost({...a,id:a.id.toUpperCase()});
    assert.ok(await read("select id from journal where source=$1","REPAIR:"+a.id));
    await assert.rejects(decideCost(b), { code: "NO_COST_GAP" });
    await decideCost(b, false);
    assert.equal(
      (await snapshot({ location: "A" })).items[0].cost,
      before.items[0].cost + 39000 - start,
    );
    assert.deepEqual(await snapshot({ location: "A", asOf }), before);
    assert.ok(
      !(await admin("saleCosts")).gaps.some((g) => g.source === source),
    );
  }
});
import { historicalSale } from "./legacy-cost-fixture.mjs";
test("Fully missing legacy costs need verified quantities, positive SKU evidence and separate journal approval", async () => {
  const invoice = await historicalSale(db, true);
  const proposal = (cost, reference) =>
    admin("allocateLegacyCost", {
      invoice,
      reference,
      reason,
      lines: [
        { sku: "BK3", cost },
        { sku: "BK4", cost: 15000 },
      ],
    });
  await assert.rejects(proposal(0, "ZERO-HISTORY"), {
    code: "COST_TOTAL_MISMATCH",
  });
  const q = await proposal(24000, "LEGACY-LINES");
  await controller("reviewLegacyCost", { approve: true, reason }, q);
  const gaps = (await admin("saleCosts")).gaps;
  assert.equal(gaps.find((x) => x.source === invoice).expected, 39000);
  await decideCost(
    await admin("requestSaleCost", {
      reference: "LEGACY-FIX",
      reason,
      source: invoice,
    }),
  );
  assert.equal(
    (await admin("saleCosts")).gaps.filter((x) => x.source === invoice).length,
    0,
  );
});
test("Supplier link approval checks for changed freight and returns unwind the same paise", async () => {
  const lines = [{ skuId: "BK3", quantity: 1 }];
  const draft = await admin("purchase", {
    reference: "RETPUR",
    destination: "shop",
    publisher: "P4",
    lines,
    expectedAt: new Date(Date.now() + 86400000).toISOString(),
  });
  const accepted = await warehouse(
    "acceptGoods",
    { reference: "RETGR", lines },
    await controller("signPurchase", {}, draft),
  );
  await admin(
    "matchInvoice",
    {
      reference: "RETBILL",
      invoiceDate: "2026-12-05",
      lines: [{ ...lines[0], unitPaise: 24000 }],
    },
    accepted,
  );
  const desk = await admin("saleCosts"),
    sale = desk.lines.find((x) => x.loc === "B" && x.sku === "BK3"),
    purchase = desk.purchases.find((x) => x.sku === "BK3").id;
  const propose = (reference) =>
    admin("requestSaleCost", {
      reference,
      reason,
      source: sale.source,
      line: sale.id,
      purchase,
    });
  const stale = await propose("RETPENDING");
  const bill = await admin("addCostBill", {
    reference: "RETFEE",
    payee: "Freight agency",
    proof: "RETRECEIPT",
    amountPaise: 251,
    reason,
  });
  await controller("reviewCostBill", { approve: true, reason }, bill);
  const row = (await admin("attributionDesk")).sources.find(
    (x) => x.reference === "RETFEE",
  );
  const plan = await admin(
    "proposeCostPlan",
    {
      reference: "RETFREIGHT",
      basis: "VALUE",
      category: "FREIGHT",
      reason,
      lines: [{ kind: "LANDED", target: purchase }],
    },
    row,
  );
  await controller("reviewCostPlan", { approve: true, reason }, plan);
  await assert.rejects(decideCost(stale), { code: "STALE_VERSION" });
  await decideCost(stale, false);
  const before = await snapshot({ location: "B" });
  await decideCost(await propose("RETURNLINK"));
  const after = await snapshot({ location: "B" });
  assert.deepEqual(
    after.variances.map((x) => x.delta).sort((a, b) => a - b),
    [-251, 251],
  );
  assert.deepEqual(after.items, before.items);
  assert.deepEqual(
    after.entries
      .filter((x) => x.kind === "BASIS")
      .map((x) => x.amount)
      .sort((a, b) => a - b),
    [-251, 251],
  );
});
test("A later return reverses the recorded allocation without consuming another purchase unit", async () => {
  await db.query("begin");
  try {
    const line = await read(
      "select h.* from supplier_links s join cost_history h on h.id=s.line where s.reference='RELINK1'",
    );
    const source = randomUUID();
    await read(
      "insert into cost_history(invoice,source,sku,units,unit_cost,basis,original) values($1,$2,$3,-1,$4,'RETURN',$5)",
      line.invoice,
      source,
      line.sku,
      line.unit_cost,
      line.id,
    );
    const reversal = await read(
      "select change::int delta,used::int units,reference from supplier_adjustments where reason=$1",
      "RETURN:" + source,
    );
    assert.deepEqual(reversal, {
      delta: -1001,
      units: 1,
      reference: "RELINK1",
    });
    assert.equal(
      (await read("select sum(change)::int net from supplier_adjustments")).net,
      0,
    );
  } finally {
    await db.query("rollback");
  }
});
test("Partial archive evidence remains provisional until matching movements support all quantities", async () => {
  const invoice = await historicalSale(db, "partial");
  const unallocated = async () =>
    (await admin("costDesk")).unallocated.find((x) => x.invoice === invoice);
  const first = await unallocated();
  assert.equal(first.missing, 1);
  assert.equal(first.partial, true);
  assert.deepEqual(first.lines, [{ sku: "BK3", units: 1 }]);
  const offer = (reference, sku, cost) =>
    admin("allocateLegacyCost", {
      reference,
      reason,
      invoice,
      source: invoice,
      lines: [{ sku, cost }],
    });
  await assert.rejects(offer("NO-MOVE", "BK4", 15000), {
    code: "COST_LINES_REQUIRED",
  });
  const pending = await offer("PART-A", "BK3", 24000);
  await controller("reviewLegacyCost", { reason, approve: true }, pending);
  await assert.rejects(
    admin("requestSaleCost", {
      reason,
      source: invoice,
      reference: "TOO-SOON",
    }),
    { code: "NO_COST_GAP" },
  );
  const asOf = await stamp();
  assert.ok(
    (await report({ location: "A", completeness: "REVIEW" })).entries.some(
      (x) => x.source === invoice,
    ),
  );
  await read(
    "with moved as(update stock set units=units-1 where loc='A' and sku='BK4' returning sku) insert into moves(loc,sku,units,held,source) select 'A',sku,-1,0,$1 from moved",
    invoice,
  );
  assert.deepEqual((await unallocated()).lines, [{ sku: "BK4", units: 1 }]);
  const last = await offer("PART-B", "BK4", 15000);
  await controller("reviewLegacyCost", { reason, approve: true }, last);
  await decideCost(
    await admin("requestSaleCost", {
      reason,
      source: invoice,
      reference: "PART-FIX",
    }),
  );
  assert.ok(
    (await report({ asOf, completeness: "REVIEW" })).entries.some(
      (x) => x.source === invoice,
    ),
  );
  assert.ok(
    !(await report({ completeness: "REVIEW" })).entries.some(
      (x) => x.source === invoice,
    ),
  );
});
test("Split sourcing conserves quantities and cost, including a return spanning both purchases", async () => {
  const order = await sell("staffD", "BK4", 3);
  const other = {
    publisher: "P6",
    sku: "BK4",
    minimum: 2,
    maximum: 2,
    starts: "2020-01-01",
    ends: "2099-12-31",
    fixedPaise: 15000,
    reason,
  };
  await assert.rejects(
    admin("proposePublisherTerm", { ...other, reference: "BADALT" }),
    { code: "WRONG_PUBLISHER" },
  );
  const alt = await admin("proposePublisherTerm", {
    ...other,
    reference: "SPALT",
    alternate: true,
  });
  const tryOther = (quantity) =>
    admin("purchase", {
      reference: "SPINVALID",
      destination: "shop",
      publisher: "P6",
      lines: [{ skuId: "BK4", quantity }],
      expectedAt: new Date(Date.now() + 86400000).toISOString(),
    });
  await assert.rejects(tryOther(2), { code: "CHECK_TERMS" });
  await assert.rejects(
    admin("reviewPublisherTerm", { approve: true, reason }, alt),
    { status: 403 },
  );
  await controller("reviewPublisherTerm", { approve: true, reason }, alt);
  await assert.rejects(tryOther(3), { code: "CHECK_TERMS" });
  const purchases = [];
  for (const n of [1, 2]) {
    const lines = [{ skuId: "BK4", quantity: 2 }];
    const draft = await admin("purchase", {
      reference: "SPPO" + n,
      destination: "shop",
      publisher: n === 1 ? "P5" : "P6",
      lines,
      expectedAt: new Date(Date.now() + 86400000).toISOString(),
    });
    const signed = await controller("signPurchase", {}, draft);
    if (n === 2)
      await assert.rejects(
        admin(
          "amendPurchase",
          {
            reason,
            reference: "SPBYPASS",
            cancel: false,
            expectedAt: new Date(Date.now() + 172800000).toISOString(),
            lines: [{ skuId: "BK4", quantity: 3 }],
          },
          signed,
        ),
        { code: "ALTERNATE_QUANTITY_LIMIT" },
      );
    const received = await warehouse(
      "acceptGoods",
      { reference: "SPGR" + n, lines },
      signed,
    );
    await admin(
      "matchInvoice",
      {
        reference: "SPINV" + n,
        invoiceDate: "2026-12-05",
        lines: [{ ...lines[0], unitPaise: 15000 }],
      },
      received,
    );
    const p = (await admin("saleCosts")).purchases.find(
      (x) => x.reference === "SPPO" + n,
    );
    assert.equal(p.publisher, n === 1 ? "P5" : "P6");
    purchases.push(p.id);
    const bill = await admin("addCostBill", {
      reference: "SPFEE" + n,
      payee: "Freight agency",
      proof: "SPEVID" + n,
      amountPaise: 100 * n,
      reason,
    });
    await controller("reviewCostBill", { approve: true, reason }, bill);
    const row = (await admin("attributionDesk")).sources.find(
      (x) => x.reference === "SPFEE" + n,
    );
    const plan = await admin(
      "proposeCostPlan",
      {
        reference: "SPALLOC" + n,
        basis: "VALUE",
        category: "FREIGHT",
        reason,
        lines: [{ kind: "LANDED", target: p.id }],
      },
      row,
    );
    await controller("reviewCostPlan", { approve: true, reason }, plan);
  }
  const sale = (await admin("saleCosts")).lines.find(
    (x) => x.source === order.invoiceId && x.sku === "BK4",
  );
  const submit = (reference, parts) =>
    admin("requestSaleCost", {
      reference,
      source: sale.source,
      line: sale.id,
      parts,
      reason,
    });
  const [a, b] = purchases;
  const parts = [
    { purchase: a, units: 1 },
    { purchase: b, units: 2 },
  ];
  await assert.rejects(submit("SPBAD", [parts[0], { purchase: a, units: 2 }]), {
    code: "SPLIT_QUANTITIES",
  });
  await assert.rejects(
    submit("SPSHORT", [parts[0], { purchase: b, units: 1 }]),
    { code: "SPLIT_QUANTITIES" },
  );
  const pending = await submit("SPGOOD", parts);
  await assert.rejects(decideCost(pending, true, admin), {
    code: "INDEPENDENT_REVIEW",
  });
  await decideCost(pending);
  const result = await report({ location: "D" });
  assert.equal(
    result.variances
      .filter((x) => x.reference === "SPGOOD")
      .reduce((t, x) => t + x.delta, 0),
    250,
  );
  await db.query("begin");
  try {
    const src = randomUUID();
    await read(
      "insert into cost_history(invoice,source,sku,units,unit_cost,basis,original) values($1,$2,'BK4',-2,15000,'RETURN',$3)",
      order.invoiceId,
      src,
      sale.id,
    );
    assert.equal(
      (
        await read(
          "select sum(change)::int total from supplier_adjustments where reason=$1",
          "RETURN:" + src,
        )
      ).total,
      -150,
    );
  } finally {
    await db.query("rollback");
  }
  const initial = await stamp();
  await decideCost(
    await submit("SPREVERSE", [
      { purchase: b, units: 1 },
      { purchase: a, units: 2 },
    ]),
  );
  assert.equal(
    (await report({ location: "D" })).variances.reduce(
      (n, x) => n + x.delta,
      0,
    ),
    200,
  );
  assert.deepEqual(
    (await report({ location: "D", asOf: initial })).variances,
    result.variances,
  );
});
test("Channel and cost evidence filters partition totals, supporting records and Excel", async () => {
  const full = await report();
  for (const [field, values] of [
    ["channel", ["COMMON", "SCHOOL", "ROUTED", "RETAIL"]],
    ["completeness", ["COMPLETE", "REVIEW"]],
  ]) {
    const slices = await Promise.all(values.map((v) => report({ [field]: v })));
    assert.equal(
      slices.reduce((n, x) => n + x.entries.length, 0),
      full.entries.length,
    );
    for (const k of ["sales", "cost", "gross", "contribution", "afterShared"])
      assert.equal(
        slices.reduce((n, x) => n + x.items.at(-1)[k], 0),
        full.items.at(-1)[k],
      );
  }
  const q = { channel: "ROUTED", completeness: "COMPLETE" };
  const r = await report(q);
  assert.equal(r.items.at(-1).sales, 37500000);
  assert.equal(r.unassignedPaise, 0);
  assert.ok(r.entries.every((x) => x.channel === "ROUTED" && x.complete));
  assert.ok(r.lines.every((x) => x.basis === "ROUTED"));
  assert.equal(r.fees.length + r.variances.length, 0);
  const wb = new Excel.Workbook();
  await wb.xlsx.load(
    await (await admin("profitExcel", {}, {}, randomUUID(), q)).arrayBuffer(),
  );
  assert.equal(wb.getWorksheet("School supplies").rowCount, 2);
  assert.equal(wb.getWorksheet("Cost adjustments").rowCount, 1);
  assert.equal(
    wb.getWorksheet("Journal detail").rowCount,
    r.entries.length + 1,
  );
  await assert.rejects(report({ channel: "INVALID" }), { status: 422 });
});

test("School supply exposure counts carried advances only between application and reversal", async () => {
  const post = async (rows) => {
    const batch = await admin("proposeBatch", { reference: randomUUID(), reason, rows });
    const { fingerprint } = (await controller("controlDesk")).batches.find(r => r.id === batch.id);
    await controller("reviewBatch", { fingerprint, approve: true, reason }, batch);
  };
  const balance = async (asOf) => {
    const book = new Excel.Workbook();
    const file = await admin("profitExcel", {}, {}, randomUUID(), asOf ? {asOf} : {});
    await book.xlsx.load(await file.arrayBuffer());
    return book.getWorksheet("School supplies").getSheetValues().find(row => row?.[3] === "DIRECT28")[14];
  };
  const before = await balance(), prior = await stamp();
  await post([
    { kind:"CUSTOMER_ADVANCE", reference:"DEPOSIT28", location:"shop", code:"School-A", amountPaise:1000 },
    { kind:"APPLY_INVOICE", reference:"APPLY28", advance:"DEPOSIT28", item:"DIRECT28", amountPaise:1000 },
  ]);
  const applied = await stamp();
  assert.equal(await balance(), before - 1000);
  await post([{ kind:"VOID_ADVANCE", reference:"VOID28", item:"APPLY28", amountPaise:1000 }]);
  assert.equal(await balance(), before);
  assert.equal(await balance(prior), before);
  assert.equal(await balance(applied), before - 1000);
});
