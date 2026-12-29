import { test, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import Excel from "exceljs";
import {spawnSync} from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { call } from "../packages/api-client/index.ts";
import { verifyPacked } from "./openings.mjs";
assert.equal(process.env.APP_ENV, "test");
import { target } from "../database/target.mjs";
const db = new pg.Client(target().config);
await db.connect();
after(() => db.end());
const users = JSON.parse(readFileSync(".local/test/users.json")),
  base = "http://127.0.0.1:4100";
async function login(userId) {
  const { token } = await call(userId ? "login" : "guestSession", {
    base,
    body: userId ? { userId, password: users[userId] } : {},
  });
  return (op, body = {}, row = {}, key) =>
    call(op, { base, token, body, id: row.id, version: row.version, key, query: row.query });
}
async function localizedPDF(actor,op,row,lang,expected){
  const doc=await actor(op,{}, {...row,query:{lang}});
  assert.equal(doc.type,"application/pdf");
  const input=Buffer.from(await doc.arrayBuffer());
  assert.ok(input.includes(Buffer.from(lang==="hi"?"NotoSansDevanagari":"NotoSansBengali")));
  const extract=spawnSync("pdftotext",["-","-"],{input,encoding:"utf8"});
  assert.equal(extract.status,0);
  const text=extract.stdout.replace(/\s+/g," ");
  assert.ok(text.includes(expected),op+" "+lang+" missing label");
  assert.ok(!text.includes("undefined")&&!text.includes("NaN")&&!text.includes("�"));
  return text;
}
async function checkReport(order, refund, sales) {
  const report = await admin("familyReport", {}, {id:"A",query:{order:order.id}});
  assert.deepEqual(report.checks.filter(c=>c.status==="Review"), []);
  assert.equal(report.ledger.refunded ?? 0, refund);
  assert.equal(report.ledger.sales, sales);
  assert.equal(report.ledger.advances, order.totalPaise - refund - sales);
  assert.ok(report.items.every(i=>i.held===0 && i.out+i.refunded===i.quantity));
  if(refund){
    const list=async scope=>(await admin("familyRegister",{}, {id:"A", query:{scope,q:order.id}})).rows;
    assert.equal((await list("open")).length,0);
    assert.equal((await list("refunded"))[0].id,order.id);
    assert.ok(report.history.some(e=>e.op==="payGuestRefund"));
  }
}
const guest = await login(),
  review = await login("reviewer"),
  packer = await login("packer"),
  cash = await login("school"),
  wh = await login("bags"),
  admin = await login("admin");
const { deviceId } = await cash("me");
const shift = await cash("openShift", {
  deviceId,
  locationId: "A",
  openingCashPaise: 0,
});
const recipeId = "A-5-Hindi",
  reason = "Customer cannot collect outstanding items";
const bagIds = ["SET-A", "SET-B"];
const pack = { books: true, stationery: true, notebooks: true };
async function claim(combined, guestSession = guest) {
  const draft = await guestSession("draft", { eventId: "A" });
  const quote = await guestSession(
    "estimate",
    {
      recipeId,
      exclude: [],
      ...(combined ? { siblings: [{ recipeId, exclude: [] }] } : {}),
    },
    draft,
  );
  if (combined) {
    assert.equal(quote.childGroups.length, 2);
    assert.equal(quote.totalPaise, 2 * quote.childGroups[0].totalPaise);
    assert.ok(quote.items.every((i) => i.quantity === 2));
  }
  return review(
    "claim",
    {},
    await guestSession("submit", { quoteId: quote.quoteId }, quote),
  );
}
async function fund(c, body = {}, family = guest) {
  const ready = await family("tender", {}, await review("approve", body, c));
  return cash("cash", { amountPaise: ready.totalPaise }, ready);
}
async function publicModes(mode) {
  for (const op of ["counterMode", "schoolMode"])
    assert.equal((await call(op, { base })).mode, mode);
}
test("desk permissions, public modes and reviewer cancellation", async () => {
  await publicModes("OPEN");
  for (const op of ["sealCounts", "returnPolicies", "aliases", "staffAccess"]) {
    await assert.rejects(cash(op), { status: 403 });
    const { items } = await admin(op);
    assert.ok(Array.isArray(items));
    if (op === "staffAccess") {
      // The access desk lists invitations, not seeded login accounts.
      assert.deepEqual(items, []);
    }
  }
  const pending = await claim(false, await login());
  await assert.rejects(cash("reject", { reason }, pending), { status: 403 });
  const key = randomUUID();
  const cancelled = await review("reject", { reason }, pending, key);
  assert.equal(cancelled.state, "CANCELLED");
  assert.equal(cancelled.id, pending.id);
  const replay = await review("reject", { reason }, pending, key);
  assert.equal(replay.version, cancelled.version);
  assert.equal(replay.state, "CANCELLED");
  const attempts=await db.query("select outcome from audit where op='reject' and ref=$1 and outcome<>'DENIED' order by id",[pending.id]);
  assert.deepEqual(attempts.rows.map(x=>x.outcome),["OK","REPLAY"]);
  const replayReport=await admin("familyReport",{}, {id:"A",query:{order:pending.id}});
  assert.equal(replayReport.history.filter(x=>x.op==="reject").length,1);
  await assert.rejects(review("approve", {}, cancelled), { status: 409 });
});
test("combined school quote requires both inspected seals, exact scans and one handover", async () => {
  for (const bagId of bagIds) {
    await wh("seal", { bagId, recipeId });
    await verifyPacked(admin, bagId);
  }
  const c = await claim(true);
  await assert.rejects(
    review("approve", { bagIds: [bagIds[0], bagIds[0]] }, c),
    { code: "BAG_COUNT" },
  );
  const approved = await review("approve", { bagIds }, {...c,id:c.id.toUpperCase()});
  const ready = await guest("tender", {}, approved);
  const paid = await cash("cash", {amountPaise:ready.totalPaise}, {...ready,id:ready.id.toUpperCase()});
  const outsider=await login();
  await assert.rejects(outsider("guestReceipt",{},paid),{status:404});
  await assert.rejects(guest("stationReceipt",{},paid),{status:403});
  for(const [who,op] of [[guest,"guestReceipt"],[cash,"stationReceipt"],[admin,"stationReceipt"]]){
    const pdf=await who(op,{},paid);
    assert.equal(pdf.type,"application/pdf");
    assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),"%PDF-");
  }
  for(const [lang,label] of [["hi","नकद"],["bn","নগদ"]]){
    for(const [actor,op] of [[guest,"guestReceipt"],[cash,"stationReceipt"]]){
      const printed=await localizedPDF(actor,op,paid,lang,label);
      assert.ok(printed.includes(paid.receiptId));
      assert.ok(printed.includes("INR "+(paid.totalPaise/100).toFixed(2)));
    }
  }
  await assert.rejects(guest("guestReceipt",{},{...paid,query:{lang:"invalid"}}),{status:422});
  const controller = await login("controller");
  const change = async (actor,action) => actor("changeGate", {action,reason,evidence:randomUUID(),...(action==="ACCEPT"?{reconciled:true}:{})},await admin("gateStatus"));
  await change(admin,"STOP");
  await publicModes("HOLD");
  const pausedVisitor=await login();
  assert.equal((await pausedVisitor("guestLogout")).signedOut,true);
  await assert.rejects(pausedVisitor("draft",{eventId:"A"}),{status:401});
  await assert.rejects(packer("pack",pack,paid),{code:"SERVICE_PAUSED"});
  await change(admin,"REQUEST_PICKUP");
  await change(controller,"ACCEPT");
  await publicModes("PICKUP_ONLY");
  await assert.rejects(guest("draft",{eventId:"A"}),{code:"SERVICE_PAUSED"});
  const packed = await packer("pack", pack, paid);
  const o = await guest("proof", {}, {...packed,id:packed.id.toUpperCase()});
  const body = { skuIds: o.items.map((i) => i.skuId), proof: o.proof, bagIds };
  const ticket = await packer("inspectFamilyPickup", { proof: o.proof });
  assert.equal(ticket.id, o.id);
  assert.equal(ticket.version, o.version);
  for (const bagId of bagIds) assert(!JSON.stringify(ticket).includes(bagId));
  await assert.rejects(
    packer("handover", { ...body, bagIds: [...bagIds].reverse() }, o),
    { code: "SCAN_ALL_SEALS" },
  );
  const done = await packer("handover", body, {...o,id:o.id.toUpperCase()});
  assert.equal(done.state, "CLOSED");
  await change(admin,"REQUEST_OPEN");
  await change(controller,"ACCEPT");
  await checkReport(done,0,done.totalPaise);
  const report = await admin("familyReport", {}, {id:"A",query:{order:done.id.toUpperCase()}});
  assert.equal(report.ledger.sales,done.totalPaise);
  for(const op of ["approve","cash","proof","handover"])assert.ok(report.history.some(e=>e.op===op));
  assert.equal((await guest("guestBill",{}, {...done,id:done.id.toUpperCase()})).type,"application/pdf");
  await db.query("begin");
  try {
    const { controls } = await import("../dist/apps/api/control.js");
    const { sql } = await import("../dist/apps/api/core.js");
    await db.query(
      "insert into cost_history(invoice,source,sku,units,unit_cost,basis,at) select invoice,'test-prior',sku,units,unit_cost,basis,now()-interval '3 days' from cost_history where invoice=$1",
      [done.invoiceId],
    );
    const desk = await controls(sql(db), "controlDesk", "admin", {}, "");
    assert.equal(
      desk.forecast.find((r) => r.sku === "BK2" && r.loc === "A").weeks[23],
      2,
    );
  } finally {
    await db.query("rollback");
  }
  assert.equal(
    (await db.query("select from bags where consumed=$1", [done.invoiceId]))
      .rowCount,
    2,
  );
  await assert.rejects(guest("guestRefund", { reason }, done), { status: 409 });
});
test("partial pickup freezes during review, restores after denial and refunds only uncollected value once", async () => {
  const guest = await login(),
    packer = await login("packer");
  const paid = await fund(await claim(false, guest), {}, guest);
  let o = await guest("proof", {}, await packer("pack", pack, paid));
  o = await packer("handover", { proof: o.proof, skuIds: ["BK2"] }, o);
  assert.equal((await guest("guestBill",{},o)).type,"application/pdf");
  assert.equal((await cash("pdf",{},{id:paid.receiptId})).type,"application/pdf");
  const schoolRows=async()=>{
    const wb=new Excel.Workbook();
    await wb.xlsx.load(await(await admin("schoolExcel")).arrayBuffer());
    assert.ok(wb.getWorksheet("Partial sets").getSheetValues().some(x=>String(x?.[3])===String(o.invoiceNumber)));
    return wb.getWorksheet("Remaining pickups").getSheetValues().filter(x=>x?.[3]===paid.receiptId);
  };
  const pendingRows=await schoolRows();
  assert.ok(pendingRows.length>0);
  assert.ok(pendingRows.every(row=>row[5]===o.id&&row[6]==="Guest"&&row[7]!=="BK2"&&row[8]>0));
  const statement=async()=>{
    const doc=await guest("guestBill",{},o);
    return spawnSync("pdftotext",["-","-"],{input:Buffer.from(await doc.arrayBuffer()),encoding:"utf8"}).stdout;
  };
  const remaining = o.items
    .filter((i) => !i.released)
    .reduce((sum, i) => sum + i.pricePaise * i.quantity, 0);
  o = await guest("proof", {}, o);
  const display=await statement();
  assert.ok(display.replace(/\s+/g, " ").includes("Paid CASH INR "+(paid.totalPaise/100).toFixed(2)));
  assert.ok(!display.includes("Change returned"));
  assert.ok(display.includes("Paid and awaiting pickup INR "+(remaining/100).toFixed(2)));
  for(const [lang,label] of [["hi","मूल"],["bn","মূল"]]){
    const issued=await localizedPDF(guest,"guestBill",o,lang,label);
    assert.ok(issued.includes("INR "+(remaining/100).toFixed(2)));
    assert.ok(!issued.includes(o.proof));
  }
  assert.ok(!display.includes(o.proof));
  const oldProof = o.proof;
  const held = await guest("guestDispute", { category: "PICKUP" }, o);
  await assert.rejects(cash("serviceBacklog"), { status: 403 });
  const disputed = (await admin("serviceBacklog")).items.find(
    (x) => x.kind === "GUEST_DISPUTE" && x.document === o.id,
  );
  assert.equal(disputed.id, held.dispute.id);
  assert.equal(disputed.loc, "A");
  assert.equal(held.dispute.state, "REVIEW");
  assert.equal(held.state, "PART_RELEASED");
  const resume = {
    caseId: held.dispute.id,
    evidence: "RECEIPT-REVIEW",
    verified: true,
    reason: "Receipt and unissued items independently checked",
  };
  await assert.rejects(cash("resumeGuestOrder", resume, held), { status: 403 });
  await assert.rejects(guest("guestRefund", { reason }, held), {
    code: "DISPUTE_OPEN",
  });
  await assert.rejects(guest("proof", {}, held), { code: "DISPUTE_OPEN" });
  await assert.rejects(
    review("resumeGuestOrder", { ...resume, caseId: randomUUID() }, held),
    { code: "CASE_MISMATCH" },
  );
  await assert.rejects(
    packer("handover", { proof: oldProof, skuIds: ["BK1"] }, held),
    { code: "DISPUTE_OPEN" },
  );
  await assert.rejects(
    cash("returnEligibility", {
      invoiceId: held.invoiceId,
      receiptId: held.receiptId,
    }),
    { code: "DISPUTE_OPEN" },
  );
  o = await review("resumeGuestOrder", resume, held);
  assert.equal(o.dispute, undefined);
  assert.equal(o.resolvedDispute, held.dispute.id);
  assert.equal(
    (await admin("serviceBacklog")).items.some((x) => x.id === held.dispute.id),
    false,
  );
  const revisions = await db.query(
    "select op,revision from outbox where resource=$1 and loc='A' and op in ('guestDispute','resumeGuestOrder') order by revision",
    [o.id],
  );
  assert.deepEqual(
    revisions.rows.map((x) => [x.op, Number(x.revision)]),
    [
      ["guestDispute", held.version],
      ["resumeGuestOrder", o.version],
    ],
  );
  await assert.rejects(
    packer("handover", { proof: oldProof, skuIds: ["BK1"] }, o),
    { code: "PROOF_INVALID" },
  );
  assert.equal(
    (await db.query("select proof from orders where id=$1", [o.id])).rows[0]
      .proof,
    null,
  );
  o = await guest("guestRefund", { reason }, o);
  assert.equal(o.exception.amountPaise, remaining);
  await assert.rejects(guest("proof", {}, o), { code: "CASE_OPEN" });
  await assert.rejects(
    cash("decideGuestRefund", { approve: true, reason }, o),
    { status: 403 },
  );
  o = await review("decideGuestRefund", { approve: false, reason }, o);
  assert.equal(o.state, "PART_RELEASED");
  o = await guest("proof", {}, o);
  o = await review(
    "decideGuestRefund",
    { approve: true, reason },
    await guest("guestRefund", { reason }, o),
  );
  const codeKey = randomUUID();
  const issued = await guest("refundProof", {}, o, codeKey);
  assert.match(issued.proof, /^[a-f0-9]{12}$/);
  assert.equal((await guest("refundProof", {}, o, codeKey)).proof, undefined);
  assert.equal((await guest("track", undefined, o)).proof, undefined);
  const stranger = await login();
  await assert.rejects(stranger("refundProof", {}, issued), {
    code: "FORBIDDEN",
  });
  const heldForAccess = await admin("holdGuestAccess", {
    orderId: o.id,
    eventId: "A",
    receiptId: o.receiptId,
    amountPaise: o.totalPaise,
    evidence: "LOST-PAYOUT",
    reason,
  });
  const locked = await guest("track", undefined, o);
  await assert.rejects(guest("refundProof", {}, locked), {
    code: "GUEST_ACCESS_HOLD",
  });
  await (
    await login("controller")
  )(
    "reviewGuestAccess",
    { approve: false, evidence: "ACCESS-VERIFY", reason },
    heldForAccess,
  );
  const renewed = await guest("track", undefined, o);
  const oldBody = {
    verified: true,
    amountPaise: remaining,
    reference: "OUT-1",
    recipientCode: issued.proof,
  };
  await assert.rejects(cash("payGuestRefund", oldBody, renewed), {
    code: "REFUND_CODE_INVALID",
  });
  const firstCode = await guest("refundProof", {}, renewed);
  o = await guest("refundProof", {}, firstCode);
  const body = { ...oldBody, recipientCode: o.proof.toUpperCase() };
  await assert.rejects(
    cash("payGuestRefund", { ...body, recipientCode: firstCode.proof }, o),
    { code: "REFUND_CODE_INVALID" },
  );
  await assert.rejects(
    cash("payGuestRefund", { ...body, reference: o.proof }, o),
    { code: "SEPARATE_EVIDENCE_REQUIRED" },
  );
  await assert.rejects(
    cash("payGuestRefund", { ...body, amountPaise: remaining + 1 }, o),
    { status: 409 },
  );
  const key = randomUUID();
  const both = await Promise.all(
    [1, 2].map(() => cash("payGuestRefund", body, o, key)),
  );
  assert.ok(both.every((r) => r.state === "REFUNDED"));
  await checkReport(paid,remaining,paid.totalPaise-remaining);
  assert.equal((await schoolRows()).length,0);
  for(const [lang,label] of [["hi","नकद वापसी"],["bn","নগদ ফেরত"]]){
    const refunded=await localizedPDF(guest,"guestBill",o,lang,label);
    assert.ok(refunded.includes("INR "+(remaining/100).toFixed(2)));
  }
  assert.ok((await statement()).includes("Uncollected items refunded INR "+(remaining/100).toFixed(2)));
  assert.equal((await guest("guestBill",{},o)).type,"application/pdf");
  assert.equal((await cash("pdf",{},{id:paid.receiptId})).type,"application/pdf");
  const receipt = { id: o.receiptId };
  const entry = await cash("guestCashHistory", undefined, receipt);
  assert.equal(entry.refundedPaise, remaining);
  assert.equal(entry.cases.filter((c) => c.recipientChecked).length, 1);
  assert.equal(entry.cases.find((c) => c.recipientChecked).reference, "OUT-1");
  assert.equal(entry.tenderPaise - entry.changePaise, entry.amountPaise);
  assert.equal(JSON.stringify(entry).includes(o.proof), false);
  assert.equal(
    (await admin("guestCashHistory", undefined, o)).receiptId,
    o.receiptId,
  );
  await assert.rejects(packer("guestCashHistory", undefined, o), {
    status: 403,
  });
  const otherTill = await login("staffC");
  await assert.rejects(otherTill("guestCashHistory", undefined, receipt), {
    status: 404,
  });
  assert.equal(
    (await db.query("select amount from guest_refunds")).rows[0].amount,
    String(remaining),
  );
  assert.equal(
    (await db.query("select from invoices where intent=$1", [o.id])).rowCount,
    1,
  );
});
test("unissued cash order refund releases the sealed stock and reconciles the drawer", async () => {
  const bagId = "RETURN-A";
  await wh("seal", { bagId, recipeId });
  await verifyPacked(admin, bagId);
  const o = await fund(await claim(false), { bagIds: [bagId] });
  const reviewCase = await guest("guestRefund", { reason }, o);
  const authorized = await review(
    "decideGuestRefund",
    { reason, approve: true },
    reviewCase,
  );
  const verified = await guest("refundProof", {}, authorized);
  await cash(
    "payGuestRefund",
    {
      verified: true,
      amountPaise: o.totalPaise,
      reference: "OUT-2",
      recipientCode: verified.proof,
    },
    verified,
  );
  await checkReport(o,o.totalPaise,0);
  assert.equal(
    (await db.query("select from stock where loc='A#RETURN-A' and held<>0"))
      .rowCount,
    0,
  );
  assert.equal(
    (await db.query("select from invoices where intent=$1", [o.id])).rowCount,
    0,
  );
  const receipt = await guest("guestBill", undefined, o);
  assert.equal(await receipt.slice(0, 5).text(), "%PDF-");
  await checkRefundSlip(o, [{ id: reviewCase.exception.id, amountPaise: o.totalPaise }]);
  const { rows } = await db.query(
    "select refund_capacity($1,null,null) available,(select sum(amount) from receipts)-(select sum(amount) from guest_refunds) expected",
    [shift.shiftId],
  );
  assert.equal(rows[0].available, rows[0].expected);
});

