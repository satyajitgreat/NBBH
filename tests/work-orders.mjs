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
import Excel from "exceljs";
async function cells(result) {
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await result.arrayBuffer()));
  return wb.worksheets[0].getSheetValues().filter(Boolean);
}
import { verifyPacked } from "./openings.mjs";
const bags = await session("bags"),
  reason = "Supplier and stock checked",
  approve = { approve: true, reason };
const days = (n) => new Date(Date.now() + 86400000 * n).toISOString(),
  expires = days(2);
test("packing request explodes only uncovered demand and preserves independent inspection", async () => {
  const recipeId = "A-5-Hindi";
  const seeded = await bags("bulkPack", {
    plans: [{ recipeId, quantity: 1 }],
    checked: true,
    reason,
  });
  await verifyPacked(admin, seeded.items[0].id);
  const input = { reference: "PACK-A", recipeId, target: 3, expires, reason };
  await assert.rejects(bags("requestPacking", { ...input, target: 1 }), {
    code: "CHECK_UNCOVERED_TARGET",
  });
  const req = await bags("requestPacking", input);
  await assert.rejects(
    bags("requestPacking", { ...input, reference: "PACK-B" }),
    { code: "OPEN_PACKING_REQUEST" },
  );
  assert.equal((await warehouse("packingRequests")).items.length, 0);
  const [task] = (await admin("packingRequests")).items;
  assert.equal(task.detail.quantity, 2);
  await assert.rejects(bags("packingDecision", approve, req), { status: 403 });
  const accepted = await admin("packingDecision", approve, req);
  await assert.rejects(
    warehouse("fulfilPacking", { checked: true }, accepted),
    { status: 404 },
  );
  const key = randomUUID();
  const seal = () => bags("fulfilPacking", { checked: true }, accepted, key);
  const [a, b] = await Promise.all([seal(), seal()]);
  assert.equal(a.items.length, 2);
  assert.equal(a.items[0].id, b.items[0].id);
  await verifyPacked(admin, ...a.items.map((x) => x.id));
  await assert.rejects(warehouse("packingSlipExcel", {}, req), { status: 404 });
  const sheet = await cells(await bags("packingSlipExcel", {}, req));
  assert.equal(sheet.find((row) => row[1] === "Target")[6], 2);
  for(const [lang,heading] of [["hi","पैकिंग पर्ची"],["bn","প্যাকিং স্লিপ"]]){
    const translated=await cells(await bags("packingSlipExcel",{},{...req,query:{lang}}));
    assert.equal(translated[0][2],heading);
    for(const bag of a.items)assert.ok(translated.some(row=>row[1]===bag.id));
  }
  for (const bag of a.items) assert.ok(sheet.some((row) => row[1] === bag.id));
  assert.equal((await bags("packingRequests")).items[0].bags.length, 2);
});
test("amendment adjusts remaining supply, never erases receipts and requires independent evidence", async () => {
  const draft = await admin("purchase", {
    reference: "PO-41",
    skuId: "BK20",
    quantity: 10,
    destination: "shop",
    publisher: "P21",
    expectedAt: days(5),
  });
  const po = await controller("signPurchase", {}, draft);
  const partial = await warehouse(
    "acceptGoods",
    { quantity: 3, reference: "RC-41" },
    po,
  );
  const input = {
    reference: "AMEND-41",
    cancel: false,
    expectedAt: days(2),
    lines: [{ skuId: "BK20", quantity: 6 }],
    reason,
  };
  await assert.rejects(
    admin(
      "amendPurchase",
      { ...input, lines: [{ skuId: "BK20", quantity: 2 }] },
      partial,
    ),
    { code: "BELOW_RECEIVED" },
  );
  const change = await admin("amendPurchase", input, partial);
  await assert.rejects(admin("reviewChange", approve, change), { status: 403 });
  await controller("reviewChange", approve, change);
  assert.equal(
    (await read("select remaining from incoming_lines where reference='PO-41'"))
      .remaining,
    3,
  );
  await assert.rejects(
    warehouse("acceptGoods", { quantity: 2, reference: "STALE-41" }, partial),
    { status: 412 },
  );
  const updated = (await admin("stockDesk")).purchases.find(
    (x) => x.id === po.id,
  );
  assert.equal(updated.received, 3);
  await assert.rejects(
    admin(
      "amendPurchase",
      { ...input, cancel: true, lines: [], expectedAt: null },
      updated,
    ),
    { code: "CHECK_AMENDMENT" },
  );
  await warehouse("acceptGoods", { quantity: 3, reference: "RC-42" }, updated);
});
test("approved supplier cancellation removes inbound, prevents receipt and keeps original agreement", async () => {
  const draft = await admin("purchase", {
    reference: "PO-42",
    skuId: "BK21",
    quantity: 4,
    destination: "shop",
    publisher: "P22",
    expectedAt: days(5),
  });
  const po = await controller("signPurchase", {}, draft);
  const proposed = await admin(
    "amendPurchase",
    {
      reference: "CANCEL-42",
      reason,
      cancel: true,
      expectedAt: null,
      lines: [],
    },
    po,
  );
  await controller("reviewChange", approve, proposed);
  const item = (await admin("stockDesk")).purchases.find((x) => x.id === po.id);
  assert.equal(item.state, "CANCELLED");
  assert.equal(item.remaining, 0);
  assert.equal(item.quantity, 4);
  const dock = await admin("dockDesk", {}, { id: "shop" });
  assert(!dock.orders.some((order) => order.id === po.id));
  await assert.rejects(warehouse("addLoad", {
    carrier: "Eastern Carrier", lr: "EC-CANCEL-42", mode: "PICKUP", cartons: 1, eta: days(1),
  }, item), { code: "ORDER_CANCELLED" });
  assert.equal(
    await read("select * from scheduled_supply where sku='BK21'"),
    undefined,
  );
  await assert.rejects(
    warehouse(
      "acceptGoods",
      { quantity: 1, reference: "CANCEL-RECEIPT" },
      item,
    ),
    { code: "ORDER_CANCELLED" },
  );
});
test("closing the unreceived balance of a partial PO waits for dock checks", async () => {
  const draft = await admin("purchase", {
    reference: "PO-PARTIAL-LR", skuId: "BK21", quantity: 3,
    destination: "shop", publisher: "P22", expectedAt: days(3),
  });
  const signed = await controller("signPurchase", {}, draft);
  const partial = await warehouse("acceptGoods", { reference: "RC-PARTIAL-LR", quantity: 1 }, signed);
  const change = { reference: "CUT-PARTIAL-LR", reason, cancel: false,
    expectedAt: days(2), lines: [{ skuId: "BK21", quantity: 1 }] };
  const proposed = await admin("amendPurchase", change, partial);
  await warehouse("addLoad", {
    carrier: "Eastern Carrier", lr: "EC-PARTIAL-42", mode: "PICKUP", cartons: 1, eta: days(1),
  }, partial);
  await assert.rejects(controller("reviewChange", approve, proposed), { code: "RESOLVE_CARTONS_FIRST" });
  await assert.rejects(admin("amendPurchase", change, partial), { code: "RESOLVE_CARTONS_FIRST" });
  assert.equal((await read("select quantity from procurement where id=$1", signed.id)).quantity, 3);
});
test("a carrier load registered during cancellation review must be resolved first", async () => {
  const draft = await admin("purchase", {
    reference: "PO-OPEN-LR", skuId: "BK21", quantity: 2,
    destination: "shop", publisher: "P22", expectedAt: days(3),
  });
  const po = await controller("signPurchase", {}, draft);
  const cancel = { reference: "CAN-OPEN-LR", reason, cancel: true, expectedAt: null, lines: [] };
  const proposed = await admin("amendPurchase", cancel, po);
  const load = await warehouse("addLoad", {
    carrier: "Eastern Carrier", lr: "EC-OPEN-42", mode: "PICKUP", cartons: 1, eta: days(1),
  }, po);
  await assert.rejects(controller("reviewChange", approve, proposed), { code: "RESOLVE_CARTONS_FIRST" });
  const carton = (await admin("dockDesk", {}, { id: "shop" })).cartons.find((c) => c.loadId === load.id);
  await warehouse("checkCarton", {
    checked: true, lines: [], exceptions: [{ description: "Torn cover", quantity: 2 }],
  }, { id: carton.id, version: po.version });
  await assert.rejects(controller("reviewChange", approve, proposed), { code: "RESOLVE_CARTONS_FIRST" });
  assert.equal((await read("select cancelled_at from procurement where id=$1", po.id)).cancelled_at, null);
});

