import { countedDrawer } from "../scripts/count-fixture.mjs";
import {verifyPacked,verifyDispatch} from "./openings.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import pg from "pg";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
import { randomUUID as uuid } from "node:crypto";
import { execFile } from "node:child_process";
import {receiptText} from "./pdf-text.mjs";
import { promisify } from "node:util";
const runCheck=promisify(execFile);
const python = process.platform === "win32" ? "python" : "python3";
if (process.env.APP_ENV !== "test") throw Error("test only");
const db = new pg.Client(target().config);
await db.connect();
after(() => db.end());
const row = async (s, ...p) => (await db.query(s, p)).rows[0];
const base = "http://127.0.0.1:4100";
const users = JSON.parse(fs.readFileSync(".local/test/users.json"));
const session = async (userId) => {
  const { token } = await call(userId ? "login" : "guestSession", {
    base,
    body: userId ? { userId, password: users[userId] } : {},
  });
  return (op, options = {}) => call(op, { base, token, ...options });
};
const open = async (f) => {
  const m = await f("me");
  return (
    m.activeShiftId ||
    (
      await f("openShift", {
        body: {
          locationId: m.locations[0],
          deviceId: m.deviceId,
          openingCashPaise: 0,
        },
      })
    ).shiftId
  );
};
const [
  cashier,
  second,
  admin,
  manager,
  school,
  reviewer,
  other,
  packer,
  guest,
  outsider,
  bags,
  warehouse,
] = await Promise.all(
  [
    "cashier",
    "second",
    "admin",
    "manager",
    "school",
    "reviewer",
    "other",
    "packer",
    null,
    null,
    "bags",
    "warehouse",
  ].map(session),
);
const quote = async (f, skuId = "BK1", groups) => {
  const shiftId = await open(f),
    saleIntentId = uuid();
  const q = await f("quote", {
    body: {
      saleIntentId,
      cartRevision: 1,
      shiftId,
      fulfilmentMode: "IMMEDIATE",
      groups: groups ?? [
        {
          groupId: "G1",
          items: [{ skuId, quantity: 1, disposition: "HAND_OVER" }],
        },
      ],
    },
  });
  return {
    key: uuid(),
    version: q.version,
    body: {
      saleIntentId,
      shiftId,
      quoteId: q.quoteId,
      handoverConfirmed: true,
      tenders: [{ kind: "CASH", amountPaise: q.totalPaise }],
    },
  };
};
const once = async (arr) => {
  const settled = await Promise.allSettled(arr);
  assert.equal(settled.filter((x) => x.status === "fulfilled").length, 1);
  const err = settled.find((x) => x.status === "rejected").reason;
  assert.ok([409, 412].includes(err.status), err.code);
  return settled.find((x) => x.status === "fulfilled").value;
};
test("J01 exact persisted balance after web reload", async () => {
  assert.equal(
    (await row("select units from stock where loc='shop' and sku='BK1'")).units,
    1,
  );
  const r = await admin("report");
  assert.equal(r.salesPaise, 10000);
  assert.equal(r.cashPaise, 10000);
  assert.equal(r.costPaise, 7000);
  assert.equal(r.items.length, 1);
  assert.equal((await row("select count(*)::int n from receipts")).n, 1);
});
test("parser errors are correlated, non-retryable and never echo body contents", async () => {
  for (const [status, code, body, suffix] of [
    [400, "INVALID_INPUT", '{"password":"secret",', ""],
    [413, "PAYLOAD_TOO_LARGE", JSON.stringify({password:"x".repeat(1536000)}), ""],
    [415, "UNSUPPORTED_MEDIA_TYPE", "{}", "; charset=iso-8859-1"],
  ]) {
    const requestId = uuid();
    const res = await fetch(base+"/api/v1/sessions", {
      method:"POST", body,
      headers:{"X-Request-ID":requestId,"Idempotency-Key":uuid(),"Content-Type":"application/json"+suffix},
    });
    assert.equal(res.status,status);
    assert.equal(res.headers.get("x-request-id"),requestId);
    assert.match(res.headers.get("cache-control"),/no-store/);
    assert.deepEqual(await res.json(), {code, message:code, requestId, fieldErrors:[], retryable:false});
  }
});
test("authorization requires the bearer scheme even with a valid session cookie",async()=>{
  const {token}=await call("login",{base,body:{userId:"cashier",password:users.cashier}});
  for(const authorization of [token,"Basic "+token,"Bearer invalid"]){
    const res=await fetch(base+"/api/v1/me",{headers:{Authorization:authorization,Cookie:"staff="+token}});
    assert.equal(res.status,401);
    assert.equal((await res.json()).code,"UNAUTHENTICATED");
  }
  const res=await fetch(base+"/api/v1/me",{headers:{Authorization:"bearer "+token}});
  assert.equal(res.status,200);
  const me=await res.json();
  assert.equal(me.userId,"cashier");
  assert.ok(me.requestId);
  assert.equal(res.headers.get("x-request-id"),me.requestId);
  assert.ok(Number.isFinite(Date.parse(me.serverTime)));
  await call("logout",{base,token});
});
test("role, location and price guards", async () => {
  for (const f of [cashier, manager, reviewer])
    for (const op of ["report", "excel", "economics", "audit"])
      await assert.rejects(f(op), { status: 403 });
  await assert.rejects(cashier("products", { query: { locationId: "A" } }), {
    status: 403,
  });
  const p = await cashier("products", { query: { q: "BK1" } });
  assert.equal(p.items[0].pricePaise, 10000);
  assert.ok(!JSON.stringify(p).includes("cost"));
  await assert.rejects(
    cashier("checkout", { version: 1, body: { price: 0 } }),
    { status: 422 },
  );
});
test("rollback after journal failure then V01 competing commands, immutable retry", async () => {
  const r = await quote(cashier);
  for(const version of ["0"+r.version, r.version+".0", r.version+"e0", "+"+r.version, "0x"+r.version.toString(16)]){
    await assert.rejects(cashier("checkout",{...r,version}),{status:412,code:"STALE_VERSION"});
  }
  await db.query(
    "create function fail_sale() returns trigger language plpgsql as $$begin raise exception 'synthetic abort';end$$;create trigger fail before insert on journal for each row execute function fail_sale()",
  );
  try {
    await assert.rejects(cashier("checkout", r), { status: 500 });
  } finally {
    await db.query("drop trigger fail on journal;drop function fail_sale()");
  }
  assert.equal((await admin("report")).salesPaise, 10000);
  const result = await once(
    [r, { ...r, key: uuid() }].map((x) => cashier("checkout", x)),
  );
  r.key = result.commandId;
  assert.equal((await cashier("checkout", r)).receiptId, result.receiptId);
  assert.equal(
    (await cashier("command", { id: r.key })).result.invoiceId,
    result.invoiceId,
  );
  await assert.rejects(
    cashier("checkout", { ...r, body: { ...r.body, saleIntentId: uuid() } }),
    { code: "KEY_REUSED" },
  );
  assert.equal((await admin("report")).cashPaise, 20000);
  const pdf = await cashier("pdf", { id: result.receiptId });
  assert.match(
    await receiptText(pdf),
    /100.00/,
  );
  const x = await admin("excel");
  fs.writeFileSync(
    ".local/test/controls.xlsx",
    Buffer.from(await x.arrayBuffer()),
  );
  await runCheck(python, [
    "-c",
    'import openpyxl; w=openpyxl.load_workbook(".local/test/controls.xlsx"); assert w["Control"]["B1"].value==20000 and w["Invoices"].max_row==3',
  ]);
});
test("counter lookup distinguishes unknown stock references from zero and rejects other locations",async()=>{
  await assert.rejects(cashier("availability"),{status:422});
  await assert.rejects(cashier("availability",{query:{skuId:"NO-SUCH-SKU"}}),{status:404});
  await assert.rejects(cashier("availability",{query:{locationId:"other",skuId:"BK1"}}),{status:403});
});
test("J03 two cashiers race and one restock draft", async () => {
  const rs = await Promise.all([cashier, second].map((f) => quote(f, "BK5")));
  await once([cashier, second].map((f, i) => f("checkout", rs[i])));
  await new Promise((r) => setTimeout(r, 1200));
  const draft = (await cashier("restock")).items.filter(
    (x) => x.skuId === "BK5",
  );
  assert.equal(draft.length, 1);
  assert.equal(draft[0].transfer, 8);
  assert.equal(draft[0].purchase, 12);
});
test("concurrent family drafts respect the three active order limit",async()=>{
  const family=await session();
  const attempts=await Promise.allSettled(Array.from({length:5},()=>family("draft",{body:{eventId:"A"}})));
  const created=attempts.filter(x=>x.status==="fulfilled").map(x=>x.value);
  assert.equal(created.length,3);
  assert.equal(new Set(created.map(x=>x.secret)).size,3);
  for(const r of attempts.filter(x=>x.status==="rejected"))assert.equal(r.reason.code,"LIMIT");
  for(const draft of created){
    await assert.rejects(guest("track",{id:draft.id}),{status:403});
    await family("withdraw",{id:draft.id,version:draft.version,body:{reason:"Family draft cleanup"}});
  }
});
test("P01 P03 P04 P05 P10 P12 guest consent claim cash and two pickups", async () => {
  const r = (await guest("catalogue", { id: "A" })).items;
  assert.ok(r.filter((x) => x.classLabel === "5").every((x) => !x.language3));
  assert.ok(r.filter((x) => x.classLabel === "6").every((x) => x.language3));
  const agreement=await admin("proposeCommission",{body:{school:"A",reference:"BOOKS-P02",reason:"Approved books only",starts:"2020-01-01",ends:"2099-12-31",excluded:["BK4"],bps:1000}});
  await (await session("controller"))("reviewAccounting",{...agreement,body:{approve:true,reason:"Checked P02 agreement"}});
  let o = await guest("draft", { body: { eventId: "A" } });
  const { id, secret } = o;
  const go = async (f, op, body = {}) =>
    (o = await f(op, { id, version: o.version, body }));
  await assert.rejects(outsider("track", { id }), { status: 403 });
  async function published(kind){
    for(let n=0;n<80;n++){
      if(await row("select 1 from replay_events where order_id=$1 and kind=$2",id,kind))return;
      await new Promise(r=>setTimeout(r,100));
    }
    assert.fail("Missing committed event "+kind);
  }
  await published("draft");
  const start=await guest("guestUpdates");
  assert.equal(start.resetRequired,true);
  assert.ok(start.nextCursor);
  const query={cursor:start.nextCursor};
  assert.equal((await outsider("guestUpdates",{query})).nextCursor,null);
  await go(guest, "estimate", { recipeId: "A-5-Hindi", exclude: ["BK3"] });
  await published("estimate");
  const feed=await guest("guestUpdates",{query});
  assert.equal(feed.resetRequired,false);
  assert.deepEqual(feed.items.map(x=>[x.aggregateId,x.type,x.revision]),[[id,"estimate",String(o.version)]]);
  assert.equal(JSON.stringify(feed).includes(secret),false);
  const replay=await guest("guestUpdates",{query});
  assert.deepEqual(replay.items,feed.items);
  assert.equal(replay.nextCursor,feed.nextCursor);
  assert.equal((await guest("guestUpdates",{query:{cursor:feed.nextCursor}})).items.length,0);
  await row("update replay_events set published=now()-interval '8 days' where event_id=$1",start.nextCursor);
  const expired=await guest("guestUpdates",{query});
  assert.equal(expired.resetRequired,true);
  assert.equal(expired.nextCursor,feed.nextCursor);
  assert.deepEqual(expired.items,[]);
  assert.equal(o.totalPaise, 70000);
  await go(guest, "submit", { quoteId: o.quoteId });
  o = await once(
    [reviewer, other].map((f) => f("claim", { id, version: o.version })),
  );
  const who = (await row("select claimant from orders where id=$1", id))
    .claimant;
  await go(who === "reviewer" ? reviewer : other, "approve");
  await go(guest, "tender");
  await assert.rejects(
    packer("handover", {
      id,
      version: o.version,
      body: { proof: "123456", skuIds: ["BK2"] },
    }),
    { status: 409 },
  );
  await open(school);
  await go(school, "cash", { amountPaise: 80000 });
  assert.equal(o.changePaise, 10000);
  await go(packer, "pack", { books: true, notebooks: true, stationery: true });
  o = await call("recover", { base, body: { id, secret } });
  const recovered = (op, opts) =>
    call(op, { ...opts, base, token: o.token ?? token });
  const token = o.token;
  await assert.rejects(guest("track", { id }), { status: 403 });
  await assert.rejects(recovered("guestBill",{id}),{status:409});
  await go(recovered, "proof");
  const first = {
    id,
    version: o.version,
    body: { proof: o.proof, skuIds: ["BK2"] },
  };
  o = await once([packer("handover", first), packer("handover", first)]);
  assert.equal(o.state, "PART_RELEASED");
  await assert.rejects(guest("guestBill",{id}),{status:403});
  const bill=await recovered("guestBill",{id});
  assert.equal(bill.type,"application/pdf");
  assert.equal(await bill.slice(0,5).text(),"%PDF-");
  const balance = async () =>
    Number(
      (
        await row(
          "select sum(case when credit='Advances' then amount when debit='Advances' then -amount end) n from journal where loc='A'",
        )
      ).n,
    );
  assert.equal(await balance(), 20000);
  assert.equal((await admin("accountingDesk")).items.find(x=>x.id===agreement.id).commissionPaise,5000);
  const number = o.invoiceNumber;
  await go(recovered, "proof");
  await go(packer, "handover", { proof: o.proof, skuIds: ["BK4"] });
  assert.equal(o.invoiceNumber, number);
  assert.equal(o.state, "CLOSED");
  assert.equal(await balance(), 0);
  const e = (await admin("economics")).items.find((x) => x.loc === "A");
  assert.deepEqual(
    [e.sales, e.cost, e.commission, e.expense, e.contribution, e.margin],
    [70000, 50000, 5000, 3000, 12000, 17.14],
  );
});
test("pack, break, loose resale and independently authorised return", async () => {
  const bagId = uuid();
  await bags("seal", { body: { recipeId: "A-5-Hindi", bagId } });
  await verifyPacked((op,body,row)=>admin(op,{body,id:row?.id,version:row?.version,key:uuid()}),bagId);
  const bag = await school("bag", { id: bagId });
  const items = bag.items.map(({ skuId, quantity }) => ({
    skuId,
    quantity,
    disposition: skuId === "BK3" ? "EXCLUDE" : "HAND_OVER",
  }));
  const req = await quote(school, null, [{ groupId: "child", bagId, items }]);
  const sealed = await school("checkout", req);
  const evidence = await row("select count(*)::int n,bool_and(moved=units and recorded=units) verified from delivery_evidence where invoice=$1",sealed.invoiceId);
  assert.deepEqual(evidence,{n:items.filter(x=>x.disposition==="HAND_OVER").length,verified:true});
  assert.equal(
    (await school("availability", { query: { skuId: "BK3" } })).available,
    100,
  );
  const i = await school("checkout", await quote(school, "BK3"));
  const b = {
    invoiceId: i.invoiceId,
    skuId: "BK3",
    quantity: 1,
    reason: "Inspected copy",
  };
  const refund = await school("refund", { body: b });
  await assert.rejects(school("authorize", refund), { status: 403 });
  await once([1, 2].map(() => admin("authorize", refund)));
  assert.equal(
    (await school("availability", { query: { skuId: "BK3" } })).available,
    99,
  );
});
test("CSV staging, independent approval, hash duplicate protection", async () => {
  const csv =
    "skuId,title,pricePaise,publisher\n" +
    Array.from(
      { length: 5000 },
      (_, i) => "X" + i + ",Book " + i + ",4500,P1",
    ).join("\n");
  const batch = await warehouse("stage", { body: { csv } });
  await assert.rejects(warehouse("publish", batch), { status: 403 });
  const [head,...lines]=csv.split("\n");
  await assert.rejects(warehouse("stage",{body:{csv:[head,...lines.reverse()].join("\r\n")}}),{code:"DUPLICATE_IMPORT"});
  await assert.rejects(warehouse("stage",{body:{csv:head+"\nSKU,=formula,20,P1"}}),{code:"CHECK_ROWS"});
  const flagged=await warehouse("stage",{body:{csv:head+"\nBK1,Example,20,NOTKNOWN\nREVIEW1,Example,25,NOTKNOWN"}});
  const flaggedRows=(await warehouse("importHistory",flagged)).issues;
  assert.equal(flaggedRows.length,2);
  assert.ok(flaggedRows[0].existing&&flaggedRows[0].unknown&&flaggedRows[1].similar);
  await assert.rejects(manager("importHistory",batch),{status:403});
  await assert.rejects(warehouse("stage",{body:{csv:"skuId,title,title,pricePaise,publisher\nAA,X,Y,10,P1"}}),{status:422});
  const changed=csv.replace("Book 0,4500","Corrected,4800");
  const edit={...batch,body:{csv:changed,reason:"Correct list price"}};
  const revision=await admin("reviseImport",edit);
  assert.equal(revision.version,2);
  await assert.rejects(warehouse("reviseImport",{...edit,body:{...edit.body,csv:csv+"\n"}}),{status:412});
  await assert.rejects(admin("publish",batch),{status:412});
  await assert.rejects(admin("publish",revision),{status:409});
  assert.equal(await row("select 1 from products where sku='X0'"),undefined);
  const review=await warehouse("importHistory",batch);
  assert.deepEqual(review.items.map(x=>x.original),[changed,csv]);
  assert.equal((await warehouse("imports")).items.find(x=>x.id===batch.id).version,2);
  const independent=await session("controller");
  assert.equal((await independent("publish",revision)).posted,5000);
  assert.equal((await row("select price::int p from products where sku='X0'")).p,4800);
  assert.equal(await row("select 1 from moves where sku='X0'"),undefined);
  await assert.rejects(warehouse("reviseImport",{...edit,...revision}),{status:412});
  await assert.rejects(warehouse("stage", { body: { csv } }), { status: 409 });
  assert.equal((await row("select count(*)::int n from products")).n, 10000);
});
test("Local catalogue search, ISBN validation and retirement",async()=>{
  const body={skuId:"BK2",kind:"NAME",label:"गणित   पुस्तक",reason:"Hindi search"};
  await assert.rejects(cashier("addAlias",{body}),{status:403});
  const alias=await admin("addAlias",{body});
  const find=async(f,q)=>(await f("products",{query:{q}})).items.map(x=>x.skuId);
  assert.deepEqual(await find(cashier,"गणित पुस्तक"),["BK2"]);
  assert.deepEqual(await find(cashier,"गणित"),["BK2"]);
  assert.deepEqual(await find(school,"गणित पुस्तक"),[]);
  await assert.rejects(admin("addAlias",{body:{...body,label:"गणित पुस्तक",skuId:"BK3"}}),{status:409});
  await assert.rejects(admin("addAlias",{body:{...body,label:"bk1"}}),{status:409});
  await assert.rejects(admin("addAlias",{body:{...body,kind:"ISBN",label:"9780306406158"}}),{status:422});
  const isbn=await admin("addAlias",{body:{...body,kind:"ISBN",label:"978-0-306-40615-7"}});
  assert.deepEqual(await find(cashier,"9780306406157"),["BK2"]);
  for(const x of [alias,isbn])await admin("retireAlias",{...x,body:{reason:"Fixture complete"}});
  assert.deepEqual(await find(cashier,"गणित"),[]);
});
test("Held carts prevent stale checkout, isolate shifts and cancel without stock movement",async()=>{
  const original=await quote(school,"BK6");
  const {saleIntentId,shiftId}=original.body;
  const body={saleIntentId,shiftId,cartRevision:2,fulfilmentMode:"IMMEDIATE",
    groups:[{groupId:"G1",items:[{skuId:"BK6",quantity:1,disposition:"HAND_OVER"}]}]};
  const before=await row("select count(*) n from moves");
  for (const segment of [".", ".."]) {
    await assert.rejects(school("holdCart",{body:{...body,saleIntentId:segment}}),{status:422,code:"INVALID_INPUT"});
    await assert.rejects(school("holdCart",{body,key:segment}),{status:422,code:"HEADERS_REQUIRED"});
    await assert.rejects(bags("seal",{body:{recipeId:"A-5-Hindi",bagId:segment}}),{status:422,code:"INVALID_INPUT"});
  }
  const held=await school("holdCart",{body});
  await assert.rejects(school("checkout",original),{status:412});
  await assert.rejects(school("closeShift",{id:shiftId,version:1,body:countedDrawer(0)}),{code:"HELD_CART_PENDING"});
  assert.equal((await second("heldCarts")).items.length,0);
  assert.equal((await school("heldCarts")).items[0].id,saleIntentId);
  const next=await school("quote",{body:{...body,cartRevision:3}});
  await assert.rejects(school("cancelCart",{...held,body:{shiftId}}),{status:412});
  await school("cancelCart",{id:saleIntentId,version:next.version,body:{shiftId}});
  await assert.rejects(school("checkout",{version:next.version,body:{...original.body,quoteId:next.quoteId}}),{status:412});
  assert.deepEqual(await row("select count(*) n from moves"),before);
});
test("V09 routed credit and independently verified partial remittance", async () => {
  const controller = await session("controller");
  const before = await row("select count(*) n from moves");
  const body = {
    channel: "ROUTED",
    reference: "INV774",
    debtor: "School-A",
    skuId: "BK2",
    quantity: 1000,
    unitPaise: 37500,
    costPaise: 32500,
    dueDate: "2027-03-20",
    proof: "delivery1",
    authority: "collector1",
  };
  const order = await admin("tradeDraft", { body });
  await assert.rejects(admin("tradeConfirm", order), {
    code: "INDEPENDENT_REVIEW",
  });
  const rep=await admin("checkRepresentative",{body:{debtor:"School-A",authority:"collector1",representative:"Collector-A",displayName:"Example Agent",expires:"2099-12-31",disabled:false,reason:"Checked school authorization",reference:"ID61",issuer:"School office",issued:"2025-01-01",proof:"LETTER61",revision:0,fingerprint:"a".repeat(64)}});
  await controller("reviewRouteCheck",{...rep,body:{approve:true,reason:"Checked evidence",fingerprint:"a".repeat(64)}});
  const terms=await admin("proposeRouteTerms",{body:{issuer:"School office",issued:"2025-01-01",fingerprint:"b".repeat(64),debtor:"School-A",authority:"collector1",representative:"Collector-A",methods:["REMIT"],publishers:[],reference:"REMIT60",reason:"Checked authority",proof:"PROOF60",expires:"2099-12-31",revision:0}});
  await controller("reviewRouteTerms",{...terms,body:{approve:true,fingerprint:"b".repeat(64),reason:"Signed authority checked"}});
  let x = await controller("tradeConfirm", order);
  for (const [kind, amountPaise] of [
    ["COLLECT", 20000000],
    ["REMIT", 15000000],
  ]) {
    const c = await admin("collection", {
      ...x,
      body: { kind, amountPaise, reference: kind + "-1", proof: "proof1" },
    });
    await assert.rejects(admin("verifyCollection", c), {
      code: "INDEPENDENT_REVIEW",
    });
    x = await controller("verifyCollection", c);
    await assert.rejects(controller("verifyCollection", c), { status: 409 });
  }
  const [t] = (await admin("tradeList")).items;
  assert.deepEqual(
    [t.outstanding, t.custody, t.remitted].map(Number),
    [17500000, 5000000, 15000000],
  );
  assert.deepEqual(await row("select count(*) n from moves"), before);
  const excess = await admin("tradeDraft", {
    body: { ...body, reference: "INV775" },
  });
  await assert.rejects(controller("tradeConfirm", excess), {
    code: "CREDIT_LIMIT",
  });
  await assert.rejects(manager("tradeList"), { status: 403 });
});
test("close school drawer blind and preserve first count", async () => {
  const id = await open(school);
  const opts = { id, version: 1, body: countedDrawer(140000) };
  await school("closeShift", opts);
  await assert.rejects(school("closeShift", opts), { status: 403 });
  assert.equal(
    (await admin("report")).counts.find((x) => x.id === id).shortage,
    0,
  );
});
test("weekly register counts two broken sets, trade custody and returns", async () => {
  await assert.rejects(cashier("schoolRegister"),{status:403});
  await assert.rejects(cashier("schoolExcel"),{status:403});
  await assert.rejects(admin("schoolRegister",{query:{start:"2026-03-04",end:"2026-03-03"}}),{status:422});
  const selected=await admin("schoolRegister",{query:{location:"A"}});
  assert(selected.days.every(d=>d.school==="A"));
  assert.equal(selected.days.reduce((n,d)=>n+d.partial,0),2);
  const day=selected.days.find(d=>d.partial).day;
  const filtered={query:{location:"A",start:day,end:day}};
  const report=await admin("schoolRegister",filtered);
  assert.equal(report.days.length,1);
  const book=new (await import("exceljs")).default.Workbook();
  await book.xlsx.load(Buffer.from(await(await admin("schoolExcel",filtered)).arrayBuffer()));
  const d=report.days[0];
  assert.deepEqual(book.getWorksheet("Daily activity").getRow(2).values.slice(1),["A",day,d.full,d.partial,d.loose,d.cash/100,d.card/100,d.refunds/100,d.cancellations/100,(d.cash-d.refunds-d.cancellations)/100]);
  assert.equal(book.getWorksheet("Partial sets").rowCount,d.partial+1);
  assert.equal(book.getWorksheet("Sunday exceptions").rowCount,d.sunday?2:1);
  assert.equal(book.getWorksheet("Mon-Sat").rowCount,d.sunday?1:3);
  assert.equal(book.getWorksheet("Trade"),undefined);
  const blob = await admin("excel");
  fs.writeFileSync(
    ".local/test/weekly.xlsx",
    Buffer.from(await blob.arrayBuffer()),
  );
  await runCheck(python, [
    "-c",
    `import openpyxl
w=openpyxl.load_workbook('.local/test/weekly.xlsx')
assert w['Trade']['E2'].value==175000 and w['Trade']['F2'].value==50000
assert w['Returns']['E2'].value==300
assert w['Partial sets'].max_row==3
assert w['Full sets'].max_row==1
assert w['Standalone items'].max_row==2
assert w['Mon-Sat']['I8'].value + sum((r[8] or 0) for r in list(w['Sunday exceptions'].values)[1:])==2`,
  ]);
});
test("expiration releases entire hold once and stale staff access is revoked", async () => {
  let order = await guest("draft", { body: { eventId: "A" } });
  const act = async (f, op, body = {}) =>
    (order = await f(op, { id: order.id, version: order.version, body }));
  await act(guest, "estimate", { recipeId: "A-5-Hindi", exclude: ["BK3"] });
  await act(guest, "submit", { quoteId: order.quoteId });
  await act(reviewer, "claim");
  const available = async () =>
    (await school("availability", { query: { skuId: "BK2" } })).available;
  const before = await available();
  await act(reviewer, "approve");
  assert.equal(await available(), before - 1);
  await db.query(
    "update orders set deadline=now()-interval '1 second' where id=$1",
    [order.id],
  );
  await new Promise((r) => setTimeout(r, 1000));
  assert.equal((await guest("track", { id: order.id })).state, "EXPIRED");
  assert.equal(await available(), before);
  await db.query("update users set active=false where uid='other'");
  await assert.rejects(other("queue", { id: "A" }), { status: 401 });
});
test("server-issued receipt survives denial of edits and blind drawer close", async () => {
  const shiftId = await open(second);
  const [invoice] = (await admin("report")).items;
  assert.ok(invoice);
  const auth = await call("login", {
    base,
    body: { userId: "admin", password: users.admin },
  });
  for (const method of ["PUT", "DELETE"]) {
    const res = await fetch(
      base + "/api/v1/invoices/" + invoice.invoiceNumber,
      { method, headers: { Authorization: "Bearer " + auth.token } },
    );
    assert.equal(res.status, 404);
  }
  const original = await row("select count(*)::int n from invoices");
  await assert.rejects(
    db.query("update invoices set total=1"),
    /Posted evidence/,
  );
  assert.deepEqual(original, await row("select count(*)::int n from invoices"));
  const sum = Number(
    (
      await row(
        "select coalesce(sum(amount),0) n from receipts where shift=$1",
        shiftId,
      )
    ).n,
  );
  await second("closeShift", {
    id: shiftId,
    version: 1,
    body: countedDrawer(sum),
  });
  assert.equal(
    (await admin("report")).counts.find((x) => x.id === shiftId).shortage,
    0,
  );
});