test("capture blocks duplicate cash, reviewed reversal allows a single payment and stale decisions fail", async () => {
  const controller = await login("controller");
  const ready = await guest(
    "tender",
    {},
    await review("approve", {}, await claim(false)),
  );
  const emit = (kind) =>
    db.query(
      "insert into payment_evidence(event_id,payment_id,order_id,kind,amount,settlement,occurred,raw_body,signed_at,signature) values($1,'pay',$2,$1,$3,$4,now(),'{}',1,'test')",
      [kind, ready.id, ready.totalPaise, kind === "SETTLED" ? "SET" : null],
    );
  const status = async () => (await admin("paymentDesk")).items[0];
  const propose = async (action, netPaise = 0, feePaise = 0) =>
    admin("openPaymentCase", {
      paymentId: "pay",
      action,
      reference: action === "REVERSAL_VERIFIED" ? "UTR01-REVERSED" : "UTR01",
      reason,
      fingerprint: (await status()).fingerprint,
      netPaise,
      feePaise,
    });
  const decide = (user, c) =>
    user("decidePaymentCase", { approve: true, reason }, c);
  const pay = () => cash("cash", { amountPaise: ready.totalPaise }, ready);
  await assert.rejects(cash("paymentDesk"), { status: 403 });
  const atDesk = async scope => (await cash("queue",{}, {id:"A",query:{q:ready.id,scope}})).items;
  assert.equal((await atDesk("ready"))[0].action,"CASH");
  await emit("CAPTURED");
  assert.equal((await atDesk("all"))[0].action,"WAIT");
  assert.deepEqual(await atDesk("ready"),[]);
  const report=await admin("familyReport",{}, {id:"A",query:{order:ready.id}});
  assert.equal(report.order.paused,true);
  await assert.rejects(pay(), { code: "DIGITAL_PAYMENT_REVIEW" });
  const pending = await propose("ESCALATE");
  await emit("SETTLED");
  await assert.rejects(decide(controller, pending), {
    code: "PAYMENT_CHANGED",
  });
  await assert.rejects(propose("BANK_MATCHED", ready.totalPaise, 5), {
    code: "SETTLEMENT_TOTAL",
  });
  const match = await propose("BANK_MATCHED", ready.totalPaise - 5, 5);
  await assert.rejects(decide(admin, match), { status: 403 });
  await decide(controller, match);
  assert.equal((await status()).approved, true);
  await assert.rejects(pay(), { code: "DIGITAL_PAYMENT_REVIEW" });
  await emit("REVERSED");
  assert.equal((await status()).approved, null);
  await assert.rejects(pay(), { code: "DIGITAL_PAYMENT_REVIEW" });
  const c = await propose("REVERSAL_VERIFIED");
  await decide(controller, c);
  assert.equal((await atDesk("ready"))[0].action,"CASH");
  assert.equal((await pay()).state, "FUNDED");
});