const quote = {
  reference: "QUOTE-41",
  debtor: "School-A",
  channel: "ROUTED",
  authority: "NONE",
  dueDate: days(20).slice(0, 10),
  expires,
  reason,
  lines: ["BK2", "BK3"].map((skuId) => ({
    skuId,
    quantity: 2,
    unitPaise: 10000,
    costPaise: 7000,
  })),
};
test("quotation, independent review, customer PO and proof create one unposted invoice then credit approval", async () => {
  const req = await admin("quoteCredit", quote);
  await assert.rejects(admin("quoteDecision", approve, req), {
    code: "INDEPENDENT_REVIEW",
  });
  await assert.rejects(admin("creditQuoteExcel", {}, req), {
    code: "REVIEW_REQUIRED",
  });
  const approved = await controller("quoteDecision", approve, req);
  const sheet = await cells(await admin("creditQuoteExcel", {}, {...req,id:req.id.toUpperCase()}));
  assert.equal(sheet.find((row) => row[1] === "Total INR")[2], 400);
  for(const [lang,heading] of [["hi","मूल्य प्रस्ताव"],["bn","দরপত্র"]]){
    const translated=await cells(await admin("creditQuoteExcel",{},{...req,query:{lang}}));
    assert.equal(translated[0][2],heading);
    assert.deepEqual(translated.find(r=>r[1]==="BK2"),sheet.find(r=>r[1]==="BK2"));
    assert.ok(!translated.flat().includes(70)&&!translated.flat().includes("NONE"));
  }
  assert.deepEqual(sheet.find((row) => row[1] === "BK2").slice(1, 5), [
    "BK2",
    2,
    100,
    200,
  ]);
  assert.ok(!sheet.flat().includes(70) && !sheet.flat().includes("NONE"));
  await assert.rejects(bags("creditQuoteExcel", {}, req), { status: 403 });
  const proof = { reference: "DEL-41", proof: "PROOF-41" };
  await assert.rejects(admin("deliverCreditQuote", proof, approved), {
    code: "CUSTOMER_ORDER_REQUIRED",
  });
  const accepted = await admin(
    "acceptCreditQuote",
    { customerOrder: "CPO-41", reason },
    approved,
  );
  const key = randomUUID();
  const convert = () => admin("deliverCreditQuote", proof, accepted, key);
  const one = await convert();
  assert.equal((await convert()).invoiceId, one.invoiceId);
  const row = await read("select * from trade where id=$1", one.invoiceId);
  assert.equal(row.confirmed_by, null);
  assert.equal(row.invoice, "40000");
  await controller("tradeConfirm", {}, row);
  const [item] = (await admin("creditQuotes")).items;
  assert.equal(item.invoiceId, row.id);
  assert.equal(item.customerOrder, "CPO-41");
  assert.equal(item.history.length, 3);
});
test("expired and rejected quotes cannot become customer orders", async () => {
  await assert.rejects(admin("quoteCredit", { ...quote, expires: days(-1) }), {
    code: "EXPIRED",
  });
  const req = await admin("quoteCredit", { ...quote, reference: "QUOTE-42" });
  const rejected = await controller(
    "quoteDecision",
    { approve: false, reason },
    req,
  );
  await assert.rejects(
    admin("acceptCreditQuote", { customerOrder: "NEVER", reason }, rejected),
    { code: "REVIEW_REQUIRED" },
  );
  await assert.rejects(warehouse("creditQuotes"), { status: 403 });
});

