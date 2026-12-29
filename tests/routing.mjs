import { test, after } from "node:test";
import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
import { randomUUID,createHash } from "node:crypto";
import pg from "pg";
import { call } from "../packages/api-client/index.ts";
assert.equal(process.env.APP_ENV, "test");
mkdirSync(".local/test/route-files",{mode:0o700});
function evidenceFile(name){
 const contents="Synthetic routed evidence "+name;
 writeFileSync(".local/test/route-files/"+name,contents,{flag:"wx",mode:0o600});
 return createHash("sha256").update(contents).digest("hex");
}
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
import Excel from "exceljs";

const reason = "Checked signed paper evidence",
  approve = { approve: true, reason },
  days = (n) => new Date(Date.now() + n * 86400000).toISOString();
const stock = () =>
  read("select units,held from stock where sku='BK5' and loc='warehouse'");
const order = {
  channel: "ROUTED",
  stockFrom: "warehouse",
  debtor: "School-A",
  authority: "AGENT59",
  dueDate: days(30).slice(0, 10),
  lines: [{ skuId: "BK5", quantity: 4, unitPaise: 10000, costPaise: 7000 }],
};
const item = async (reference) =>
  (await admin("tradeList")).items.find((x) => x.reference === reference);
test("Routed warehouse reservation, partial handover and release consume only the issued bin", async () => {
  const before = await stock();
  const q = await admin("quoteCredit", {
    ...order,
    reference: "QUOTE59",
    reason,
    expires: days(3),
  });
  const accepted = await admin(
    "acceptCreditQuote",
    { reason, customerOrder: "SCHOOL59" },
    await controller("quoteDecision", approve, q),
  );
  const held = await admin("reserveCredit", { reason }, accepted);
  assert.deepEqual(await stock(), { units: before.units, held: 4 });
  await admin("creditPickExcel", {}, held);
  const sent = await admin(
    "deliverCreditQuote",
    {
      reference: "ROUTE59",
      proof: "POD59",
      lines: [{ skuId: "BK5", quantity: 2 }],
    },
    held,
  );
  await controller("tradeConfirm", {}, { id: sent.invoiceId, version: 1 });
  assert.deepEqual(await stock(), { units: before.units - 2, held: 2 });
  await admin("releaseCredit", { reason }, sent);
  assert.deepEqual(await stock(), { units: before.units - 2, held: 0 });
  assert.equal(
    (
      await read(
        "select credit from journal where source=$1 and debit='COGS'",
        sent.invoiceId,
      )
    ).credit,
    "Inventory",
  );
  assert.equal((await item("ROUTE59")).stock_from, "warehouse");
});
test("Direct routing preserves zero movement and rejects invalid warehouse terms", async () => {
  const before = await stock();
  const body = {
    ...order,
    reference: "DIRECT59",
    proof: "POD-D",
    lines: [{ ...order.lines[0], costPaise: 6000 }],
  };
  await assert.rejects(admin("tradeDraft", body), { code: "CHECK_COST" });
  await assert.rejects(admin("tradeDraft", { ...body, channel: "SCHOOL" }), {
    code: "INVALID_ROUTE",
  });
  const priorPayable=(await admin("report")).supplier.payablePaise;
  const q = await admin("tradeDraft", { ...body, stockFrom: undefined });
  await controller("tradeConfirm", {}, q);
  assert.equal((await admin("report")).supplier.payablePaise,priorPayable+6000*body.lines[0].quantity);
  assert.deepEqual(await stock(), before);
  assert.equal(
    (
      await read(
        "select credit from journal where source=$1 and debit='COGS'",
        q.id,
      )
    ).credit,
    "Payable",
  );
});
const collect = async (kind, amountPaise, reference) =>
  admin(
    "collection",
    { kind, amountPaise, reference, proof: "PROOF59" },
    await item("ROUTE59"),
  );
const reverse = (row, amountPaise, reference) =>
  admin(
    "reverseCollection",
    { amountPaise, reference, reason, proof: "REVERSE59" },
    row,
  );