test("handed-over guest books return to inspection, exchange ties the difference to a new invoice", async () => {
  const paid = await fund(await claim(false));
  const o = await guest("proof", {}, await packer("pack", pack, paid));
  const [item, other] = o.items;
  const done = await packer(
    "handover",
    { skuIds: [item.skuId], proof: o.proof },
    o,
  );
  const req = {
    invoiceId: done.invoiceId,
    skuId: item.skuId,
    quantity: 1,
    reason,
    receiptId: paid.receiptId,
  };
  assert.ok(req.receiptId);
  await assert.rejects(cash("refund", { ...req, receiptId: randomUUID() }), {
    code: "ORIGINAL_RECEIPT_REQUIRED",
  });
  await assert.rejects(cash("refund", { ...req, skuId: other.skuId }), {
    code: "OVER_RETURN",
  });
  const originalReport = () => admin("familyReport",{}, {id:"A",query:{order:done.id}});
  const baseline = await originalReport();
  const denied = await cash("refund", req);
  assert.equal((await originalReport()).returns[0].state,"REVIEW");
  await admin("declineReturn", { reason }, denied);
  const declined = await originalReport();
  assert.equal(declined.returns[0].state,"DECLINED");
  assert.equal(declined.result,baseline.result);
  await assert.rejects(admin("authorize", {}, denied), { status: 409 });
  const exchange = await cash("refund", {
    ...req,
    replacementSkuId: other.skuId,
  });
  const body = {
    verified: true,
    differencePaise: exchange.differencePaise,
    ...(exchange.differencePaise > 0
      ? { cashReceivedPaise: exchange.differencePaise }
      : exchange.differencePaise < 0
        ? { payoutReference: "RETURN-EX-1" }
        : {}),
  };
  const second = { id: exchange.id, version: 2 };
  await assert.rejects(cash("completeExchange", body, second), {
    code: "EXCHANGE_NOT_APPROVED",
  });
  assert.equal(
    (await admin("requests")).items.find((x) => x.id === exchange.id)
      .replacement,
    other.skuId,
  );
  assert.equal((await admin("authorize", {}, exchange)).state, "AUTHORIZED");
  assert.ok(
    (await cash("myExchanges")).items.find((x) => x.id === exchange.id)
      .approved,
  );
  await assert.rejects(
    cash(
      "completeExchange",
      { ...body, differencePaise: body.differencePaise + 1 },
      second,
    ),
    { status: 409 },
  );
  const drawer = async () =>
    Number(
      (
        await db.query("select refund_capacity($1,null,$2) n", [
          shift.shiftId,
          exchange.id,
        ])
      ).rows[0].n,
    );
  const before = await drawer(),
    key = randomUUID();
  const [x, y] = await Promise.all(
    [1, 2].map(() => cash("completeExchange", body, second, key)),
  );
  assert.equal(x.invoiceId, y.invoiceId);
  assert.notEqual(x.invoiceId, done.invoiceId);
  const afterExchange=await originalReport();
  const entry=afterExchange.returns.find(r=>r.id===exchange.id);
  assert.equal(entry.state,"EXCHANGED");
  assert.ok(entry.replacementNumber);
  assert.equal(entry.returnPaise,exchange.refundPaise);
  assert.equal(entry.differencePaise,body.differencePaise);
  assert.equal(entry.pendingInspection,1);
  assert.equal(entry.reconciliation,"Pending");
  assert.equal(entry.cashPaise,exchange.differencePaise);
  assert.equal(afterExchange.result,"Pending");
  assert.deepEqual(afterExchange.ledger,baseline.ledger);
  assert.doesNotMatch(JSON.stringify(afterExchange.returns),/reference|reason|proof|cashier|reviewer/i);
  assert.equal(
    Number(
      (
        await db.query("select refund_capacity($1,null,null) n", [
          shift.shiftId,
        ])
      ).rows[0].n,
    ) - before,
    exchange.differencePaise,
  );
  await assert.rejects(cash("refund", req), { code: "OVER_RETURN" });
  // Exchange the replacement twice, then refund only the last physical copy.
  let invoice=x.invoiceId,previous=entry,credits=exchange.refundPaise,sales=entry.replacementPaise;
  const invoices=new Set([done.invoiceId,x.invoiceId]);
  for(const [from,to] of [[other,item],[item,other]]){
    const request={invoiceId:invoice,skuId:from.skuId,quantity:1,reason,replacementSkuId:to.skuId};
    const swap=await cash("refund",request);
    await admin("authorize",{},swap);
    const differencePaise=swap.differencePaise;
    const tender={verified:true,differencePaise,...(differencePaise>0?{cashReceivedPaise:differencePaise}:
      differencePaise<0?{payoutReference:"CHAIN-"+invoices.size+"-PAID"}:{})};
    const approved={id:swap.id,version:2},retry=randomUUID();
    const issued=await cash("completeExchange",tender,approved,retry);
    assert.equal((await cash("completeExchange",tender,approved,retry)).invoiceId,issued.invoiceId);
    assert.ok(!invoices.has(issued.invoiceId));
    invoices.add(issued.invoiceId);
    await assert.rejects(cash("refund",request),{code:"OVER_RETURN"});
    const snapshot=await originalReport();
    const matched=snapshot.returns.filter(r=>r.id===swap.id);
    assert.equal(matched.length,1);
    const current=matched[0];
    assert.equal(current.originalNumber,previous.replacementNumber);
    assert.equal(current.reconciliation,"Pending");
    assert.equal(current.cashPaise,differencePaise);
    credits+=swap.refundPaise;
    sales+=swap.refundPaise+differencePaise;
    assert.equal(snapshot.adjusted.replacementSales,sales);
    assert.equal(snapshot.adjusted.merchandiseCredits,credits);
    assert.deepEqual(snapshot.ledger,baseline.ledger);
    invoice=issued.invoiceId;
    previous=current;
  }
  const back = await cash("refund", {
    invoiceId: invoice,
    skuId: other.skuId,
    quantity: 1,
    reason,
  });
  assert.equal((await admin("authorize", {}, back)).state, "REFUNDED");
  const state = async () =>
    (await cash("returnHistory")).items.find((x) => x.id === back.id).state;
  assert.equal(await state(), "POSTED");
  const pendingBack=(await originalReport()).returns.find(r=>r.id===back.id);
  assert.equal(pendingBack.originalNumber,previous.replacementNumber);
  assert.equal(pendingBack.reconciliation,"Review");
  const ack = {
    reference: "PAID01",
    amountPaise: back.refundPaise,
    verified: true,
  };
  await assert.rejects(cash("returnVoucher", undefined, back), {
    code: "VOUCHER_UNAVAILABLE",
  });
  await assert.rejects(
    cash("confirmReturnPayment", { ...ack, amountPaise: 1 }, back),
    { code: "CHECK_RETURN_PAYMENT" },
  );
  const beforeProof = await drawer(),
    paidKey = randomUUID();
  await cash("confirmReturnPayment", ack, back, paidKey);
  await cash("confirmReturnPayment", ack, back, paidKey);
  await assert.rejects(cash("confirmReturnPayment", ack, back), {
    code: "CHECK_RETURN_PAYMENT",
  });
  assert.equal(await drawer(), beforeProof);
  assert.equal(await state(), "CONFIRMED");
  const confirmed=(await originalReport()).returns.find(r=>r.id===back.id);
  assert.equal(confirmed.cashPaise,-back.refundPaise);
  const adjusted=(await originalReport()).adjusted;
  assert.equal(adjusted.replacementSales,sales);
  assert.equal(adjusted.merchandiseCredits,back.refundPaise+credits);
  assert.equal(adjusted.netSales,baseline.ledger.sales-exchange.refundPaise);
  assert.equal(adjusted.netCash,adjusted.netSales+baseline.ledger.advances);
  assert.equal(confirmed.reconciliation,"Pending");
  assert.equal(
    (await cash("returnVoucher", undefined, back)).type,
    "application/pdf",
  );
  assert.equal(
    (await cash("returnVoucher", undefined, exchange)).type,
    "application/pdf",
  );
});

test("mixed sibling pickup uses selected child's sealed stock and refunds only loose sibling", async () => {
  const bagId = "MIXED-1";
  await wh("seal", { bagId, recipeId });
  await verifyPacked(admin, bagId);
  const paid = await fund(await claim(true), { childBags: [bagId, null] });
  const op = await guest("proof", {}, await packer("pack", pack, paid));
  const checked = await packer("inspectFamilyPickup", { proof: op.proof });
  assert.deepEqual(checked.groups.map((g) => [g.childNumber, g.sealCount]), [[1, 1], [2, 0]]);
  assert(!JSON.stringify(checked).includes(bagId));
  const body = {
    proof: op.proof,
    skuIds: op.items.map((i) => i.skuId),
    childNumber: 1,
  };
  await assert.rejects(packer("handover", body, op), {
    code: "SCAN_ALL_SEALS",
  });
  const first = await packer("handover", { ...body, bagIds: [bagId] }, op);
  assert.deepEqual(first.collectedChildren, [1]);
  assert.ok(first.items.every((i) => i.issuedQuantity === 1 && !i.released));
  const next = await guest("proof", {}, first);
  const remaining = await packer("inspectFamilyPickup", { proof: next.proof });
  assert.deepEqual(remaining.groups.map((g) => g.childNumber), [2]);
  await assert.rejects(
    packer("handover", { ...body, bagIds: [bagId], proof: next.proof }, next),
    { code: "ALREADY_RELEASED" },
  );
  const refund = await guest("guestRefund", { reason }, next);
  assert.equal(refund.exception.amountPaise, paid.childGroups[1].totalPaise);
  const authorized = await review(
    "decideGuestRefund",
    { approve: true, reason },
    refund,
  );
  const verified = await guest("refundProof", {}, authorized);
  await cash(
    "payGuestRefund",
    {
      verified: true,
      amountPaise: refund.exception.amountPaise,
      reference: "OUT-MIX",
      recipientCode: verified.proof,
    },
    verified,
  );
  await assert.rejects(
    cash("refund", {
      invoiceId: first.invoiceId,
      receiptId: paid.receiptId,
      skuId: body.skuIds[0],
      quantity: 2,
      reason,
    }),
    { code: "OVER_RETURN" },
  );
});
test("independent loose sibling handovers share one receipt and release shared titles once per child", async () => {
  const paid = await fund(await claim(true));
  const op = await guest("proof", {}, await packer("pack", pack, paid));
  const skuIds = op.items.map((i) => i.skuId);
  const first = await packer(
    "handover",
    { skuIds, proof: op.proof, childNumber: 2 },
    op,
  );
  const next = await guest("proof", {}, first);
  const done = await packer(
    "handover",
    { skuIds, proof: next.proof, childNumber: 1 },
    next,
  );
  assert.equal(done.invoiceId, first.invoiceId);
  assert.equal(done.state, "CLOSED");
  assert.deepEqual(done.collectedChildren, [2, 1]);
  assert.ok(done.items.every((x) => x.issuedQuantity === x.quantity));
});

test("changing one child's approved selection releases mixed holds and retains the other child's selection", async () => {
  const bagId = "AMEND-1";
  await wh("seal", { bagId, recipeId });
  await verifyPacked(admin, bagId);
  const held = await review(
    "approve",
    { childBags: [null, bagId] },
    await claim(true),
  );
  const sku = held.items[0].skuId;
  const revised = await guest("amend", { remove: [sku], childNumber: 2 }, held);
  assert.equal(revised.state, "REVISION_REQUIRED");
  assert.equal(revised.items.find((i) => i.skuId === sku).quantity, 1);
  assert.equal(revised.childGroups[0].items.length, held.items.length);
  assert.deepEqual(revised.childGroups[1].exclude, [sku]);
  assert.equal(
    (await db.query("select from stock where loc='A#AMEND-1' and held<>0"))
      .rowCount,
    0,
  );
  const claimAgain = await review(
    "claim",
    {},
    await guest("submit", { quoteId: revised.quoteId }, revised),
  );
  const quoted = await review(
    "revise",
    { childNumber: 1, remove: [sku], reason },
    claimAgain,
  );
  assert.ok(!quoted.items.some((i) => i.skuId === sku));
  await guest("withdraw", { reason }, quoted);
  const { schoolData } = await import("../dist/apps/api/schoolRegister.js");
  const { sql } = await import("../dist/apps/api/core.js");
  const data = await schoolData(sql(db));
  const counts = await db.query(
    "select i.number,count(*)::int n from child_handovers h join invoices i on i.id=h.invoice group by i.number",
  );
  assert.deepEqual(counts.rows.map((r) => r.n).sort(), [1, 2, 2]);
  for (const r of counts.rows)
    assert.equal(data.tickets.filter((t) => t.number === r.number).length, r.n);
});