test("two prepared quotes cannot reuse a customer order and acceptance blocks cancellation", async () => {
  const draft = await admin("quoteCredit", { ...quote, reference: "QUOTE-43" });
  const signed = await controller("quoteDecision", approve, draft);
  await assert.rejects(
    admin("acceptCreditQuote", { customerOrder: "cpo-41", reason }, signed),
    { status: 409 },
  );
  const accepted = await admin(
    "acceptCreditQuote",
    { customerOrder: "CPO-43", reason },
    signed,
  );
  await assert.rejects(admin("cancelCreditQuote", { reason }, accepted), {
    code: "CLOSED_REQUEST",
  });
});
test("an intervening receipt blocks a multi-line amendment without losing either line", async () => {
  const lines = [
    { skuId: "BK22", quantity: 10 },
    { skuId: "BK127", quantity: 5 },
  ];
  const draft = await admin("purchase", {
    reference: "PO-43",
    publisher: "P23",
    destination: "shop",
    lines,
    expectedAt: days(5),
  });
  const signed = await controller("signPurchase", {}, draft);
  const change = await admin(
    "amendPurchase",
    {
      reference: "CH-43",
      cancel: false,
      reason,
      expectedAt: days(4),
      lines: [lines[0], { ...lines[1], quantity: 4 }],
    },
    signed,
  );
  await warehouse(
    "acceptGoods",
    { reference: "PART-43", lines: [{ skuId: "BK127", quantity: 1 }] },
    signed,
  );
  await assert.rejects(controller("reviewChange", approve, change), {
    status: 412,
  });
  await controller("reviewChange", { approve: false, reason }, change);
  const order = (await admin("stockDesk")).purchases.find(
    (x) => x.id === signed.id,
  );
  assert.equal(order.quantity, 15);
  assert.equal(order.received, 1);
});

