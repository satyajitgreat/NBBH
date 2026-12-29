import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import pg from "pg";
import Excel from "exceljs";
import { call } from "../packages/api-client/index.ts";
if (
  process.env.APP_ENV !== "test" ||
  new URL(process.env.DATABASE_URL).pathname !== "/nbbh_test"
)
  throw Error("Test DB only");
const port = Number(process.env.NBBH_BANK_TEST_PORT || 4100);
const base = "http://127.0.0.1:" + port;
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
after(() => db.end());
const login = async (userId) => {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body = {}, r = {}, key = randomUUID()) =>
    call(op, {
      base,
      token,
      body,
      id: r.id,
      version: r.version,
      key,
      query: r.query,
    });
};
const [maker, checker, wh] = await Promise.all(
  ["admin", "controller", "warehouse"].map(login),
);
const header =
  "date_ist,reference,counterparty,direction,amount_paise,currency,invoice";
const prefix = "BANK-" + randomUUID().slice(0, 8).toUpperCase();
const reason =
  "Compared the normalized supplier debit with the approved journal";
const debit = (ref, amount = 19000, publisher = "P1", invoice = "") =>
  "2020-01-02," +
  ref +
  "," +
  publisher +
  ",DEBIT," +
  amount +
  ",INR," +
  invoice;
const payload = (...lines) => ({
  reference: randomUUID(),
  reason,
  csv: [header, ...lines].join("\r\n"),
  checked: true,
});
const find = async (ref) =>
  (await checker("supplierBank")).lines.find(
    (x) => x.reference === ref && x.state !== "VOID",
  );
const review = (e) => ({
  decision: "MATCH",
  entryId: e.id,
  checked: true,
  dateChecked: true,
  reason,
});
const voidLine = {
  decision: "VOID",
  entryId: null,
  checked: true,
  reason: "Incorrect test statement source verified",
};
const advance = async (reference) =>
  maker("supplierEntry", {
    kind: "ADVANCE",
    publisher: "P1",
    reference,
    amountPaise: 19000,
    reason,
  });
const journal = async () =>
  (
    await db.query(
      "select count(*)::int n,coalesce(sum(amount),0) total from journal",
    )
  ).rows[0];