async function checkRefundSlip(order, cases) {
  const total = cases.reduce((sum, item) => sum + item.amountPaise, 0);
  const money = (paise) => "INR " + (paise / 100).toFixed(2);
  const doc = await guest("guestBill", {}, order);
  const extracted = spawnSync("pdftotext", ["-", "-"], {
    input: Buffer.from(await doc.arrayBuffer()), encoding: "utf8",
  });
  assert.equal(extracted.status, 0);
  const english = extracted.stdout.replace(/\s+/g, " ");
  assert.ok(english.includes("Uncollected items refunded " + money(total)));
  assert.ok(english.includes("Paid and awaiting pickup " + money(order.totalPaise - total)));
  for (const [text, invoice] of [
    [english, /sales invoice|original invoice/i],
    [await localizedPDF(guest, "guestBill", order, "hi", "नकद वापसी"), /बिक्री का बिल|मूल बिल/],
    [await localizedPDF(guest, "guestBill", order, "bn", "নগদ ফেরত"), /বিক্রয় বিল|মূল বিল/],
  ]) {
    assert.doesNotMatch(text, invoice);
    assert.ok(text.includes(order.receiptId));
    assert.ok(text.includes(order.id));
    for (const item of cases) {
      assert.ok(text.includes(item.id));
      assert.ok(text.includes(money(item.amountPaise)));
    }
  }
}

test("a stale shared title blocks the entire sibling approval and reprices both sets", async () => {
  const family = await login();
  const claimed = await claim(true, family);
  const line = claimed.items.at(-1);
  const holds = async () => (await db.query(
    "select sku,held from stock where loc='A' order by sku",
  )).rows;
  const before = await holds();
  await db.query("update products set price=price+1 where sku=$1", [line.skuId]);
  try {
    await assert.rejects(review("approve", {}, claimed), { code: "REPRICE_REQUIRED" });
    assert.deepEqual(await holds(), before);
    const revised = await review("revise", { childNumber: 1, remove: [], reason }, claimed);
    assert.equal(revised.totalPaise, claimed.totalPaise + line.quantity);
    for (const group of revised.childGroups) {
      const changed = group.items.find((i) => i.skuId === line.skuId);
      assert.equal(changed.pricePaise, line.pricePaise + 1);
      assert.equal("cost" in changed, false);
    }
    await family("withdraw", { reason }, revised);
  } finally {
    await db.query("update products set price=price-1 where sku=$1", [line.skuId]);
  }
});

async function refundSelection(paid, selection, reference) {
  const x = await guest("guestRefund", { reason, ...selection }, paid);
  const auth = await review("decideGuestRefund", { reason, approve: true }, x);
  const verified = await guest("refundProof", {}, auth);
  return cash(
    "payGuestRefund",
    {
      verified: true,
      reference,
      amountPaise: x.exception.amountPaise,
      recipientCode: verified.proof,
    },
    verified,
  );
}
test("multiple disbursements on one guest receipt never repay cancelled lines", async () => {
  const o = await fund(await claim(false)),
    skuIds = [o.items[0].skuId];
  const partial = await refundSelection(o, { skuIds }, "FIRST-PART");
  assert.equal(partial.state, "FUNDED");
  assert.equal(partial.refundHistory.length, 1);
  await checkRefundSlip(partial, partial.refundHistory);
  await assert.rejects(guest("guestRefund", { reason, skuIds }, partial), {
    code: "INVALID_SELECTION",
  });
  const next = await refundSelection(partial, {}, "FINAL-PART");
  assert.equal(next.state, "REFUNDED");
  await checkReport(next,next.totalPaise,0);
  await checkRefundSlip(next, next.refundHistory);
  assert.equal(
    next.refundHistory.reduce((sum, r) => sum + r.amountPaise, 0),
    o.totalPaise,
  );
  assert.equal(
    (await guest("guestBill", undefined, next)).type,
    "application/pdf",
  );
});
test("sealed sibling refund before first handover keeps the loose child available", async () => {
  const bagId = "PART-SET";
  await wh("seal", { bagId, recipeId });
  await verifyPacked(admin, bagId);
  const o = await fund(await claim(true), { childBags: [null, bagId] });
  const partial = await refundSelection(o, { childNumber: 2 }, "SIBLING-PART");
  assert.deepEqual(partial.refundedChildren, [2]);
  await checkRefundSlip(partial, partial.refundHistory);
  const proof = await guest("proof", {}, await packer("pack", pack, partial));
  const skuIds = o.items.map((i) => i.skuId);
  await assert.rejects(
    packer(
      "handover",
      { skuIds, childNumber: 2, proof: proof.proof, bagIds: [bagId] },
      proof,
    ),
    { code: "ALREADY_RELEASED" },
  );
  const done = await packer(
    "handover",
    { skuIds, childNumber: 1, proof: proof.proof },
    proof,
  );
  assert.equal(done.state, "CLOSED");
  assert.equal(
    (await db.query("select from stock where loc='A#PART-SET' and held<>0"))
      .rowCount,
    0,
  );
  assert.ok(
    done.items.every((x) => x.issuedQuantity === 1 && x.refundedQuantity === 1),
  );
  await checkReport(done,done.totalPaise/2,done.totalPaise/2);
  const bill = await guest("guestBill", {}, done);
  const text = spawnSync("pdftotext", ["-", "-"], {input:Buffer.from(await bill.arrayBuffer()),encoding:"utf8"});
  assert.equal(text.status, 0);
  assert.match(text.stdout, /Test sales invoice/);
  assert.ok(text.stdout.includes("Handed over INR "+(done.totalPaise/200).toFixed(2)));
  assert.ok(text.stdout.includes("Paid and awaiting pickup INR 0.00"));
});

test("assisted access requires independent review, expires and rotates exactly once", async () => {
  const paid = await fund(await claim(false)),
    backupKey = randomUUID(),
    backup = await guest("replaceRestoreSecret", {}, paid, backupKey),
    op = await guest("proof", {}, await packer("pack", pack, backup)),
    controller = await login("controller");
  const body = {
    orderId: op.id,
    eventId: "A",
    receiptId: paid.receiptId,
    amountPaise: paid.totalPaise,
    evidence: "PROOF1",
    reason,
  };
  await assert.rejects(admin("holdGuestAccess", { ...body, amountPaise: 1 }), {
    code: "CHECK_PAID_ORDER",
  });
  const held = await admin("holdGuestAccess", { ...body, orderId: op.id.toUpperCase(), receiptId: paid.receiptId.toUpperCase() }),
    frozen = await guest("track", undefined, op);
  assert.equal(frozen.accessHold, true);
  for (const key of ["items","childGroups","language2","classLabel","receiptId","invoiceId","totalPaise","exception","proof","secret"])
    assert.equal(frozen[key], undefined, key);
  const paused = (await guest("familyOrders")).items.find((row) => row.id === op.id);
  assert.equal(paused.classLabel, null);
  assert.equal(paused.language2, null);
  await assert.rejects(guest("replaceRestoreSecret", {}, paid, backupKey), { code: "GUEST_ACCESS_HOLD" });
  const accessClose = () => {
    const result = spawnSync(process.execPath, ["scripts/reconcile.mjs", "--cutover"], {encoding:"utf8"});
    assert.equal(result.status, 1, result.stderr);
    return JSON.parse(result.stdout);
  };
  // An unprocessed outbox row is a separate consistency blocker. Wait for
  // the hold event to publish before isolating the access controls.
  const drained = spawnSync(process.execPath, ["scripts/wait-test-outbox.mjs"], { encoding: "utf8" });
  assert.equal(drained.status, 0, drained.stderr);
  const close = accessClose();
  assert.ok(close.blocked.includes("open_guest_access"));
  assert.ok(!close.blocked.includes("consistency"));
  // Rehearse an interrupted legacy recovery with an unexpected revision.
  await db.query("update orders set version=version+1 where id=$1", [op.id]);
  try {
    assert.ok(accessClose().blocked.includes("consistency"));
  } finally {
    await db.query("update orders set version=version-1 where id=$1", [op.id]);
  }
  const other = await login();
  const transfer = secret => other("restoreToFamily", { id: op.id, secret });
  await assert.rejects(transfer(backup.secret), { code: "INVALID_RECOVERY" });
  await assert.rejects(guest("replaceRestoreSecret", {}, frozen), { code: "GUEST_ACCESS_HOLD" });
  await assert.rejects(guest("guestBill", {}, frozen), { code: "GUEST_ACCESS_HOLD" });
  assert.equal(
    (
      await db.query(
        "select from outbox where op='holdGuestAccess' and resource=$1 and revision=$2 and loc='A'",
        [op.id, frozen.version],
      )
    ).rowCount,
    1,
  );
  await assert.rejects(guest("proof", {}, frozen), {
    code: "GUEST_ACCESS_HOLD",
  });
  await assert.rejects(
    packer(
      "handover",
      { skuIds: paid.items.map((x) => x.skuId), proof: op.proof },
      frozen,
    ),
    { code: "GUEST_ACCESS_HOLD" },
  );
  const decision = { approve: true, reason, evidence: "PROOF2" };
  await assert.rejects(admin("reviewGuestAccess", decision, held), {
    code: "INDEPENDENT_REVIEW",
  });
  await assert.rejects(
    controller("reviewGuestAccess", { ...decision, evidence: "proof1" }, held),
    { code: "SECOND_EVIDENCE_REQUIRED" },
  );
  const key = randomUUID(),
    issue = () => controller("reviewGuestAccess", decision, held, key),
    result = await issue();
  assert.ok(result.secret);
  assert.equal((await issue()).secret, undefined);
  await assert.rejects(guest("track", undefined, op), { code: "FORBIDDEN" });
  const redeem = (secret) =>
    call("recover", { base, body: { id: op.id, secret } });
  await db.query(
    "update orders set assisted_until=now()-interval '1 second' where id=$1",
    [op.id],
  );
  await assert.rejects(redeem(result.secret), { code: "INVALID_RECOVERY" });
  await assert.rejects(transfer(result.secret), { code: "INVALID_RECOVERY" });
  const req = await admin("holdGuestAccess", body),
    second = await controller("reviewGuestAccess", decision, req);
  const restored = await redeem(second.secret);
  assert.ok(restored.token && restored.secret !== second.secret);
  assert.equal(
    (
      await db.query(
        "select from outbox where op='recover' and resource=$1 and revision=$2 and loc='A'",
        [op.id, restored.version],
      )
    ).rowCount,
    1,
  );
  await assert.rejects(redeem(second.secret), { code: "INVALID_RECOVERY" });
  assert.equal(
    (await admin("guestAccessDesk")).items.find((x) => x.id === req.id).status,
    "RECOVERED",
  );
  assert.equal(
    (await admin("guestAccessDesk")).items.find((x) => x.id === held.id).status,
    "EXPIRED",
  );
  const last = await admin("holdGuestAccess", body);
  await controller("reviewGuestAccess", { ...decision, approve: false }, last);
  assert.ok(
    (await call("track", { base, token: restored.token, id: op.id })).packed,
  );
  const again = await admin("holdGuestAccess", body);
  const issued = await controller("reviewGuestAccess", decision, again);
  const moved = await transfer(issued.secret);
  assert.equal(moved.id, op.id);
  await assert.rejects(redeem(issued.secret), { code: "INVALID_RECOVERY" });
  assert.equal((await admin("guestAccessDesk")).items.find(x => x.id === again.id).status, "RECOVERED");
  assert.equal((await redeem(moved.secret)).id, op.id);
});