test("changed ready count blocks approved packing and cancellation preserves stock", async () => {
  const recipeId = "A-5-Hindi";
  const ready = (await bags("packingDesk")).recipes.find(
    (r) => r.id === recipeId,
  ).sealed;
  const req = await bags("requestPacking", {
    recipeId,
    reference: "PACK-STALE",
    target: ready + 3,
    expires,
    reason,
  });
  const approved = await admin("packingDecision", approve, req);
  const extra = await bags("bulkPack", {
    plans: [{ recipeId, quantity: 1 }],
    checked: true,
    reason,
  });
  await verifyPacked(admin, extra.items[0].id);
  const before = await read("select count(*) n from moves");
  await assert.rejects(bags("fulfilPacking", { checked: true }, approved), {
    code: "STALE_RECIPE",
  });
  await bags("cancelPacking", { reason }, approved);
  assert.deepEqual(await read("select count(*) n from moves"), before);
  assert.equal(
    (await bags("packingRequests")).items.find((x) => x.id === req.id).state,
    "CANCELLED",
  );
});
test("school quote preserves its selling rate and cannot convert twice", async () => {
  const d = await admin("quoteCredit", {
    ...quote,
    reference: "SCHOOL-DIRECT",
    channel: "SCHOOL",
    lines: [{ skuId: "BK1", quantity: 1, unitPaise: 8750, costPaise: 7000 }],
  });
  const ok = await controller("quoteDecision", approve, d);
  const copy = await cells(await admin("creditQuoteExcel", {}, ok));
  assert.equal(copy.find((r) => r[1] === "BK1")[5], "Reading primer");
  const accepted = await admin(
    "acceptCreditQuote",
    { customerOrder: "S-PO-44", reason },
    ok,
  );
  const payload = { reference: "DEL-44", proof: "POD44" };
  await assert.rejects(
    admin("deliverCreditQuote", { ...payload, unitPaise: 1 }, accepted),
    { status: 422 },
  );
  const created = await admin("deliverCreditQuote", payload, accepted);
  await assert.rejects(admin("deliverCreditQuote", payload, accepted), {
    status: 412,
  });
  const bill = await read("select * from trade where id=$1", created.invoiceId);
  assert.equal(bill.invoice, "8750");
  await controller("tradeConfirm", {}, bill);
  assert.equal(
    (await read("select sum(units) n from moves where source=$1", bill.id)).n,
    "-1",
  );
});

test("an offer that expires while waiting for the order lock cannot be accepted",async()=>{
  const expires = new Date(Date.now()+2300).toISOString();
  const draft=await admin("quoteCredit",{...quote,reference:"LOCK-EXP",expires});
  const approved=await controller("quoteDecision",approve,draft);
  await db.query("begin");
  let attempt;
  try {
    await db.query("select id from work_requests where id=$1 for update",[draft.id]);
    attempt=assert.rejects(admin("acceptCreditQuote",{reason,customerOrder:"LOCK-PO"},approved),{code:"EXPIRED"});
    let blocked=false;
    for(let i=0;i<60&&!blocked;i++){
      blocked=(await read("select exists(select from pg_stat_activity where pg_backend_pid()=any(pg_blocking_pids(pid))) blocked")).blocked;
      if(!blocked)await new Promise(resolve=>setTimeout(resolve,20));
    }
    assert.ok(blocked);
    await db.query("select pg_sleep(greatest(0,extract(epoch from $1::timestamptz-clock_timestamp())+0.1))",[expires]);
  } finally {
    await db.query("rollback");
    await attempt;
  }
  assert.equal((await read("select state from current_requests where id=$1",draft.id)).state,"EXPIRED");
});