test("A second split invoice does not change a bank match for the first invoice", async () => {
  const skuId = "BK204",
    publisher = "P100";
  const purchaseReference = prefix + "-PO",
    reference = prefix + "-PART";
  const order = await maker("purchase", {
    skuId,
    publisher,
    destination: "shop",
    quantity: 2,
    reference: purchaseReference,
    expectedAt: new Date(Date.now() + 86400000).toISOString(),
  });
  const signed = await checker("signPurchase", {}, order);
  const received = await wh(
    "acceptGoods",
    { quantity: 2, reference: prefix + "-GR" },
    signed,
  );
  const bill = (suffix, po) =>
    maker(
      "splitInvoice",
      {
        reference: prefix + suffix,
        invoiceDate: "2026-12-10",
        lines: [{ skuId, unitPaise: 7000, quantity: 1 }],
      },
      po,
    );
  const first = await bill("-ONE", received);
  const request = {
    kind: "PAYMENT",
    reference,
    purchaseReference,
    amountPaise: 7000,
    reason,
  };
  await assert.rejects(
    maker("supplierEntry", { ...request, expectedInvoice: prefix + "-WRONG" }),
    { code: "INVOICE_LIST_CHANGED" },
  );
  const payment = await maker("supplierEntry", {
    ...request, amountPaise:3000,
    expectedInvoice: prefix + "-ONE",
  });
  const remainder = await maker("supplierEntry", {
    ...request,reference:prefix+"-REST",amountPaise:4000,expectedInvoice:prefix+"-ONE",
  });
  const concurrent = await maker("supplierEntry", {
    ...request,reference:prefix+"-DUP",expectedInvoice:prefix+"-ONE",
  });
  assert.equal(payment.paymentInvoice, prefix + "-ONE");
  assert.equal(payment.documentSource, "PROPOSAL");
  await checker(
    "supplierDecision",
    { approve: true, verified: true, reason },
    payment,
  );
  await maker(
    "importSupplierStatement",
    payload(debit(reference, 3000, publisher, prefix + "-ONE")),
  );
  const get = async () =>
    (await maker("supplierBank", {}, { query: { q: reference } })).lines[0];
  const row = await get();
  assert.equal(row.state, "READY");
  assert.equal(row.version, 1);
  await checker("reviewBankDebit", review(payment), row);
  const matched = await get();
  assert.deepEqual([matched.state, matched.version], ["MATCHED", 2]);
  await assert.rejects(checker("reviewBankDebit", review(payment), matched), {
    code: "STALE_VERSION",
  });
  await bill("-TWO", first);
  await checker("supplierDecision",{approve:true,verified:true,reason},remainder);
  await maker("importSupplierStatement",payload(debit(remainder.reference,4000,publisher,prefix+"-ONE")));
  const rest=await find(remainder.reference);
  assert.equal(rest.state,"READY");
  await checker("reviewBankDebit",review({...remainder,id:remainder.id.toUpperCase()}),{id:rest.id,version:1});
  const beforeDecision=await journal();
  await assert.rejects(checker("supplierDecision",{approve:true,verified:true,reason},concurrent),
    {code:"INVOICE_LIST_CHANGED"});
  assert.deepEqual(await journal(),beforeDecision);
  await checker("supplierDecision",{approve:false,verified:false,reason},concurrent);
  const ledger = await maker("supplierDesk");
  const current = ledger.orders.find((x) => x.reference === purchaseReference);
  assert.equal(current.balancePaise, 7000);
  assert.equal(current.invoice, prefix + "-ONE, " + prefix + "-TWO");
  const after = await get();
  assert.equal(after.state, "MATCHED");
  assert.equal(after.entryInvoice, prefix + "-ONE");
  await assert.rejects(
    db.query(
      "update supplier_payment_documents set invoice='CHANGED' where entry_id=$1",
      [payment.id],
    ),
    /Posted evidence/,
  );
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await (await maker("excel")).arrayBuffer()));
  const rowEvidence = wb
    .getWorksheet("Supplier bank")
    .getSheetValues()
    .find((x) => x?.[2] === reference);
  assert.deepEqual(rowEvidence.slice(16, 18), [prefix + "-ONE", "PROPOSAL"]);
});
test("Statements require admin rights, exact format, positive INR debits and unique references", async () => {
  const ref = prefix + "-BAD";
  const line = debit(ref);
  await assert.rejects(wh("supplierBank"), { status: 403 });
  await assert.rejects(wh("importSupplierStatement", payload(line)), {
    status: 403,
  });
  for (const bad of [
    line.replace("INR", "USD"),
    line.replace("DEBIT", "CREDIT"),
    line.replace("19000", "0"),
    line.replace("19000", "1.9"),
    line.replace("19000", "1000000000001"),
    line.replace("2020-01-02", "2099-12-31"),
    line.replace("2020-01-02", "0000-01-01"),
    line.replace("2020-01-02", "2020-02-31"),
    line + ",extra",
  ]) {
    await assert.rejects(maker("importSupplierStatement", payload(bad)), {
      status: 422,
    });
  }
  await assert.rejects(
    maker("importSupplierStatement", payload(line, debit(ref.toLowerCase()))),
    { code: "DUPLICATE_BANK_REFERENCE" },
  );
  assert.equal(await find(ref), undefined);
  const max=prefix+"-MAX";
  await maker("importSupplierStatement",payload(debit(max,1000000000000)));
  const valid=await find(max);
  assert.equal(valid.amountPaise,1000000000000);
  await checker("reviewBankDebit",voidLine,{id:valid.id,version:1});
});
test("Unapproved or unequal payments cannot match. Void preserves evidence and permits corrected reimport", async () => {
  const ref = prefix + "-CORR";
  const e = await advance(ref);
  await maker("importSupplierStatement", payload(debit(ref, 18000)));
  const row = await find(ref);
  assert.equal(row.state, "PENDING");
  const target = { id: row.id, version: 1 };
  await assert.rejects(checker("reviewBankDebit", review(e), target), {
    code: "BANK_MATCH_REQUIRED",
  });
  await checker(
    "supplierDecision",
    { approve: true, verified: true, reason },
    e,
  );
  const count = await journal();
  assert.equal((await find(ref)).state, "AMOUNT_MISMATCH");
  await assert.rejects(checker("reviewBankDebit", review(e), target), {
    code: "BANK_MATCH_REQUIRED",
  });
  await assert.rejects(maker("reviewBankDebit", voidLine, target), {
    status: 403,
  });
  await checker("reviewBankDebit", voidLine, target);
  for (const [bad, state] of [
    [debit(ref, 19000, "P2"), "PUBLISHER_MISMATCH"],
    [debit(ref, 19000, "P1", "INV"), "INVOICE_MISMATCH"],
  ]) {
    await maker("importSupplierStatement", payload(bad));
    const mismatch = await find(ref);
    assert.equal(mismatch.state, state);
    await checker("reviewBankDebit", voidLine, { id: mismatch.id, version: 1 });
  }
  const key = randomUUID(),
    body = payload(debit(ref));
  const s = await maker("importSupplierStatement", body, {}, key);
  assert.deepEqual(
    (await maker("importSupplierStatement", body, {}, key)).id,
    s.id,
  );
  const good = await find(ref);
  assert.equal(good.state, "READY");
  const line = { id: good.id, version: 1 };
  await assert.rejects(maker("reviewBankDebit", review(e), line), {
    status: 403,
  });
  await assert.rejects(
    checker("reviewBankDebit", { ...review(e), dateChecked: false }, line),
    { code: "CHECK_VALUE_DATE" },
  );
  await assert.rejects(
    checker("reviewBankDebit", { ...review(e), entryId: randomUUID() }, line),
    { code: "BANK_MATCH_REQUIRED" },
  );
  const results = await Promise.allSettled(
    [1, 2].map(() => checker("reviewBankDebit", review(e), line)),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.status, 412);
  assert.equal((await find(ref)).state, "MATCHED");
  assert.deepEqual(await journal(), count);
  const control = (await checker("supplierBank")).control;
  assert.equal(control.invalid, 0);
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from supplier_bank_status where reference=$1 and state='VOID'",
        [ref],
      )
    ).rows[0].n,
    3,
  );
});
test("Concurrent imports cannot double count a bank reference and an invalid batch is atomic", async () => {
  const ref = prefix + "-RACE";
  const results = await Promise.allSettled(
    [1, 2].map(() => maker("importSupplierStatement", payload(debit(ref)))),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    results.find((r) => r.status === "rejected").reason.code,
    "DUPLICATE_BANK_REFERENCE",
  );
  const line = await find(ref);
  assert.equal(line.state, "NO_ENTRY");
  await assert.rejects(
    maker("importSupplierStatement", payload(debit(prefix + "-A"), debit(ref))),
    { code: "DUPLICATE_BANK_REFERENCE" },
  );
  assert.equal(await find(prefix + "-A"), undefined);
  await checker("reviewBankDebit", voidLine, { id: line.id, version: 1 });
});
test("Accounts can find older statements, without changing global totals or dropping original evidence from Excel", async () => {
  const audit = async (query) => checker("supplierBank", {}, { query });
  const before = await audit({});
  await maker(
    "importSupplierStatement",
    payload(
      ...Array.from({ length: 52 }, (_, i) =>
        debit(prefix + "-PAGE-" + String(i).padStart(2, "0")),
      ),
    ),
  );
  const q = prefix.toLowerCase() + "-page-";
  const one = await audit({ q, scope: "open" }),
    two = await audit({ q, scope: "open", page: "2" });
  assert.deepEqual(
    [one.lines.length, one.hasMore, two.lines.length, two.hasMore],
    [50, true, 2, false],
  );
  const rows = [...one.lines, ...two.lines];
  assert.equal(new Set(rows.map((x) => x.id)).size, 52);
  assert.equal((await audit({ q: q + "51" })).lines.length, 1);
  assert.equal((await audit({ q: "%" })).lines.length, 0);
  assert.deepEqual(one.control, two.control);
  for (const query of [
    { page: "0" },
    { paymentsPage: "1.5" },
    { scope: "hidden" },
    { q: "x".repeat(101) },
  ]) {
    await assert.rejects(audit(query), { status: 422 });
  }
  for (const x of rows)
    await checker("reviewBankDebit", voidLine, { id: x.id, version: 1 });
  assert.equal((await audit({ q, scope: "open" })).lines.length, 0);
  assert.equal(
    (await audit({ q: q + "51", scope: "all" })).lines[0].state,
    "VOID",
  );
  const report = await checker("report");
  assert.deepEqual(report.bank, before.control);
  assert(report.supplier.payablePaise >= 0);
  const book = new Excel.Workbook();
  await book.xlsx.load(
    Buffer.from(await (await checker("excel")).arrayBuffer()),
  );
  const evidence = book
    .getWorksheet("Supplier bank")
    .getSheetValues()
    .filter((x) => x?.[2] === prefix + "-CORR");
  assert.equal(evidence.length, 4);
  const settled = evidence.find((x) => x[8] === "MATCHED");
  assert.deepEqual(
    [settled[6], settled[7], settled[13]],
    [190, 190, "controller"],
  );
  assert(book.getWorksheet("Supplier balances"));
  assert(book.getWorksheet("Unmatched payments"));
  await assert.rejects(wh("excel"), { status: 403 });
});