test("a batch requires all payments, independent approval and one unused bank proof, subsequent reversals reopen the group", async () => {
  const controller = await login("controller"),
    settlement = "PAYOUT-B";
  async function add(payment) {
    const customer = await login();
    const ready = await customer(
      "tender",
      {},
      await review("approve", {}, await claim(false, customer)),
    );
    const emit = (kind) =>
      db.query(
        "insert into payment_evidence(event_id,payment_id,order_id,kind,amount,settlement,occurred,raw_body,signed_at,signature) values($1,$2,$3,$4,$5,$6,now(),'{}',1,'test')",
        [
          payment + kind,
          payment,
          ready.id,
          kind,
          ready.totalPaise,
          kind === "SETTLED" ? settlement : null,
        ],
      );
    await emit("CAPTURED");
    await emit("SETTLED");
    return emit;
  }
  const reverse = await add("A1");
  await add("B1");
  await add("C1");
  const desk = async () =>
    (await admin("paymentDesk")).items.filter(
      (x) => x.settlement === settlement,
    );
  const rows = await desk(),
    members = rows.slice().reverse().map((x) => ({
      paymentId: x.payment_id,
      fingerprint: x.fingerprint,
    }));
  const body = {
    ...members[0],
    members,
    action: "BANK_MATCHED",
    reference: "BANKB",
    reason,
    netPaise: rows.reduce((n, x) => n + Number(x.amount), 0) - 7,
    feePaise: 7,
  };
  const open = (args = {}) => admin("openPaymentCase", { ...body, ...args });
  await assert.rejects(open({ members: members.slice(0, 2) }), {
    code: "BATCH_CHANGED",
  });
  await assert.rejects(open({ feePaise: 8 }), { code: "SETTLEMENT_TOTAL" });
  const decision = (item, approve) =>
    controller("decidePaymentCase", { approve, reason }, item);
  assert.equal(members[0].paymentId, "C1");
  await assert.rejects(open({ reference: "a1" }), {
    code: "SEPARATE_EVIDENCE_REQUIRED",
  });
  const dup = await open({ reference: "utr01" });
  await assert.rejects(decision(dup, true), { code: "PROOF_USED" });
  await decision(dup, false);
  // A pre-upgrade case used a secondary payment ID as its statement reference.
  const legacy = { id: randomUUID() };
  await db.query(`insert into payment_cases(id,payment_id,fingerprint,maker,action,reference,reason,net,fee,snapshot)
    select $1,payment_id,fingerprint,maker,action,'a1',reason,net,fee,snapshot from payment_cases where id=$2`, [legacy.id,dup.id]);
  await db.query(`insert into payment_batch_members(case_id,payment_id,fingerprint,amount)
    select $1,payment_id,fingerprint,amount from payment_batch_members where case_id=$2`, [legacy.id,dup.id]);
  await assert.rejects(decision(legacy, true), { code: "SEPARATE_EVIDENCE_REQUIRED" });
  await decision(legacy, false);
  const c = await open();
  assert.ok((await desk()).every((x) => x.id === c.id && x.approved === null));
  await assert.rejects(open(), { code: "CASE_EXISTS" });
  await decision(c, true);
  assert.ok(
    (await desk()).every((x) => x.approved === true && x.history.length === 3),
  );
  await assert.rejects(cash("paymentExcel"),{status:403});
  for (const op of ["schoolExcel","paymentExcel"])
    await assert.rejects(admin(op,{},{query:{start:"0000-01-01"}}),{status:422});
  await assert.rejects(admin("paymentExcel",{},{query:{queue:"Bogus"}}),{status:422});
  await assert.rejects(admin("paymentExcel",{},{query:{start:"2027-01-02",end:"2027-01-01"}}),{status:422});
  const exportRows=async(query)=>{
    const wb=new Excel.Workbook();
    await wb.xlsx.load(await(await admin("paymentExcel",{},{query})).arrayBuffer());
    return name=>wb.getWorksheet(name).getSheetValues().slice(2);
  };
  const sheet=await exportRows({queue:"Verified"});
  assert.equal(sheet("Payments").filter(x=>x[8]===settlement).length,3);
  assert.equal(sheet("Membership").filter(x=>x[2]===c.id).length,3);
  assert.deepEqual(sheet("Findings").filter(x=>x[1]===c.id).map(x=>x[6]),["7"]);
  assert.equal((await exportRows({end:"2000-01-01"}))("Events").length,0);
  await reverse("REVERSED");
  assert.equal((await exportRows({queue:"Verified"}))("Payments").filter(x=>x[8]===settlement).length,0);
  assert.equal((await exportRows({}))("Membership").filter(x=>x[2]===c.id&&x[3]==="SUPERSEDED").length,3);
  assert.ok(
    (await desk()).every(
      (x) => !x.id && x.history[0].approved && !x.history[0].current,
    ),
  );
  await assert.rejects(open(), { code: "PAYMENT_CHANGED" });
});

test("same-site relief cashier needs receipt, sees issued units and cannot double-reserve a return", async () => {
  const relief = await login("staffA"),
    device = await relief("me");
  const drawer = await relief("openShift", {
    deviceId: device.deviceId,
    locationId: "A",
    openingCashPaise: 100000,
  });
  const paid = await fund(await claim(false)),
    op = await guest("proof", {}, await packer("pack", pack, paid));
  const skuId = paid.items[0].skuId;
  const invoice = await packer(
    "handover",
    { skuIds: [skuId], proof: op.proof },
    op,
  );
  const ids = { invoiceId: invoice.invoiceId, receiptId: paid.receiptId },
    request = { ...ids, skuId, quantity: 1, reason };
  await assert.rejects(relief("refund", { ...request, receiptId: undefined }), {
    code: "ORIGINAL_RECEIPT_REQUIRED",
  });
  await assert.rejects(
    relief("returnEligibility", { ...ids, receiptId: randomUUID() }),
    { code: "ORIGINAL_RECEIPT_REQUIRED" },
  );
  const checkSale = () => relief("returnEligibility", ids);
  const sale = await checkSale();
  assert.equal(sale.originalCashier, false);
  assert.equal(sale.items.length, 1);
  assert.equal(sale.items[0].issued, 1);
  const c = await relief("refund", request);
  assert.equal(c.refundPaise, sale.items[0].remainingPaise);
  assert.equal((await checkSale()).items[0].pending, true);
  await assert.rejects(cash("refund", request), { code: "RETURN_PENDING" });
  assert.equal(
    (await admin("requests")).items.find((x) => x.id === c.id).refund_shift,
    drawer.shiftId,
  );
  await admin("authorize", {}, c);
  assert.equal((await checkSale()).items[0].remainingPaise, 0);
  await assert.rejects(cash("refund", request), { code: "OVER_RETURN" });
});

test("admin payee changes invalidate shift checks, mismatch blocks every till through investigation", async () => {
  const controller = await login("controller"),
    other = await login("staffA");
  const propose = (reference, previous = null, address = "books@test") =>
    admin("proposePayee", {
      locationId: "A",
      label: "Books",
      previous,
      address,
      reason,
      reference,
    });
  const accept = (p) => controller("decidePayee", { approve: true, reason }, p);
  const status = async (who = cash) => (await who("payeeStatus")).status;
  const verify = (p, address = "books@test") =>
    cash("verifyPayee", { proposal: p.id, address });
  assert.equal(await status(), "UNCONFIGURED");
  const p = await propose("PAY01"),
    stale = await propose("PAY02");
  await assert.rejects(cash("payeeDesk"), { status: 403 });
  await assert.rejects(admin("decidePayee", { approve: true, reason }, p), {
    code: "INDEPENDENT_REVIEW",
  });
  await accept(p);
  await assert.rejects(accept(stale), { code: "PAYEE_CHANGED" });
  assert.equal(await status(), "CHECK_REQUIRED");
  assert.equal((await verify({...p,id:p.id.toUpperCase()}, "Books@TEST")).status, "VERIFIED");
  assert.equal(await status(other), "CHECK_REQUIRED");
  assert.equal((await verify(p, "wrong@test")).status, "BLOCKED");
  assert.equal(await status(other), "BLOCKED");
  await assert.rejects(verify(p), { code: "PAYEE_BLOCKED" });
  const desk = await admin("payeeDesk");
  assert.equal(desk.incidents.length, 1);
  const incident = (await admin("controlDesk")).alerts.find(
    (x) => x.op === "payeeMismatch",
  );
  assert.equal(incident.priority, "HIGH");
  await controller("reviewAlert", { reason }, incident);
  assert.equal(await status(), "BLOCKED");
  assert.ok(!JSON.stringify(desk).includes("wrong@test"));
  await admin(
    "clearPayeeHold",
    { reason, reference: "INVEST01" },
    desk.incidents[0],
  );
  assert.equal(await status(), "CHECK_REQUIRED");
  await verify(p);
  assert.equal(await status(), "VERIFIED");
  const newPayee = await propose("PAY03", p.id.toUpperCase(), "new@test");
  await accept(newPayee);
  await assert.rejects(verify(p), { code: "PAYEE_CHANGED" });
  assert.equal(await status(), "CHECK_REQUIRED");
});

test("returned copies remain tied to the refund across good and damaged inspections", async () => {
  const paid = await fund(await claim(true));
  const op = await guest("proof", {}, await packer("pack", pack, paid));
  const skuId = paid.items[0].skuId;
  await assert.rejects(
    packer("handover", { skuIds: [skuId], proof: op.proof }, op),
    { code: "SELECT_COMPLETE_CHILD" },
  );
  const invoice = await packer(
    "handover",
    { skuIds: op.items.map((item) => item.skuId), proof: op.proof },
    op,
  );
  assert.equal(invoice.state, "CLOSED");
  assert.equal(invoice.items.find((item) => item.skuId === skuId).issuedQuantity, 2);
  const request = await cash("refund", {
    invoiceId: invoice.invoiceId,
    receiptId: paid.receiptId.toUpperCase(),
    skuId,
    quantity: 2,
    reason,
  });
  await admin("authorize", {}, request);
  const pending = async () =>
    (await wh("inspectionCases")).pending.find((x) => x.request === request.id);
  assert.equal((await pending()).remaining, 2);
  const body = {
    skuId,
    quantity: 1,
    origin: "CUSTOMER_RETURN",
    reference: "DAMAGED-RETURN",
    reason,
  };
  await assert.rejects(wh("isolateStock", body), {
    code: "RETURN_SOURCE_REQUIRED",
  });
  const isolate = (condition, reference, quantity = 1) =>
    wh("isolateStock", {
      ...body,
      returnId: request.id,
      condition,
      reference,
      quantity,
    });
  const damaged = await isolate("DAMAGED", "DMG-1");
  assert.equal(damaged.returnId, request.id);
  assert.equal((await pending()).remaining, 1);
  await assert.rejects(isolate("GOOD", "GOOD-2", 2), {
    code: "CHECK_RETURN_SOURCE",
  });
  const good = await isolate("GOOD", "GOOD-1");
  assert.equal(await pending(), undefined);
  await assert.rejects(
    admin("decideInspection", { outcome: "RESTOCK", reason }, damaged),
    { code: "INSPECTION_CONDITION_MISMATCH" },
  );
  await admin("decideInspection", { outcome: "WRITE_OFF", reason }, damaged);
  await admin("decideInspection", { outcome: "RESTOCK", reason }, good);
  await assert.rejects(isolate("GOOD", "GOOD-3"), {
    code: "CHECK_RETURN_SOURCE",
  });
});

test("pending provider attempts hold cash and edits until each failed attempt has independent no-debit evidence", async () => {
  const session = await login(),
    controller = await login("controller");
  const o = await session(
    "tender",
    {},
    await review("approve", {}, await claim(false, session)),
  );
  const pay = () => cash("cash", { amountPaise: o.totalPaise }, o);
  const emit = (id, kind) =>
    db.query(
      "insert into payment_evidence(event_id,payment_id,order_id,kind,amount,occurred,raw_body,signed_at,signature) values($1,$2,$3,$4,$5,now(),'{}',1,'test')",
      [randomUUID(), id, o.id, kind, o.totalPaise],
    );
  const hold = { code: "DIGITAL_PAYMENT_REVIEW" };
  for (const id of ["try1", "try2"]) await emit(id, "PENDING");
  await assert.rejects(pay(), hold);
  await assert.rejects(session("withdraw", { reason }, o), hold);
  await assert.rejects(review("reject", { reason }, o), { code: "INVALID_STATE" });
  for (const paymentId of ["try1", "try2"]) {
    await emit(paymentId, "FAILED");
    const { fingerprint } = (await admin("paymentDesk")).items.find(
      (r) => r.payment_id === paymentId,
    );
    const proposed = await admin("openPaymentCase", {
      paymentId,
      action: "NO_DEBIT",
      reason,
      reference: "VOID-" + paymentId,
      netPaise: 0,
      feePaise: 0,
      fingerprint,
    });
    await assert.rejects(pay(), hold);
    await controller("decidePaymentCase", { approve: true, reason }, proposed);
    if (paymentId === "try1") await assert.rejects(pay(), hold);
  }
  assert.equal((await pay()).state, "FUNDED");
});