const identity = {
  ...{
    debtor: "School-A",
    authority: "collector1",
    representative: "Collector-A",
    displayName: "Example Agent",
    expires: "2099-12-31",
    disabled: false,
    reason: "Checked school authorization",
    reference: "ID61",
    issuer: "School office",
    issued: "2025-01-01",
    proof: "LETTER61",
    revision: 0,
    fingerprint: evidenceFile("identity"),
  },
  authority: "AGENT59",
};
const verified = { ...approve, fingerprint: identity.fingerprint };
const signed = { ...approve, fingerprint: evidenceFile("agreement") };
const terms = {
  issuer: "School office",
  issued: "2025-01-01",
  fingerprint: signed.fingerprint,
  ...{
    debtor: "School-A",
    authority: "collector1",
    representative: "Collector-A",
    methods: ["REMIT"],
    publishers: [],
    reference: "REMIT60",
    reason: "Checked authority",
    proof: "PROOF60",
    expires: "2099-12-31",
    revision: 0,
  },
  authority: "AGENT59",
  reference: "SIGNED59",
  methods: ["REMIT", "BANK", "SETOFF"],
  publishers: ["P6", "P7"],
};
test("Agent operations require a reviewed agreement", async () => {
  await assert.rejects(collect("COLLECT", 100, "NOAUTH60"), {
    code: "ACTIVE_AGREEMENT_REQUIRED",
  });
  await assert.rejects(collect("BANK", 100, "UNAPPROVED60"), {
    code: "ACTIVE_AGREEMENT_REQUIRED",
  });
  await assert.rejects(manager("routeAgreements"), { status: 403 });
  await assert.rejects(
    admin("proposeRouteTerms", { ...terms, expires: "2001-01-01" }),
    { code: "EXPIRED_TERMS" },
  );
  await assert.rejects(
    admin("proposeRouteTerms", { ...terms, publishers: ["P6", "P6"] }),
    { code: "CHECK_METHODS" },
  );
  await assert.rejects(admin("proposeRouteTerms", terms), {
    code: "VERIFIED_REPRESENTATIVE_REQUIRED",
  });
  await assert.rejects(admin("checkRepresentative",{...identity,issued:"0000-01-01"}),{status:422});
  await assert.rejects(admin("proposeRouteTerms",{...terms,expires:"0000-01-01"}),{status:422});
  const rep = await admin("checkRepresentative", identity);
  assert.equal((await controller("routeChecks")).items.find(x=>x.id===rep.id).fingerprint,"WITHHELD");
  await assert.rejects(admin("reviewRouteCheck", verified, rep), {
    status: 403,
  });
  await assert.rejects(controller("reviewRouteCheck", signed, rep), {
    code: "DOCUMENT_MISMATCH",
  });
  await controller("reviewRouteCheck", verified, rep);
  await assert.rejects(
    admin("proposeRouteTerms", { ...terms, fingerprint: identity.fingerprint }),
    { code: "DISTINCT_EVIDENCE_REQUIRED" },
  );
  const proposal = await admin("proposeRouteTerms", terms);
  assert.equal((await controller("routeAgreements")).items.find(x=>x.id===proposal.id).fingerprint,"WITHHELD");
  const workbook = new Excel.Workbook();
  await workbook.xlsx.load(Buffer.from(await (await controller("excel")).arrayBuffer()));
  const exported = JSON.stringify(workbook.worksheets.map(sheet=>sheet.getSheetValues()));
  assert.ok(exported.includes("WITHHELD"));
  assert.ok(exported.includes(identity.fingerprint.slice(0,12)));
  assert.ok(!exported.includes(identity.fingerprint) && !exported.includes(terms.fingerprint));
  await assert.rejects(controller("reviewRouteTerms", verified, proposal), {
    code: "DOCUMENT_MISMATCH",
  });
  await assert.rejects(admin("reviewRouteTerms", signed, proposal), {
    status: 403,
  });
  await controller("reviewRouteTerms", signed, proposal);
  assert.equal((await controller("routeAgreements")).items.find(x=>x.id===proposal.id).fingerprint,terms.fingerprint.slice(0,12));
  assert.equal((await admin("routeAgreements")).items[0].state, "ACTIVE");
});
test("Rejected instruments cannot later post", async () => {
  const c = await collect("BANK", 2000, "BAD59");
  await assert.rejects(admin("declineCollection", { reason }, c), {
    status: 403,
  });
  await controller("declineCollection", { reason }, c);
  await assert.rejects(controller("verifyCollection", {}, c), {
    code: "COLLECTION_DECLINED",
  });
  assert.equal((await admin("tradeList")).pending.length, 0);
  await assert.rejects(manager("collectionDesk"), { status: 403 });
});
test("Custody guards, partial remittance and collection reversals, bank return and retry", async () => {
  const post = async (kind, value) => {
    const c = await collect(kind, value, kind + "59");
    await controller("verifyCollection", {}, c);
    return c;
  };
  const cash = await post("COLLECT", 6000),
    remit = await post("REMIT", 5000);
  await assert.rejects(reverse(cash, 3000, "EARLY59"), {
    code: "REVERSE_REMITTANCE_FIRST",
  });
  const r = await reverse(remit, 3000, "RETURN59");
  await assert.rejects(admin("reviewCollectionReversal", approve, r), {
    status: 403,
  });
  const key = randomUUID();
  await controller("reviewCollectionReversal", approve, r, key);
  await controller("reviewCollectionReversal", approve, r, key);
  await assert.rejects(controller("reviewCollectionReversal", approve, r), {
    status: 412,
  });
  await controller(
    "reviewCollectionReversal",
    approve,
    await reverse(cash, 3000, "REFUSE59"),
  );
  const bank = await post("BANK", 2000);
  await assert.rejects(reverse(bank, 2001, "HIGH59"), {
    code: "OVER_REVERSAL",
  });
  await controller(
    "reviewCollectionReversal",
    approve,
    await reverse(bank, 2000, "BOUNCE59"),
  );
  const x = await item("ROUTE59");
  assert.deepEqual(
    [+x.outstanding, +x.custody, +x.remitted],
    [17000, 1000, 2000],
  );
  const row = await read(
    "select direction,reversal_of from bank_book where reference='BOUNCE59'",
  );
  assert.deepEqual(row, { direction: "OUT", reversal_of: "BANK59" });
  assert.equal((await admin("collectionDesk")).changes.length, 3);
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  const find = (sheet, ref) =>
    wb
      .getWorksheet(sheet)
      .getSheetValues()
      .find((r) => r?.includes(ref));
  assert.deepEqual(find("Trade", "ROUTE59").slice(4, 9), [
    200,
    170,
    10,
    20,
    "warehouse",
  ]);
  assert.deepEqual(find("Collection evidence", "BANK59").slice(5, 9), [
    2000,
    0,
    0,
    "REVERSED",
  ]);
  assert.equal(find("Collection reversals", "BOUNCE59")[11], "APPROVED");
});
test("Returned copies go back to their issuing warehouse and damaged copies stay quarantined", async () => {
  const before = await stock();
  const draft = await admin("tradeDraft", {
    ...order,
    reference: "PHYSICAL59",
    proof: "SIGNED59",
  });
  await controller("tradeConfirm", {}, draft);
  const body = {
    reason,
    reference: "INSPECT59",
    proof: "PROOF59",
    lines: [{ skuId: "BK5", quantity: 2, damaged: 1 }],
  };
  await assert.rejects(
    admin("receiveCustomerReturn", body, await item("DIRECT59")),
    { code: "PHYSICAL_INVOICE_REQUIRED" },
  );
  const available = async () => (await admin("customerActions")).eligible
    .find(line => line.invoiceId === draft.id && line.skuId === "BK5")?.units;
  assert.equal(await available(),4);
  const receipt = await admin(
    "receiveCustomerReturn",
    body,
    await item("PHYSICAL59"),
  );
  assert.equal(await available(),undefined);
  const dispute = await admin("disputeRoute",
    { reason, reference:"RETURN-HOLD", proof:"POD-QUESTION" }, await item("PHYSICAL59"));
  const held = await stock();
  await assert.rejects(controller("reviewCustomerAction", approve, receipt),{code:"ROUTE_DISPUTED"});
  await assert.rejects(admin("receiveCustomerReturn", {...body,reference:"ANOTHER-RETURN"}, await item("PHYSICAL59")),
    {code:"ROUTE_DISPUTED"});
  assert.deepEqual(await stock(),held);
  await controller("resolveRoute",{reason,proof:"POD-CONFIRMED"},dispute);
  assert.equal(await available(),undefined);
  await controller("reviewCustomerAction", approve, receipt);
  assert.equal(await available(),2);
  const followup = await admin("disputeRoute",
    {reason,reference:"RESIDUAL-HOLD",proof:"RESIDUAL-REVIEW"},await item("PHYSICAL59"));
  assert.equal(await available(),undefined);
  await controller("resolveRoute",{reason,proof:"RESIDUAL-CONFIRMED"},followup);
  assert.equal(await available(),2);
  assert.equal((await stock()).units, before.units - 3);
  assert.equal(
    (
      await read(
        "select units from stock where sku='BK5' and loc='warehouse#inspection'",
      )
    ).units,
    1,
  );
});
test("exchanging warehouse stock keeps the original authority and never creates a publisher payable", async () => {
  const before = await stock();
  const held = async () => (await read("select units from stock where sku='BK5' and loc='warehouse#inspection'")).units;
  const damaged = await held();
  const receipt = await admin("receiveCustomerReturn", {
    reason, reference: "EX-WH59", proof: "RET-WH59",
    lines: [{ skuId: "BK5", quantity: 1, damaged: 1 }],
    replacement: { reference: "WH-SWAP59", proof: "NEW-WH59", dueDate: order.dueDate,
      lines: [{ skuId: "BK5", quantity: 1, unitPaise: 10000 }] },
  }, await item("PHYSICAL59"));
  await controller("reviewCustomerAction", approve, receipt);
  const replacement = await item("WH-SWAP59");
  assert.equal(replacement.stock_from, "warehouse");
  assert.equal(replacement.authority, order.authority);
  assert.equal((await stock()).units, before.units - 1);
  assert.equal(await held(), damaged + 1);
  assert.deepEqual(await read("select credit,amount from journal where source=$1 and debit='COGS'", replacement.id),
    { credit: "Inventory", amount: "7000" });
  assert.equal(await read("select from route_payables where trade_id=$1", replacement.id), undefined);
});
test("Reviewed cancellation of first purchase line retains the header and closes only live goods", async () => {
  const lines = [
    { skuId: "BK450", quantity: 2 },
    { skuId: "BK555", quantity: 3 },
  ];
  const draft = await admin("purchase", {
    reference: "CANCEL59",
    publisher: "P31",
    destination: "shop",
    expectedAt: days(2),
    lines,
  });
  const signed = await controller("signPurchase", {}, draft);
  const body = {
    reference: "AMEND59",
    reason,
    cancel: false,
    expectedAt: days(3),
    lines: [{ ...lines[0], quantity: 0 }, lines[1]],
  };
  await assert.rejects(
    admin(
      "amendPurchase",
      { ...body, lines: lines.map((x) => ({ ...x, quantity: 0 })) },
      signed,
    ),
    { code: "USE_ORDER_CANCELLATION" },
  );
  const pending = await admin("amendPurchase", body, signed);
  await assert.rejects(admin("reviewChange", approve, pending), {
    status: 403,
  });
  await controller("reviewChange", approve, pending);
  const po = (await admin("stockDesk")).purchases.find(
    (x) => x.id === draft.id,
  );
  assert.equal(po.quantity, 3);
  await assert.rejects(
    admin("amendPurchase", { ...body, reference: "RESTORE59", lines }, po),
    { code: "CANCELLED_LINE" },
  );
  await assert.rejects(
    warehouse("acceptGoods", { reference: "BADGR59", lines: [lines[0]] }, po),
    { code: "UNKNOWN_LINE" },
  );
  const goods = await warehouse(
    "acceptGoods",
    { reference: "GR59", lines: [lines[1]] },
    po,
  );
  const matched = await admin(
    "matchInvoice",
    {
      reference: "BILL59",
      invoiceDate: days(0).slice(0, 10),
      lines: [{ ...lines[1], unitPaise: 7000 }],
    },
    goods,
  );
  assert.equal(matched.state, "MATCHED");
  assert.equal(matched.totalCostPaise, 21000);
});
test("Later line cancellation after receipt preserves split invoicing on the live title", async () => {
  const lines = [
    { skuId: "BK660", quantity: 2 },
    { skuId: "BK765", quantity: 3 },
  ];
  const draft = await admin("purchase", {
    reference: "PART59",
    publisher: "P31",
    destination: "shop",
    expectedAt: days(2),
    lines,
  });
  const signed = await controller("signPurchase", {}, draft);
  const part = await warehouse(
    "acceptGoods",
    { reference: "PARTGR59", lines: [lines[0]] },
    signed,
  );
  const body = {
    reference: "PARTAMD59",
    reason,
    cancel: false,
    expectedAt: days(3),
    lines: [lines[0], { ...lines[1], quantity: 0 }],
  };
  await assert.rejects(
    admin(
      "amendPurchase",
      { ...body, lines: [{ ...lines[0], quantity: 0 }, lines[1]] },
      part,
    ),
    { code: "BELOW_RECEIVED" },
  );
  await controller(
    "reviewChange",
    approve,
    await admin("amendPurchase", body, part),
  );
  const po = (await admin("stockDesk")).purchases.find(
    (x) => x.id === draft.id,
  );
  const bill = (reference) => ({
    reference,
    invoiceDate: days(0).slice(0, 10),
    lines: [{ skuId: lines[0].skuId, quantity: 1, unitPaise: 7000 }],
  });
  const split = await admin("splitInvoice", bill("SPLITA59"), po);
  const last = await admin("splitInvoice", bill("SPLITB59"), split);
  assert.equal(last.state, "MATCHED");
  assert.equal(last.totalCostPaise, 14000);
});
test("Disputes block verification and publisher set-off preserves residual custody", async () => {
  const current = () => item("DIRECT59");
  const report = async (kind, amountPaise, reference, extra = {}) =>
    admin(
      "collection",
      { kind, amountPaise, reference, proof: "AUTH59", ...extra },
      await current(),
    );
  const paid = await report("COLLECT", 35000, "DIRECTCASH59");
  const direct = await current();
  const receipt = {
    debtor: order.debtor, reference: "HELD-RECEIPT", amountPaise: 100,
    allocations: [{invoiceId:direct.id, amountPaise:100}], proof:"UTR-HELD", reason,
  };
  const pending = await admin("customerReceipt",receipt);
  const dispute = await admin(
    "disputeRoute",
    { reason, proof: "LETTER59", reference: "CASE59" },
    await current(),
  );
  await assert.rejects(controller("verifyCollection", {}, paid), {
    code: "ROUTE_DISPUTED",
  });
  await assert.rejects(controller("reviewSettlement",approve,pending),{code:"ROUTE_DISPUTED"});
  await assert.rejects(admin("customerReceipt",{...receipt,reference:"AFTER-HOLD"}),{code:"ROUTE_DISPUTED"});
  await assert.rejects(admin("customerCreditNote",{
    reference:"HELD-NOTE",proof:"ADVICE",reason,lines:[{skuId:"BK5",amountPaise:100}],
  },await current()),{code:"ROUTE_DISPUTED"});
  await controller("reviewSettlement",{approve:false,reason},pending);
  assert.equal((await current()).outstanding,direct.outstanding);
  const resolve = { reason, proof: "VERIFIED59" };
  await assert.rejects(admin("resolveRoute", resolve, dispute), {
    status: 403,
  });
  await controller("resolveRoute", resolve, {...dispute,id:dispute.id.toUpperCase()});
  await assert.rejects(controller("resolveRoute", resolve, dispute), {
    status: 412,
  });
  await controller("verifyCollection", {}, paid);
  const agreement = { publisher: "P6", agreement: "SIGNED59" };
  await assert.rejects(report("SETOFF", 24000, "UNSIGNED59"), {
    code: "DIRECT_AGREEMENT_REQUIRED",
  });
  await assert.rejects(
    report("SETOFF", 24000, "WRONG59", { ...agreement, publisher: "P7" }),
    { code: "CHECK_PUBLISHER" },
  );
  await assert.rejects(report("SETOFF", 24001, "HIGHSET59", agreement), {
    code: "EXCEEDS_ROUTE_PAYABLE",
  });
  const setoff = await report("SETOFF", 24000, "SET59", agreement);
  await controller("verifyCollection", {}, setoff);
  await assert.rejects(report("REMIT", 11001, "TWICE59"), {
    code: "OVER_ALLOCATION",
  });
  const values = async () => {
    const t = await current();
    return [+t.outstanding, +t.custody, +t.remitted, +t.offset_amount];
  };
  assert.deepEqual(await values(), [5000, 11000, 0, 24000]);
  await controller(
    "reviewCollectionReversal",
    approve,
    await reverse(setoff, 4000, "UNDOPUB59"),
  );
  assert.deepEqual(await values(), [5000, 15000, 0, 20000]);
  assert.equal(
    (await admin("collectionDesk")).disputes[0].reviewer,
    "controller",
  );
});
test("One set-off spans two publishers, holds partial reversals and restores only the selected payable", async () => {
  const invoice = await admin("tradeDraft", {
    ...order,
    reference: "MULTI60",
    stockFrom: undefined,
    proof: "POD60",
    lines: ["BK5", "BK6"].map((skuId) => ({
      skuId,
      quantity: 1,
      costPaise: 7000,
      unitPaise: 10000,
    })),
  });
  await controller("tradeConfirm", {}, invoice);
  const report = async (body) =>
    admin("collection", { proof: "SIGNED60", ...body }, await item("MULTI60"));
  await controller(
    "verifyCollection",
    {},
    await report({ kind: "COLLECT", amountPaise: 18000, reference: "AG60" }),
  );
  const parts = (a, b) => [
    { publisher: "P6", amountPaise: a },
    { publisher: "P7", amountPaise: b },
  ];
  const offset = {
    kind: "SETOFF",
    reference: "SPLIT60",
    amountPaise: 11000,
    agreement: "SIGNED59",
    allocations: parts(7000, 4000),
  };
  await assert.rejects(report({ ...offset, allocations: parts(7001, 3999) }), {
    code: "EXCEEDS_ROUTE_PAYABLE",
  });
  await assert.rejects(report({ ...offset, allocations: parts(6999, 4000) }), {
    code: "CHECK_PUBLISHER_TOTAL",
  });
  await assert.rejects(
    report({
      ...offset,
      allocations: offset.allocations.map((p) => ({ ...p, publisher: "P6" })),
    }),
    { code: "CHECK_PUBLISHER_TOTAL" },
  );
  const doc = await report(offset);
  const rival = await report({
    ...offset,
    reference: "RIVAL60",
    amountPaise: 3000,
    allocations: [{ publisher: "P6", amountPaise: 3000 }],
  });
  await controller("verifyCollection", {}, doc);
  await assert.rejects(controller("verifyCollection", {}, rival), {
    code: "EXCEEDS_ROUTE_PAYABLE",
  });
  await controller("declineCollection", { reason }, rival);
  const undo = async (reference, allocations) =>
    admin(
      "reverseCollection",
      { reason, proof: "PROOF60", reference, amountPaise: 3000, allocations },
      (await admin("collectionDesk")).items.find((x) => x.id === doc.id),
    );
  await assert.rejects(undo("MISSING60"), { code: "CHECK_PUBLISHER_TOTAL" });
  const request = await undo("RESTORE60", [
    { publisher: "P7", amountPaise: 3000 },
  ]);
  await assert.rejects(
    undo("OVER60", [{ publisher: "P7", amountPaise: 3000 }]),
    { code: "OVER_PUBLISHER_REVERSAL" },
  );
  await controller("reviewCollectionReversal", approve, request);
  assert.deepEqual(
    (await admin("routeAgreements")).balances
      .filter((x) => x.invoice === "MULTI60")
      .map((x) => [x.publisher, x.remaining]),
    [
      ["P6", 0],
      ["P7", 6000],
    ],
  );
  for (const [code,expected] of [["P6",0],["P7",6000]]) {
    const report = await admin("partyStatement",{}, {query:{kind:"SUPPLIER",code}});
    assert.equal(report.expected,report.closing);
    const lines = report.entries.filter(e=>["MULTI60","SPLIT60","RESTORE60"].includes(e.reference));
    assert.equal(lines.reduce((sum,e)=>sum+e.change,0),expected);
    assert.equal(lines.length,code==="P6"?2:3);
  }
  const exposure = (await admin("routeAgreements")).exposure.find(
    (x) => x.invoice === "MULTI60",
  );
  assert.deepEqual(
    [
      exposure.representative,
      exposure.debt,
      exposure.custody,
      exposure.days,
      exposure.applied,
    ],
    ["Collector-A", 2000, 10000, 0, 8000],
  );
  const { valuation } = await admin("returnInventory");
  const { supplier } = await admin("report");
  assert.equal(valuation.payable, supplier.payablePaise - supplier.creditPaise);
  assert.equal(valuation.payableLedger, valuation.payable);
  const x = await item("MULTI60");
  assert.deepEqual(
    [+x.outstanding, +x.custody, +x.offset_amount],
    [2000, 10000, 8000],
  );
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  assert.equal(
    wb
      .getWorksheet("Routed exposure")
      .getSheetValues()
      .find((r) => r?.includes("MULTI60"))[7],
    10000,
  );
  assert.equal(
    wb
      .getWorksheet("Publisher allocations")
      .getSheetValues()
      .filter((r) => r?.includes("MULTI60"))
      .reduce((sum, r) => sum + r[6], 0),
    8000,
  );
});
const mapping = {
  sku: "BK5",
  publisher: "P7",
  revision: 0,
  reason,
  proof: "BILL61",
  issuer: "Publisher office",
  issued: "2025-01-01",
  fingerprint: evidenceFile("mapping"),
};
const reviewedMapping = { ...approve, fingerprint: mapping.fingerprint };
test("Publisher corrections retain the snapshot, reject a stale approval and protect active settlements", async () => {
  await assert.rejects(manager("routeChecks"), { status: 403 });
  const propose = async (ref, reference) =>
    admin("mapRoutePublisher", {
      ...mapping,
      invoice: (await item(ref)).id,
      reference,
    });
  await assert.rejects(propose("ROUTE59", "BAD61"), {
    code: "CHECK_DIRECT_LINE",
  });
  await assert.rejects(propose("MULTI60", "HELD61"), {
    code: "RESOLVE_OFFSETS_FIRST",
  });
  const d = await admin("tradeDraft", {
    ...order,
    stockFrom: undefined,
    reference: "REMAP61",
    proof: "POD61",
  });
  await controller("tradeConfirm", {}, d);
  const before = await item("REMAP61");
  const change = await propose("REMAP61", "FIX61"),
    stale = await propose("REMAP61", "STALE61");
  assert.equal((await controller("routeChecks")).items.find(x=>x.id===change.id).fingerprint,"WITHHELD");
  await assert.rejects(admin("reviewRouteCheck", reviewedMapping, change), {
    status: 403,
  });
  await assert.rejects(controller("reviewRouteCheck", verified, change), {
    code: "DOCUMENT_MISMATCH",
  });
  await controller("reviewRouteCheck", reviewedMapping, change);
  await assert.rejects(controller("reviewRouteCheck", reviewedMapping, stale), {
    status: 412,
  });
  await controller("reviewRouteCheck", { approve: false, reason }, stale);
  const row = (await admin("routeChecks")).lines.find(
    (l) => l.invoice === d.id,
  );
  assert.deepEqual(
    [row.original, row.publisher, row.revision, row.cost],
    ["P6", "P7", 1, 28000],
  );
  assert.equal((await item("REMAP61")).outstanding, before.outstanding);
  await assert.rejects(
    admin(
      "collection",
      {
        kind: "COLLECT",
        reference: "STALE-INV61",
        amountPaise: 100,
        proof: "PAPER61",
      },
      before,
    ),
    { status: 412 },
  );
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  assert.deepEqual(
    wb
      .getWorksheet("Invoice publisher history")
      .getSheetValues()
      .find((r) => r?.includes("REMAP61"))
      .slice(4, 7),
    ["P6", "P7", 1],
  );
});
test("later publisher corrections preserve the supplier on a historical cutoff", async () => {
  const {statement} = await import("../dist/apps/api/partyStatement.js");
  const {sql} = await import("../dist/apps/api/core.js");
  const ctx = sql(db);
  await db.query("begin");
  try {
    const id = randomUUID(), proposal = randomUUID();
    await db.query(`insert into trade(id,debtor,channel,reference,sku,quantity,invoice,cost,created_by,confirmed_by,at)
      values($1,'School-A','ROUTED','HIST-PO','BK5',1,10000,7000,'admin','controller','2000-01-01')`,[id]);
    await db.query(`insert into trade_lines(trade_id,sku,quantity,unit_paise,cost_paise,supplier_code)
      values($1,'BK5',1,10000,7000,'P6')`,[id]);
    await db.query(`insert into journal(loc,source,debit,credit,amount,at)
      values('trade/School-A',$1,'COGS','Payable',7000,'2000-01-01')`,[id]);
    const report = (code,end) => statement(ctx,{kind:"SUPPLIER",code,end});
    const prior = await report("P6","2000-01-01");
    assert.equal(prior.closing,7000);
    await db.query(`insert into route_checks(id,kind,reference,maker,reason,proof,issuer,issued,fingerprint,debtor,invoice,sku,prior,publisher,revision)
      values($1,'MAPPING','HIST-CORRECTION','admin','Prior bill','Bill','Publisher','2000-01-01',$2,'School-A',$3,'BK5','P6','P7',1)`,
      [proposal,mapping.fingerprint,id]);
    await db.query(`insert into route_findings values($1,'controller',true,'Checked','2000-01-01T18:30:00Z')`,[proposal]);
    assert.deepEqual(await report("P6","2000-01-01"),prior);
    assert.equal((await report("P7","2000-01-01")).closing,0);
    assert.equal((await report("P7","2000-01-02")).closing,7000);
    assert.equal((await report("P6","2000-01-02")).closing,0);
  } finally { await db.query("rollback"); }
});
test("Pending reversal reserves the amount and an approval over the shared ceiling rolls back", async () => {
  const bank = await collect("BANK", 1000, "LIMIT59");
  await controller("verifyCollection", {}, bank);
  const undo = await reverse(bank, 1000, "LIMIT-UNDO59");
  const current = async () =>
    (await admin("collectionDesk")).items.find((x) => x.id === bank.id);
  assert.equal((await current()).available, 0);
  await assert.rejects(reverse(await current(), 1, "EXTRA59"), {
    code: "OVER_REVERSAL",
  });
  const room = await read(
    "select credit_limit-(select sum(outstanding) from exposure where debtor=$1 and confirmed_by is not null) free from debtors where id=$1",
    "School-A",
  );
  const draft = await admin("tradeDraft", {
    ...order,
    stockFrom: undefined,
    reference: "CEILING59",
    proof: "POD59",
    lines: [{ ...order.lines[0], quantity: 1, unitPaise: Number(room.free) }],
  });
  await controller("tradeConfirm", {}, draft);
  await assert.rejects(controller("reviewCollectionReversal", approve, undo), {
    code: "CREDIT_LIMIT",
  });
  assert.equal(
    await read("select id from journal where source=$1", undo.id),
    undefined,
  );
  await controller(
    "reviewCollectionReversal",
    { approve: false, reason },
    undo,
  );
  assert.equal((await current()).available, 1000);
  const replacement = await collect("BANK", 1000, "EXTRAROOM59");
  await controller("verifyCollection", {}, replacement);
  await controller(
    "reviewCollectionReversal",
    approve,
    await reverse(await current(), 1000, "POST59"),
  );
  assert.equal((await current()).state, "REVERSED");
});
test("Revisions block stale verification, restrict payment channels and suspend collection", async () => {
  const propose = (reference, revision, methods) =>
    admin("proposeRouteTerms", {
      ...terms,
      publishers: [],
      reference,
      revision,
      methods,
    });
  const pending = await collect("BANK", 100, "STALE60");
  const first = await propose("BANK60", 1, ["BANK"]),
    other = await propose("STALEAG60", 1, ["REMIT"]);
  await controller("reviewRouteTerms", signed, first);
  await assert.rejects(controller("reviewRouteTerms", signed, other), {
    status: 412,
  });
  await controller("reviewRouteTerms", { reason, approve: false }, other);
  await assert.rejects(controller("verifyCollection", {}, pending), {
    code: "AGREEMENT_CHANGED",
  });
  await controller("declineCollection", { reason }, pending);
  await assert.rejects(collect("COLLECT", 100, "NOPAY60"), {
    code: "METHOD_NOT_ALLOWED",
  });
  await controller("reviewRouteTerms", signed, await propose("STOP60", 2, []));
  await assert.rejects(collect("BANK", 100, "STOPPED60"), {
    code: "METHOD_NOT_ALLOWED",
  });
});
test("Concurrent approvals cannot replace the same authority revision twice", async () => {
  const other = {
    ...terms,
    authority: "SECOND60",
    representative: "Rep-2",
    methods: ["REMIT"],
    publishers: [],
  };
  await controller(
    "reviewRouteCheck",
    verified,
    await admin("checkRepresentative", {
      ...identity,
      authority: other.authority,
      representative: other.representative,
      reference: "ID62",
    }),
  );
  const proposals = await Promise.all(
    ["TERMS60A", "TERMS60B"].map((reference) =>
      admin("proposeRouteTerms", { ...other, reference }),
    ),
  );
  const result = await Promise.allSettled(
    proposals.map((p) => controller("reviewRouteTerms", signed, p)),
  );
  assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    result.find((r) => r.status === "rejected").reason.code,
    "STALE_VERSION",
  );
  await controller(
    "reviewRouteTerms",
    { approve: false, reason },
    proposals[result.findIndex((r) => r.status === "rejected")],
  );
  await assert.rejects(
    admin("proposeRouteTerms", {
      ...other,
      revision: 1,
      reference: "SWAP60",
      representative: "Rep-3",
    }),
    { code: "NEW_AUTHORITY_REQUIRED" },
  );
  const history = (await admin("routeAgreements")).items.filter(
    (x) => x.authority === other.authority,
  );
  assert.deepEqual(history.map((p) => p.state).sort(), ["ACTIVE", "DECLINED"]);
});
test("Disabling the verified identity invalidates current terms and blocks old evidence", async () => {
  const other = {
    ...identity,
    authority: "SECOND60",
    representative: "Rep-2",
    reference: "DISABLE61",
    revision: 1,
    disabled: true,
    fingerprint: evidenceFile("replacement"),
  };
  const check = await admin("checkRepresentative", other);
  await controller(
    "reviewRouteCheck",
    { ...approve, fingerprint: other.fingerprint },
    check,
  );
  const current = (await admin("routeAgreements")).items.find(
    (x) => x.authority === "SECOND60" && x.state !== "DECLINED",
  );
  assert.equal(current.state, "REVALIDATE");
  await assert.rejects(
    admin("proposeRouteTerms", {
      ...terms,
      authority: other.authority,
      representative: other.representative,
      reference: "REUSE61",
      revision: 1,
    }),
    { code: "VERIFIED_REPRESENTATIVE_REQUIRED" },
  );
  assert.equal(
    (await admin("routeChecks")).items.find((x) => x.id === check.id).state,
    "DISABLED",
  );
});
test("one document cannot back concurrent identity and agreement proposals across schools", async () => {
  const fingerprint = evidenceFile("shared-document");
  await db.query("insert into debtors(id,credit_limit,kind) values('School-Race',500000,'SCHOOL')");
  const results = await Promise.allSettled([
    admin("checkRepresentative",{...identity,debtor:"School-Race",reference:"ID-RACE",fingerprint}),
    controller("proposeRouteTerms",{...terms,reference:"TERM-RACE",revision:3,fingerprint}),
  ]);
  assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
  assert.equal(results.find(x=>x.status==="rejected").reason.code,"DISTINCT_EVIDENCE_REQUIRED");
  assert.equal((await read(`select count(*)::int n from (
    select id from route_checks where fingerprint=$1 union all
    select id from route_terms where fingerprint=$1) evidence`,fingerprint)).n,1);
});
test("Renewal requires a fresh agreement review and rejects copied identity credentials", async () => {
  const rep = {
    ...identity,
    authority: "RENEW61",
    representative: "Rep61",
    reference: "NEW61",
    expires: "2090-12-31",
  };
  const term = {
    ...terms,
    authority: rep.authority,
    representative: rep.representative,
    reference: "SIGNED61",
    expires: "2089-12-31",
  };
  await controller(
    "reviewRouteCheck",
    verified,
    await admin("checkRepresentative", rep),
  );
  await assert.rejects(
    admin("proposeRouteTerms", { ...term, expires: "2099-01-01" }),
    { code: "AGREEMENT_OUTLASTS_IDENTITY" },
  );
  const pending = await admin("proposeRouteTerms", term);
  await assert.rejects(
    admin("checkRepresentative", {
      ...rep,
      representative: "ANOTHER",
      revision: 1,
      reference: "SWAP61",
    }),
    { code: "NEW_AUTHORITY_REQUIRED" },
  );
  await controller(
    "reviewRouteCheck",
    verified,
    await admin("checkRepresentative", {
      ...rep,
      revision: 1,
      reference: "NEW62",
    }),
  );
  await assert.rejects(controller("reviewRouteTerms", signed, pending), {
    code: "VERIFIED_REPRESENTATIVE_REQUIRED",
  });
  await controller("reviewRouteTerms", { approve: false, reason }, pending);
  await controller(
    "reviewRouteTerms",
    signed,
    await admin("proposeRouteTerms", { ...term, reference: "FRESH61" }),
  );
  const x = (await admin("routeAgreements")).items.find(
    (x) => x.reference === "FRESH61",
  );
  assert.deepEqual(
    [x.state, x.identity_ref, x.display_name],
    ["ACTIVE", "NEW62", rep.displayName],
  );
});