test("split card sale cash exceptions need unique independent evidence before any posting", async () => {
  const saleIntentId = randomUUID(),
    shiftId = shift.shiftId;
  const q = await cash("quote", {
    shiftId,
    saleIntentId,
    cartRevision: 1,
    fulfilmentMode: "IMMEDIATE",
    groups: [
      {
        groupId: "G",
        items: [{ skuId: "BK6", quantity: 2, disposition: "HAND_OVER" }],
      },
    ],
  });
  const sale = await cash(
    "checkout",
    {
      shiftId,
      saleIntentId,
      quoteId: q.quoteId,
      handoverConfirmed: true,
      tenders: [
        { kind: "CASH", amountPaise: q.totalPaise - 5000 },
        { kind: "CARD", amountPaise: 5000, reference: "SLIP001" },
      ],
    },
    q,
  );
  const ids = { invoiceId: sale.invoiceId, receiptId: sale.receiptId };
  assert.equal((await cash("returnEligibility", ids)).originalCardPaise, 5000);
  const ask = () =>
    cash("refund", { ...ids, skuId: "BK6", quantity: 1, reason });
  const request = await ask();
  const approve = (r, reference) =>
    admin(
      "authorize",
      {
        cardException: {
          reference,
          reason: "Terminal checked and cash independently permitted",
          noCardRefund: true,
        },
      },
      r,
    );
  assert.equal(
    (await admin("requests")).items.find((x) => x.id === request.id)
      .originalCardPaise,
    5000,
  );
  await assert.rejects(admin("authorize", {}, request), {
    code: "CARD_EXCEPTION_REQUIRED",
  });
  await assert.rejects(approve(request, "slip001"), {
    code: "ORIGINAL_SLIP_REUSED",
  });
  assert.equal(
    (await db.query("select from journal where source=$1", [request.id]))
      .rowCount,
    0,
  );
  assert.equal((await approve(request, "CARDPROOF01")).state, "REFUNDED");
  const second = await ask();
  await assert.rejects(approve(second, "cardproof01"), { code: "PROOF_USED" });
  await admin("declineReturn", { reason }, second);
  const history = (await cash("returnHistory")).items.find(
    (x) => x.id === request.id,
  );
  assert.equal(history.exceptionReference, "CARDPROOF01");
  const verifier = await login("controller");
  const proof = {
    reference: "RETURN-CARD01",
    verified: true,
    amountPaise: request.refundPaise,
  };
  const attest = {
    ...proof,
    reason: "Cashier unavailable, signed payout slip supplied",
  };
  const decision = {
    approve: true,
    evidence: "DRAWER-01",
    reason: "Matched signed receipt to drawer record",
  };
  const find = async (actor, id) =>
    (await actor("lookupReturn", undefined, { id })).items;
  const before = async () =>
    Number((await db.query("select count(*) n from journal")).rows[0].n);
  const count = await before();
  assert.equal(
    (await find(admin, history.receipt)).some((x) => x.id === request.id),
    true,
  );
  assert.equal((await find(await login("cashier"), request.id)).length, 0);
  await assert.rejects(cash("proposePayoutProof", attest, request), { status: 403 });
  await assert.rejects(
    admin("proposePayoutProof", { ...attest, amountPaise: 1 }, request),
    { code: "CHECK_RETURN_PAYMENT" },
  );
  for (const [reference, code] of [
    ["slip001", "PROOF_USED"],
    ["cardproof01", "SEPARATE_EVIDENCE_REQUIRED"],
  ]) {
    await assert.rejects(cash("confirmReturnPayment", { ...proof, reference }, request), { code });
    await assert.rejects(admin("proposePayoutProof", { ...attest, reference }, request), { code });
  }
  assert.equal((await find(cash,request.id.toUpperCase()))[0].id,request.id);
  const initial = await admin("proposePayoutProof", attest, request);
  await assert.rejects(verifier("decidePayoutProof", { ...decision, evidence: "cardproof01" }, initial), { code: "PROOF_USED" });
  assert.equal((await find(cash, request.id))[0].attestationReason, undefined);
  assert.equal(
    (await find(admin, request.id))[0].proposedProof,
    proof.reference,
  );
  await assert.rejects(cash("confirmReturnPayment", proof, request), {
    code: "PAYMENT_UNDER_REVIEW",
  });
  await assert.rejects(admin("decidePayoutProof", decision, initial), {
    code: "SECOND_ADMIN_REQUIRED",
  });
  await assert.rejects(
    verifier(
      "decidePayoutProof",
      { ...decision, evidence: proof.reference.toLowerCase() },
      initial,
    ),
    { code: "SEPARATE_EVIDENCE_REQUIRED" },
  );
  await verifier("decidePayoutProof", { ...decision, approve: false }, {...initial,id:initial.id.toUpperCase()});
  const pending = await admin("proposePayoutProof", attest, request);
  await assert.rejects(verifier("decidePayoutProof", decision, initial), {
    code: "STALE_ATTESTATION",
  });
  const key = randomUUID();
  await verifier("decidePayoutProof", decision, pending, key);
  await verifier("decidePayoutProof", decision, pending, key);
  await assert.rejects(cash("confirmReturnPayment", proof, request), {
    code: "CHECK_RETURN_PAYMENT",
  });
  assert.equal(
    (await find(admin, "return-card01"))[0].attestedBy,
    "controller",
  );
  const extra = await ask();
  for (const reference of ["return-card01", "drawer-01"])
    await assert.rejects(approve(extra, reference), { code: "PROOF_USED" });
  await admin("declineReturn", { reason }, extra);
  assert.equal(await before(), count);
  assert.equal(
    (await cash("returnVoucher", undefined, request)).type,
    "application/pdf",
  );
});

test("counter terms are bound to the original sale and a late exchange needs a separate waiver", async () => {
  const controller = await login("controller");
  const today = (
    await db.query(
      "select (now() at time zone 'Asia/Kolkata')::date::text today",
    )
  ).rows[0].today;
  const batch = await admin("proposeBatch", {
    reference: "A-TERMS",
    reason,
    rows: [
      {
        kind: "WINDOW",
        reference: "A-RETURNS",
        location: "A",
        starts: today,
        days: 0,
        late: "REVIEW",
      },
    ],
  });
  const { fingerprint } = (await controller("controlDesk")).batches.find(
    (x) => x.id === batch.id,
  );
  await controller(
    "reviewBatch",
    { approve: true, fingerprint, reason },
    batch,
  );
  const saleIntentId = randomUUID(),
    shiftId = shift.shiftId;
  const q = await cash("quote", {
    shiftId,
    saleIntentId,
    cartRevision: 1,
    fulfilmentMode: "IMMEDIATE",
    groups: [
      {
        groupId: "G",
        items: [{ skuId: "BK6", quantity: 1, disposition: "HAND_OVER" }],
      },
    ],
  });
  const { invoiceId, receiptId } = await cash(
    "checkout",
    {
      shiftId,
      saleIntentId,
      quoteId: q.quoteId,
      handoverConfirmed: true,
      tenders: [{ kind: "CASH", amountPaise: q.totalPaise }],
    },
    q,
  );
  const original = await cash("returnEligibility", { invoiceId, receiptId });
  assert.deepEqual(original.window, {
    policy: "A-RETURNS",
    deadline: today,
    mode: "REVIEW",
    late: false,
  });
  // Simulate next-day presentation only in this disposable fixture. Restore the
  // SQL function immediately and leave the exact simulated timestamp on file.
  await db.query(`alter function counter_window_at(text,timestamptz,timestamptz) rename to actual_window;
 create function counter_window_at(text,timestamptz,timestamptz) returns table(policy text,deadline date,late boolean,mode text)
 language sql stable as $$select * from actual_window($1,$2,$3+interval '1 day')$$;
 alter table counter_terms alter column received set default statement_timestamp()+interval '1 day'`);
  let request;
  try {
    request = await cash("refund", {
      invoiceId,
      receiptId,
      skuId: "BK6",
      quantity: 1,
      reason,
      replacementSkuId: "BK7",
    });
  } finally {
    await db.query(`drop function counter_window_at(text,timestamptz,timestamptz);
 alter function actual_window(text,timestamptz,timestamptz) rename to counter_window_at;
 alter table counter_terms alter column received set default statement_timestamp()`);
  }
  assert.equal(
    (await admin("requests")).items.find((x) => x.id === request.id).late,
    true,
  );
  await assert.rejects(admin("authorize", {}, request), {
    code: "WAIVER_REQUIRED",
  });
  const waiver = "Verified event closure delayed the exchange";
  await admin("authorize", { waiver }, request);
  await cash(
    "completeExchange",
    {
      differencePaise: request.differencePaise,
      verified: true,
      ...(request.differencePaise > 0
        ? { cashReceivedPaise: request.differencePaise }
        : request.differencePaise < 0
          ? { payoutReference: "LATE-EX-1" }
          : {}),
    },
    { id: request.id, version: 2 },
  );
  assert.equal(
    (await admin("returnHistory")).items.find((x) => x.id === request.id)
      .waiver,
    waiver,
  );
});

test("wrong payment requires full external return, independent unique evidence and no second collection", async () => {
  const family = await login(),
    controller = await login("controller");
  const o = await family(
    "tender",
    {},
    await review("approve", {}, await claim(false, family)),
  );
  const collect = () => cash("cash", { amountPaise: o.totalPaise }, o);
  const amount = o.totalPaise - 1;
  const source = async (paymentId) => {
    await db.query(
      "insert into payment_evidence(event_id,payment_id,order_id,kind,amount,occurred,raw_body,signed_at,signature) values($1,$2,$3,'CAPTURED',$4,now(),'{}',1,'test')",
      [randomUUID(), paymentId, o.id, amount],
    );
    return (await admin("paymentDesk")).items.find(
      (x) => x.payment_id === paymentId,
    );
  };
  const propose = (p, reference, returnedPaise = amount) =>
    admin("openPaymentCase", {
      action: "EXTERNAL_RETURN",
      paymentId: p.payment_id,
      fingerprint: p.fingerprint,
      reason,
      reference,
      returnedPaise,
      netPaise: 0,
      feePaise: 0,
    });
  const approve = (p, independentProof) =>
    controller(
      "decidePaymentCase",
      { approve: true, reason, independentProof },
      p,
    );
  const p = await source("WRONG1");
  assert.equal(p.status, "WRONG_AMOUNT");
  await assert.rejects(propose(p, "REFUND-A", amount - 1), {
    code: "RETURN_TOTAL",
  });
  const first = await propose(p, "REFUND-A");
  await assert.rejects(approve(first, "refund-a"), {
    code: "SECOND_EVIDENCE_REQUIRED",
  });
  await assert.rejects(collect(), { code: "DIGITAL_PAYMENT_REVIEW" });
  await approve(first, "STMT-A");
  const q = await source("WRONG2");
  await assert.rejects(collect(), { code: "DIGITAL_PAYMENT_REVIEW" });
  const second = await propose(q, "REFUND-B");
  await assert.rejects(approve(second, "stmt-a"), { code: "PROOF_USED" });
  await assert.rejects(approve(second, "refund-a"), { code: "PROOF_USED" });
  await approve(second, "STMT-B");
  await db.query(
    "insert into payment_evidence(event_id,payment_id,order_id,kind,amount,settlement,occurred,raw_body,signed_at,signature) values($1,'WRONG1',$2,'SETTLED',$3,'LATER',now(),'{}',1,'test')",
    [randomUUID(), o.id, amount],
  );
  await assert.rejects(collect(), { code: "DIGITAL_PAYMENT_REVIEW" });
  const late = (await admin("paymentDesk")).items.find(
    (x) => x.payment_id === "WRONG1",
  );
  await assert.rejects(propose(late, "SECOND-REFUND"), {
    code: "RECHECK_ORIGINAL_RETURN",
  });
  const again = await propose(late, "REFUND-A");
  await assert.rejects(approve(again, "STMT-A"), { code: "PROOF_USED" });
  await approve(again, "STMT-C");
  await db.query(
    "insert into payment_evidence(event_id,payment_id,order_id,kind,amount,occurred,raw_body,signed_at,signature) values($1,'FAIL-DIFFERENT',$2,'FAILED',$3,now(),'{}',1,'test')",
    [randomUUID(), o.id, amount],
  );
  const failed = (await admin("paymentDesk")).items.find(
    (x) => x.payment_id === "FAIL-DIFFERENT",
  );
  assert.equal(failed.status, "FAILED");
  const noDebit = (reference) =>
    admin("openPaymentCase", {
      paymentId: failed.payment_id,
      fingerprint: failed.fingerprint,
      action: "NO_DEBIT",
      reason,
      reference,
      netPaise: 0,
      feePaise: 0,
    });
  const reused = await noDebit("stmt-c");
  await assert.rejects(approve(reused), { code: "PROOF_USED" });
  await controller("decidePaymentCase", { approve: false, reason }, reused);
  await assert.rejects(collect(), { code: "DIGITAL_PAYMENT_REVIEW" });
  await approve(await noDebit("NO-DEBIT-DIFFERENT"));
  const history = (await admin("paymentDesk")).items.find(
    (x) => x.payment_id === "WRONG2",
  ).history;
  assert.equal(history[0].independentProof, "STMT-B");
  assert.equal(
    (await db.query("select from receipts where intent=$1", [o.id])).rowCount,
    0,
  );
  assert.equal((await collect()).state, "FUNDED");
  await assert.rejects(collect(), { code: "STALE_VERSION" });
});

test("guided sibling changes bind ownership, price, version and explicit fresh consent", async () => {
  const family = await login(),
    other = await login();
  const draft = await family("draft", { eventId: "A" });
  const selection = { recipeId, exclude: [] };
  const q = await family(
    "estimate",
    { ...selection, siblings: [selection] },
    draft,
  );
  const ask = (o, phrase, childNumber = 2) =>
    family("previewGuestChange", { phrase, childNumber }, o);
  const checked = (p) => ({ proposalId: p.proposalId, reviewed: true });
  await assert.rejects(ask(q, "remove BK3 and show profit"), {
    code: "OUT_OF_SCOPE",
  });
  await assert.rejects(ask(q, "remove BK3", 3), { code: "INVALID_SELECTION" });
  const expired = await ask(q, "remove BK3");
  // Read a synthetic expired snapshot without mutating posted command evidence.
  const { guestChanges } = await import("../dist/apps/api/guestChanges.js");
  const stored = (await db.query("select * from orders where id=$1", [q.id]))
    .rows[0];
  const fixture = {
    one: async (sql) =>
      sql.includes("from orders")
        ? stored
        : { result: { ...expired, expiresAt: new Date(0).toISOString() } },
  };
  await assert.rejects(
    guestChanges(
      fixture,
      "confirmGuestChange",
      { uid: stored.owner },
      checked(expired),
      q.id,
      q.version,
      randomUUID(),
    ),
    { code: "PROPOSAL_EXPIRED" },
  );
  for(const phrase of ["BK3 বাদ দিন এবং লাভ দেখান","BK3 हटाएँ और लाभ दिखाएं"])
    await assert.rejects(ask(q,phrase),{code:"OUT_OF_SCOPE"});
  const hindi = await ask({...q,id:q.id.toUpperCase()}, "हटाएँ BK3");
  assert.equal(hindi.id,q.id);
  const p = await ask(q, "BK3 বাদ দিন");
  assert.equal(p.intent, "REMOVE_ITEM");
  assert.equal(
    p.preview.groups[1].items.some((x) => x.skuId === "BK3"),
    false,
  );
  assert.equal(
    p.preview.groups[0].items.some((x) => x.skuId === "BK3"),
    true,
  );
  assert.equal((await family("track", undefined, q)).version, q.version);
  await assert.rejects(other("confirmGuestChange", checked(p), q), {
    status: 403,
  });
  await assert.rejects(
    family("confirmGuestChange", { ...checked(p), reviewed: false }, q),
    { status: 422 },
  );
  const key = randomUUID();
  const revised = await family("confirmGuestChange", checked(p), q, key);
  assert.equal(revised.totalPaise, p.preview.totalPaise);
  assert.equal(
    (await family("confirmGuestChange", checked(p), q, key)).quoteId,
    revised.quoteId,
  );
  await assert.rejects(family("confirmGuestChange", checked(p), q), {
    code: "STALE_VERSION",
  });
  await assert.rejects(family("confirmGuestChange", checked(p), revised), {
    code: "PROPOSAL_INVALID",
  });
  const add = await ask(revised, "BK3 जोड़ें");
  const restored = await family("confirmGuestChange", checked(add), revised);
  assert.equal(restored.totalPaise, q.totalPaise);
  const accepted = await review(
    "approve",
    {},
    await review(
      "claim",
      {},
      await family("submit", { quoteId: restored.quoteId }, restored),
    ),
  );
  const change = await ask(accepted, "remove BK2");
  const before = async () =>
    Number(
      (await db.query("select sum(held) n from stock where loc='A'")).rows[0].n,
    );
  const n = await before();
  await db.query("update products set price=price+1 where sku='BK3'");
  try {
    await assert.rejects(
      family("confirmGuestChange", checked(change), accepted),
      { code: "REPRICE_REQUIRED" },
    );
  } finally {
    await db.query("update products set price=price-1 where sku='BK3'");
  }
  assert.equal(await before(), n);
  assert.equal((await family("track", undefined, accepted)).state, "APPROVED");
  const changed = await family("confirmGuestChange", checked(change), accepted);
  assert.equal(changed.state, "REVISION_REQUIRED");
  assert.equal(changed.totalPaise, change.preview.totalPaise);
  assert.ok(changed.childGroups[1].omittedItems.some(x=>x.skuId==="BK2"));
  assert.ok((await before()) < n);
  await assert.rejects(
    family("submit", { quoteId: accepted.quoteId }, changed),
    { code: "REPRICE_REQUIRED" },
  );
  const history=(await admin("familyReport",{}, {id:"A",query:{order:changed.id}})).history;
  assert.equal(history.filter(x=>x.op==="confirmGuestChange").length,3);
  await family("withdraw", { reason }, changed);
});

test("payment uncertainty holds stock past the deadline until no-debit evidence clears all attempts", async () => {
  const session = await login(),
    controller = await login("controller"),
    claimed = await claim(false, session);
  const lookup = async (actor) =>
    (await actor("queue", undefined, { id: "A" })).items.find(
      (x) => x.id === claimed.id,
    );
  const r = await lookup(review);
  assert.ok(r.claimedByMe && r.remainingSeconds > 0);
  assert.equal((await lookup(cash)).claimedByMe, false);
  const order = await review("approve", {}, claimed);
  const held = async () =>
    Number(
      (await db.query("select sum(held) n from stock where loc='A'")).rows[0].n,
    );
  const before = await held();
  const emit = (kind) =>
    db.query(
      "insert into payment_evidence(event_id,payment_id,order_id,kind,amount,occurred,received,raw_body,signed_at,signature) values($1,'deadline-attempt',$2,$3,$4,now()-interval '3 seconds',now()-interval '2 seconds','{}',1,'test')",
      [randomUUID(), order.id, kind, order.totalPaise],
    );
  await emit("PENDING");
  await db.query(
    "update orders set deadline=now()-interval '1 second' where id=$1",
    [order.id],
  );
  await new Promise((resolve) => setTimeout(resolve, 1300));
  const detail = () => session("track", undefined, order);
  assert.equal((await detail()).state, "APPROVED");
  assert.equal((await detail()).paymentReview, true);
  assert.equal((await lookup(cash)).paymentReview, true);
  const backlog = async () =>
    (await admin("serviceBacklog")).items.find(
      (x) => x.kind === "PAYMENT_HOLD" && x.id === order.id,
    );
  assert.equal((await backlog()).overdue, true);
  assert.equal(await held(), before);
  await emit("FAILED");
  const { fingerprint } = (await admin("paymentDesk")).items.find(
    (x) => x.payment_id === "deadline-attempt",
  );
  const p = await admin("openPaymentCase", {
    paymentId: "deadline-attempt",
    fingerprint,
    action: "NO_DEBIT",
    reference: "BANK-EMPTY",
    reason,
    netPaise: 0,
    feePaise: 0,
  });
  assert.equal((await detail()).paymentReview, true);
  await controller("decidePaymentCase", { approve: true, reason }, p);
  for (let i = 0; i < 40 && (await detail()).state !== "EXPIRED"; i++)
    await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal((await detail()).state, "EXPIRED");
  assert.equal(await backlog(), undefined);
  assert.ok((await held()) < before);
});

test("an equal-value exchange works at an empty drawer without funding a cash refund", async () => {
  const till = await login("staffB"),
    { deviceId } = await till("me");
  const { shiftId } = await till("openShift", {
    deviceId,
    locationId: "B",
    openingCashPaise: 0,
  });
  const saleIntentId = randomUUID();
  const q = await till("quote", {
    shiftId,
    saleIntentId,
    cartRevision: 1,
    fulfilmentMode: "IMMEDIATE",
    groups: [
      {
        groupId: "G",
        items: [{ skuId: "BK6", quantity: 1, disposition: "HAND_OVER" }],
      },
    ],
  });
  const { invoiceId, receiptId } = await till(
    "checkout",
    {
      shiftId,
      saleIntentId,
      quoteId: q.quoteId,
      handoverConfirmed: true,
      tenders: [
        { kind: "CARD", amountPaise: q.totalPaise, reference: "CARD-B-01" },
      ],
    },
    q,
  );
  const request = { invoiceId, receiptId, skuId: "BK6", quantity: 1, reason };
  await assert.rejects(till("refund", request), {
    code: "INSUFFICIENT_DRAWER_CASH",
  });
  const available = async () =>
    Number(
      (await db.query("select refund_capacity($1,null,null) n", [shiftId]))
        .rows[0].n,
    );
  const swap = await till("refund", { ...request, replacementSkuId: "BK6" });
  assert.equal(swap.differencePaise, 0);
  assert.equal(await available(), 0);
  await admin("authorize", {}, swap);
  assert.equal(await available(), 0);
  const result = await till(
    "completeExchange",
    { verified: true, differencePaise: 0 },
    { id: swap.id, version: 2 },
  );
  assert.equal(result.state, "EXCHANGED");
  assert.equal(await available(), 0);
});

test("exchange records actual notes, returns change and preserves net drawer value across retries", async () => {
  const till = await login("staffC"),
    { deviceId } = await till("me");
  const { shiftId } = await till("openShift", {
    deviceId,
    locationId: "C",
    openingCashPaise: 0,
  });
  const saleIntentId = randomUUID();
  const q = await till("quote", {
    shiftId,
    saleIntentId,
    cartRevision: 1,
    fulfilmentMode: "IMMEDIATE",
    groups: [
      {
        groupId: "G",
        items: [{ skuId: "BK4", quantity: 1, disposition: "HAND_OVER" }],
      },
    ],
  });
  const { invoiceId, receiptId } = await till(
    "checkout",
    {
      shiftId,
      saleIntentId,
      quoteId: q.quoteId,
      handoverConfirmed: true,
      tenders: [{ kind: "CASH", amountPaise: q.totalPaise }],
    },
    q,
  );
  const original = { invoiceId, receiptId, skuId: "BK4", quantity: 1, reason };
  const withdrawal = { reason: "Customer kept the original", noHandover: true };
  const abandoned = await till("refund", original);
  await assert.rejects(
    till("withdrawReturn", { ...withdrawal, noHandover: false }, abandoned),
    { status: 422 },
  );
  assert.equal(
    (await till("withdrawReturn", withdrawal, abandoned)).state,
    "WITHDRAWN",
  );
  await assert.rejects(admin("authorize", {}, abandoned), {
    code: "APPROVAL_INVALID",
  });
  const approved = await till("refund", {
    ...original,
    replacementSkuId: "BK2",
  });
  await admin("authorize", {}, approved);
  await assert.rejects(till("withdrawReturn", withdrawal, approved), {
    code: "STALE_VERSION",
  });
  const revised = { id: approved.id, version: 2 };
  const retry = randomUUID();
  for (let n = 0; n < 2; n++)
    assert.equal(
      (await till("withdrawReturn", withdrawal, revised, retry)).state,
      "WITHDRAWN",
    );
  await assert.rejects(
    till(
      "completeExchange",
      { verified: true, differencePaise: 30000, cashReceivedPaise: 30000 },
      revised,
    ),
    { code: "APPROVAL_INVALID" },
  );
  const old = (await till("lookupReturn", undefined, revised)).items[0];
  assert.equal(old.state, "WITHDRAWN");
  assert.equal(old.withdrawalReason, withdrawal.reason);
  assert.ok(old.decision);
  const swap = await till("refund", {
    invoiceId,
    receiptId,
    skuId: "BK4",
    replacementSkuId: "BK2",
    quantity: 1,
    reason,
  });
  assert.equal(swap.differencePaise, 30000);
  const available = async () =>
    Number(
      (await db.query("select refund_capacity($1,null,null) n", [shiftId]))
        .rows[0].n,
    );
  assert.equal(await available(), 20000);
  await admin("authorize", {}, swap);
  const finish = (cashReceivedPaise, key) =>
    till(
      "completeExchange",
      { verified: true, differencePaise: 30000, cashReceivedPaise },
      { id: swap.id, version: 2 },
      key,
    );
  await assert.rejects(finish(undefined), { code: "CHECK_EXCHANGE_CASH" });
  await assert.rejects(finish(29999), { code: "CHECK_EXCHANGE_CASH" });
  const key = randomUUID();
  const result = await finish(50000, key);
  await assert.rejects(
    till("withdrawReturn", withdrawal, { id: swap.id, version: 2 }),
    { code: "WITHDRAWAL_UNAVAILABLE" },
  );
  assert.equal(result.changePaise, 20000);
  assert.equal((await finish(50000, key)).receiptId, result.receiptId);
  assert.equal(await available(), 50000);
  const entry = (await till("myExchanges")).items.find((x) => x.id === swap.id);
  assert.equal(entry.cashReceivedPaise, 50000);
  assert.equal(entry.changePaise, 20000);
  assert.equal(
    (await till("returnVoucher", undefined, swap)).type,
    "application/pdf",
  );
  const cheaper = await till("refund", {
    invoiceId: result.invoiceId,
    receiptId: result.receiptId,
    skuId: "BK2",
    replacementSkuId: "BK4",
    quantity: 1,
    reason,
  });
  assert.equal(cheaper.differencePaise, -30000);
  await admin("authorize", {}, cheaper);
  const payBack = (payoutReference, key) =>
    till(
      "completeExchange",
      { verified: true, differencePaise: -30000, payoutReference },
      { id: cheaper.id, version: 2 },
      key,
    );
  await assert.rejects(payBack(undefined), { code: "CHECK_EXCHANGE_PAYOUT" });
  await assert.rejects(payBack("out-1"), { code: "PROOF_USED" });
  for (const reference of ["slip001", "cardproof01", "drawer-01", "return-card01"])
    await assert.rejects(payBack(reference), { code: "PROOF_USED" });
  const retryPay = randomUUID();
  const paid = await payBack("CHEAPER-1", retryPay);
  assert.equal(paid.payoutReference, "CHEAPER-1");
  for(const [lang,label] of [["hi","बदलाव"],["bn","বদল"]]){
    const voucher=await localizedPDF(till,"returnVoucher",swap,lang,label);
    assert.ok(voucher.includes("INR 500.00") && voucher.includes("INR 200.00"));
  }
  const replacementText=async id=>spawnSync("pdftotext",["-","-"],{
    input:Buffer.from(await(await till("pdf",{},{id})).arrayBuffer()),encoding:"utf8"
  }).stdout;
  const higher=await replacementText(result.receiptId),lower=await replacementText(paid.receiptId);
  assert.match(higher,/Cash tendered INR 500.00/);
  assert.match(higher,/Change returned INR 200.00/);
  assert.match(higher,/Net cash collected INR 300.00/);
  assert.match(lower,/Cash paid to customer INR 300.00/);
  assert.match(lower,/Payout reference CHEAPER-1/);
  assert.doesNotMatch(higher+lower,/Paid CASH/);
  const register=new Excel.Workbook();
  await register.xlsx.load(await(await admin("schoolExcel")).arrayBuffer());
  const entries=register.getWorksheet("Exchange cash").getSheetValues();
  assert.deepEqual(entries.find(x=>x?.[3]===swap.id).slice(9,13),[500,200,300,0]);
  assert.deepEqual(entries.find(x=>x?.[3]===cheaper.id).slice(11,14),[0,300,"CHEAPER-1"]);
  assert.equal(
    (await payBack("CHEAPER-1", retryPay)).receiptId,
    paid.receiptId,
  );
  assert.equal(await available(), 20000);
  assert.equal(
    (await till("lookupReturn", undefined, { id: "cheaper-1" })).items[0].state,
    "EXCHANGED",
  );
  assert.equal(
    (await till("returnVoucher", undefined, cheaper)).type,
    "application/pdf",
  );
});

test("clearing a shared browser retires the prior family token and failed recovery keeps current access",async()=>{
 const visitor=await login();
 const order=await visitor("draft",{eventId:"A"});
 await assert.rejects(visitor("recover",{id:order.id,secret:"bad-restore-code"}),{status:403});
 assert.equal((await visitor("track",{},order)).id,order.id);
 const fresh=await visitor("guestSession");
 await assert.rejects(visitor("track",{},order),{status:401});
 await assert.rejects(call("track",{base,token:fresh.token,id:order.id}),{status:403});
 const recovered=await call("recover",{base,token:fresh.token,body:{id:order.id,secret:order.secret}});
 assert.equal(recovered.id,order.id);
 await assert.rejects(call("track",{base,token:fresh.token,id:order.id}),{status:401});
 assert.equal((await call("track",{base,token:recovered.token,id:order.id})).id,order.id);
});

test("a conflicting callback after midnight IST moves both affected payments to the new review date",async()=>{
  const order=randomUUID();
  await db.query(`insert into payment_evidence(event_id,payment_id,order_id,kind,amount,occurred,received,raw_body,signed_at,signature)
    select name,name,$1,'PENDING',1500,'2025-05-02 18:29Z','2025-05-02 18:29Z','{}',1,'test'
    from unnest(array['conflict-first','conflict-other']) name`,[order]);
  await db.query(`insert into payment_conflicts(event_id,payment_id,order_id,body_hash,raw_body,signed_at,signature,received)
    values('conflict-first','conflict-other',$1,'different','{}',2,'test','2025-05-02 18:30Z')`,[order]);
  const affected=(await admin("paymentDesk")).items.filter(x=>x.order_id===order);
  assert.equal(affected.length,2);
  for(const x of affected){
    assert.equal(x.status,"EVENT_CONFLICT");
    assert.equal(x.latestConflict,Date.parse("2025-05-02T18:30Z")/1000);
  }
  for(const day of ["2025-05-02","2025-05-03"]){
    const wb=new Excel.Workbook();
    await wb.xlsx.load(await(await admin("paymentExcel",{},{query:{start:day,end:day}})).arrayBuffer());
    const found=wb.getWorksheet("Payments").getSheetValues().slice(2).filter(x=>x[2]===order);
    assert.equal(found.length,day==="2025-05-02"?0:2);
    for(const row of found)assert.equal(row[4],day);
  }
});

test("multilingual print keeps every SKU exactly once per section across page boundaries",async()=>{
  const {printSale}=await import("../dist/apps/api/printSale.js");
  const groups=Array.from({length:150},(_,i)=>({skuId:"SKU-"+(i+1),quantity:1,title:"English पुस्तक বই",pricePaise:2500}));
  for(const lang of ["en","hi","bn"]){
    let input;
    const res={set(){return this},type(){return this},send(pdf){input=pdf}};
    await printSale("guestBill",{eventId:"A",postedAt:"2026-12-01T12:00Z",orderId:"BOOK-001",invoiceNumber:"INV-100",
      receiptId:"REC-001",groups,statement:{lines:groups.map(x=>({sku:x.skuId,issued:1,pending:0,cancelled:0})),
        collected:375000,awaiting:0,refunded:0},tenders:[{kind:"CASH",amountPaise:375000}],totalPaise:375000},res,lang);
    const result=spawnSync("pdftotext",["-","-"],{input,encoding:"utf8"});
    assert.equal(result.status,0);
    assert.ok(result.stdout.split("\f").length>3);
    const ids=result.stdout.match(/SKU-\d+/g)??[];
    assert.equal(ids.length,300);
    for(const item of groups)assert.equal(ids.filter(id=>id===item.skuId).length,2);
    assert.equal(result.stdout.match(/INR 3750\.00/g)?.length,3);
  }
});

test("return and exchange desks retain every active request beyond the history limits",async()=>{
  const {sql}=await import("../dist/apps/api/core.js");
  const {office}=await import("../dist/apps/api/office.js");
  const {payoutReview}=await import("../dist/apps/api/payouts.js");
  const ops=sql(db);
  await db.query("begin");
  try {
    const {uid,loc,invoice,sku,replacement}=await ops.one(`select f.uid,i.loc,f.invoice,f.sku,x.replacement
      from counter_exchanges x join refunds f on f.id=x.request join invoices i on i.id=f.invoice limit 1`);
    const staff={uid,loc,role:"CASHIER"};
    const ids=await ops.all(`with pending as (
      insert into refunds(id,uid,invoice,sku,qty,reason,amount,expires)
      select gen_random_uuid(),$1,$2,$3,1,'Queue fixture',100,now()+n*interval '1 second'
      from generate_series(1,302) n returning id
    ), q as (
      insert into quotes(id,uid,intent,version) select gen_random_uuid(),$1,id::text,1 from pending returning id,intent
    )
    insert into counter_exchanges(request,replacement,quote,total)
    select intent::uuid,$4,id,100 from q returning request`,uid,invoice,sku,replacement);
    const oldest=await ops.one(`select id from refunds where reason='Queue fixture' order by expires limit 1`);
    await ops.all("insert into counter_reviews(request,reviewer,approved,reason) values($1,'admin',true,'Checked')",oldest.id);
    const exchanges=(await office(ops,"myExchanges",staff)).items;
    const payments=(await payoutReview(ops,"returnHistory",staff)).items;
    const exact=(await payoutReview(ops,"lookupReturn",staff,{},invoice)).items;
    for (const {request} of ids) {
      const decision=request===oldest.id;
      const entry=exchanges.find(x=>x.id===request);
      assert.equal(entry?.version,decision?2:1);
      assert.ok(!("active" in entry));
      for(const list of [payments,exact]) {
        const row=list.find(x=>x.id===request);
        assert.equal(row?.state,decision?"AUTHORIZED":"REVIEW");
        assert.ok(!("active" in row));
      }
    }
    const other={...staff,uid:"another-cashier"};
    assert.equal((await office(ops,"myExchanges",other)).items.length,0);
    assert.equal((await payoutReview(ops,"returnHistory",other)).items.length,0);
  } finally { await db.query("rollback"); }
});
