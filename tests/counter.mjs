import { countedDrawer } from "../scripts/count-fixture.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { call } from "../packages/api-client/index.ts";
import { randomUUID as uuid } from "node:crypto";
if (process.env.APP_ENV !== "test") throw Error("test only");
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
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
    call(op, { base, token, body, id: row.id, version: row.version, key, query:row.query });
}
const [admin, controller, cashier, manager, warehouse] = await Promise.all(
  ["admin", "controller", "second", "manager", "warehouse"].map(login),
);
const read = async (q, ...p) => (await db.query(q, p)).rows[0];
const me = await cashier("me");
let discountedInvoiceId = "";
let shiftId =
  me.activeShiftId ??
  (
    await cashier("openShift", {
      deviceId: me.deviceId,
      locationId: "shop",
      openingCashPaise: 0,
    })
  ).shiftId;
async function openShift(openingCashPaise) {
  shiftId = (
    await cashier("openShift", {
      deviceId: me.deviceId,
      locationId: "shop",
      openingCashPaise,
    })
  ).shiftId;
  return shiftId;
}
for (const [sku, title, price, cost] of [
  ["CN1", "Counter discount one", 10000, 6000],
  ["CN2", "Counter discount two", 20000, 13000],
]) {
  await db.query(
    "insert into products(sku,title,price,cost,publisher) values($1,$2,$3,$4,'P1') on conflict(sku) do update set price=excluded.price,cost=excluded.cost",
    [sku, title, price, cost],
  );
  if (!(await read("select 1 from moves where loc='shop' and sku=$1 and source='CNOPEN'", sku))) {
    await db.query(
      "insert into stock(loc,sku,units,held) values('shop',$1,50,0) on conflict(loc,sku) do update set units=stock.units+50",
      [sku],
    );
    await db.query(
      "insert into moves(loc,sku,units,held,source) values('shop',$1,50,0,'CNOPEN')",
      [sku],
    );
    await db.query(
      "insert into journal(loc,source,debit,credit,amount) values('shop',$1,'Inventory','Opening',$2)",
      ["CNOPEN:" + sku, 50 * cost],
    );
  }
}
test("A quote checks sibling demand together and rejects repeated group and bag identifiers",async()=>{
  const part=(groupId,bagId)=>({groupId,bagId,items:[{skuId:"CN1",quantity:26,disposition:"HAND_OVER"}]});
  const quote=(...groups)=>cashier("quote",{saleIntentId:uuid(),cartRevision:1,shiftId,fulfilmentMode:"IMMEDIATE",groups});
  await assert.rejects(quote(part("A"),part("B")),{code:"STOCK_CONFLICT"});
  await assert.rejects(quote(part("A"),part("A")),{code:"DUPLICATE_GROUP"});
  await assert.rejects(quote(part("A","DUP"),part("B","DUP")),{code:"DUPLICATE_BAG"});
});
test("counter quotes preserve line order, sibling quantities and private costs", async () => {
  const item = (skuId, quantity) => ({ skuId, quantity, disposition: "HAND_OVER" });
  const body = {
    saleIntentId: uuid(), cartRevision: 1, shiftId, fulfilmentMode: "IMMEDIATE",
    groups: [
      { groupId: "A", items: [item("CN2", 2), item("CN1", 20)] },
      { groupId: "B", items: [item("CN1", 30)] },
    ],
  };
  const quote = await cashier("quote", body);
  const lines = quote.groups.flatMap(g => g.items);
  assert.deepEqual(lines.map(i => [i.skuId, i.quantity, i.pricePaise, i.available]), [
    ["CN2", 2, 20000, 50], ["CN1", 20, 10000, 50], ["CN1", 30, 10000, 50],
  ]);
  assert.ok(lines.every(i => !("cost" in i || "costed" in i || "sku" in i)));
  body.groups[0].items.splice(1, 0, item("UNKNOWN-CN", 1));
  await assert.rejects(cashier("quote", { ...body, saleIntentId: uuid() }), { code: "UNKNOWN_SKU" });
});
async function quoteOne(items, mode = "IMMEDIATE") {
  const saleIntentId = uuid();
  const quote = await cashier("quote", {
    saleIntentId,
    cartRevision: 1,
    shiftId,
    fulfilmentMode: mode,
    groups: [
      {
        groupId: "G1",
        items: items.map((i) => ({ ...i, disposition: "HAND_OVER" })),
      },
    ],
  });
  return { saleIntentId, quote };
}
function checkoutBody(saleIntentId, quote, tenders, separate = false) {
  return {
    key: uuid(),
    version: quote.version,
    body: {
      saleIntentId,
      shiftId: shiftId.toUpperCase(),
      quoteId: quote.quoteId.toUpperCase(),
      ...(separate ? { reservationConfirmed: true } : { handoverConfirmed: true }),
      tenders,
    },
  };
}
const pay = (who, request) =>
  who("checkout", request.body, { version: request.version }, request.key);
async function reconciled() {
  for (let i = 0; i < 100; i++) {
    if (!(await read("select 1 from outbox where done is null limit 1"))) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  const reconcile = fileURLToPath(new URL("../scripts/reconcile.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [reconcile], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}
async function drawerCash(id) {
  return Number(
    (
      await read(
        `select (opening+coalesce((select sum(amount-card) from receipts where shift=s.id),0)
          -coalesce((select sum(amount) from pos_cancellations where shift=s.id),0)
          -coalesce((select sum(f.amount) from return_drawers f where f.refund_shift=s.id and f.approved is not null),0))::bigint n
         from shifts s where id=$1`,
        id,
      )
    ).n,
  );
}

test("Independent counter discount approval reprices loose lines and rejects stale quotes", async () => {
  await assert.rejects(cashier("counterDiscounts"), { status: 403 });
  await assert.rejects(
    cashier("proposeCounterDiscount", {
      locationId: "shop",
      kind: "PERCENT",
      value: 1000,
      minimumPaise: 15000,
      reason: "Counter offer",
      previous: null,
    }),
    { status: 403 },
  );
  const before = await quoteOne([{ skuId: "CN1", quantity: 2 }]);
  assert.equal(before.quote.totalPaise, 20000);
  assert.equal(before.quote.counterDiscount, undefined);
  const body = {
    locationId: "shop",
    kind: "PERCENT",
    value: 1000,
    minimumPaise: 15000,
    reason: "Counter offer",
    previous: null,
  };
  await assert.rejects(admin("proposeCounterDiscount", { ...body, value: 6000 }), {
    status: 422,
  });
  await assert.rejects(
    admin("proposeCounterDiscount", { ...body, locationId: "missing" }),
    { code: "UNKNOWN_LOCATION" },
  );
  const draft = await admin("proposeCounterDiscount", body);
  assert.equal(draft.version, 1);
  await assert.rejects(
    admin("proposeCounterDiscount", { ...body, reason: "Second pending" }),
    { code: "PENDING_DECISION" },
  );
  await assert.rejects(manager("decideCounterDiscount", { approve: true }, draft), {
    status: 403,
  });
  await assert.rejects(admin("decideCounterDiscount", { approve: true }, draft), {
    status: 403,
  });
  await assert.rejects(
    controller("decideCounterDiscount", { approve: true }, { id: draft.id, version: 2 }),
    { status: 412 },
  );
  const approved = await controller(
    "decideCounterDiscount",
    { approve: true },
    {...draft,id:draft.id.toUpperCase()},
  );
  assert.equal(approved.approved, true);
  await assert.rejects(
    db.query("update counter_discounts set value=1200 where id=$1", [draft.id]),
    /immutable/,
  );
  await assert.rejects(
    pay(
      cashier,
      checkoutBody(before.saleIntentId, before.quote, [
        { kind: "CASH", amountPaise: 20000 },
      ]),
    ),
    { code: "QUOTE_CHANGED" },
  );
  const low = await quoteOne([{ skuId: "CN1", quantity: 1 }]);
  assert.equal(low.quote.totalPaise, 10000);
  assert.equal(low.quote.counterDiscount.eligible, false);
  assert.equal(low.quote.counterDiscount.discountPaise, 0);
  assert.equal(low.quote.groups[0].items[0].netPaise, 10000);
  const eligible = await quoteOne([{ skuId: "CN1", quantity: 2 }]);
  assert.equal(eligible.quote.totalPaise, 18000);
  assert.equal(eligible.quote.counterDiscount.ruleId, draft.id);
  assert.equal(eligible.quote.counterDiscount.kind, "PERCENT");
  assert.equal(eligible.quote.counterDiscount.discountPaise, 2000);
  assert.equal(eligible.quote.groups[0].items[0].discountPaise, 2000);
  assert.equal(eligible.quote.groups[0].items[0].netPaise, 18000);
  const request = checkoutBody(eligible.saleIntentId, eligible.quote, [
    { kind: "CASH", amountPaise: 8000 },
    { kind: "CARD", amountPaise: 10000, reference: "SLIP-001" },
  ]);
  const sale = await pay(cashier, request);
  discountedInvoiceId = sale.invoiceId;
  assert.equal((await cashier("invoice", {}, {id:sale.invoiceId.toUpperCase()})).receiptId,sale.receiptId);
  for(const lang of ["hi","bn"]){
    const file=await cashier("pdf", {}, {id:sale.receiptId.toUpperCase(),query:{lang}});
    const input=Buffer.from(await file.arrayBuffer());
    const text=spawnSync("pdftotext",["-","-"],{input,encoding:"utf8"});
    assert.equal(text.status,0,text.stderr);
    assert.ok(text.stdout.includes(lang==="hi"?"वितरण":"বিতরণ"),text.stdout);
    assert.doesNotMatch(text.stdout,/HAND_OVER/);
  }
  assert.equal(sale.totalPaise, 18000);
  assert.equal(sale.changePaise, 0);
  assert.equal(sale.counterDiscount.discountPaise, 2000);
  assert.deepEqual(
    sale.tenders.map((t) => [t.kind, t.amountPaise, t.reference]),
    [
      ["CASH", 8000, undefined],
      ["CARD", 10000, "SLIP-001"],
    ],
  );
  assert.deepEqual(
    await read(
      "select amount::int amount,tender::int tender,card::int card from receipts where id=$1",
      sale.receiptId,
    ),
    { amount: 18000, tender: 18000, card: 10000 },
  );
  const tenderRows = (
    await db.query(
      "select seq,kind,amount::int amount,reference from receipt_tenders where receipt=$1 order by seq",
      [sale.receiptId],
    )
  ).rows;
  assert.deepEqual(tenderRows, [
    { seq: 1, kind: "CASH", amount: 8000, reference: null },
    { seq: 2, kind: "CARD", amount: 10000, reference: "SLIP-001" },
  ]);
  await assert.rejects(
    db.query("update receipt_tenders set amount=1 where receipt=$1", [sale.receiptId]),
    /Posted evidence/,
  );
  const saleJournal = (
    await db.query(
      "select debit,amount::int amount from journal where source=$1 and credit='Sales' order by debit",
      [sale.invoiceId],
    )
  ).rows;
  assert.deepEqual(saleJournal, [
    { debit: "Bank", amount: 10000 },
    { debit: "Cash", amount: 8000 },
  ]);
  assert.equal((await pay(cashier, request)).receiptId, sale.receiptId);
  const attempt = await quoteOne([{ skuId: "CN1", quantity: 2 }]);
  const baseReq = checkoutBody(attempt.saleIntentId, attempt.quote, [
    { kind: "CASH", amountPaise: 17000 },
  ]);
  await assert.rejects(pay(cashier, baseReq), { status: 422 });
  for (const tenders of [
    [{ kind: "CARD", amountPaise: 19000, reference: "SLIP-X" }],
    [
      { kind: "CASH", amountPaise: 5000 },
      { kind: "CASH", amountPaise: 13000 },
    ],
    [{ kind: "UPI", amountPaise: 18000 }],
    [{ kind: "CARD", amountPaise: 18000 }],
    [{ kind: "CARD", amountPaise: 0, reference: "SLIP-Z" }],
  ])
    await assert.rejects(
      pay(cashier, {
        ...baseReq,
        key: uuid(),
        body: { ...baseReq.body, tenders },
      }),
      { status: 422 },
    );
  const over = await pay(cashier, {
    ...baseReq,
    key: uuid(),
    body: {
      ...baseReq.body,
      tenders: [
        { kind: "CASH", amountPaise: 10000 },
        { kind: "CARD", amountPaise: 10000, reference: "SLIP-002" },
      ],
    },
  });
  assert.equal(over.totalPaise, 18000);
  assert.equal(over.changePaise, 2000);
  assert.deepEqual(
    (
      await db.query(
        "select debit,amount::int amount from journal where source=$1 and credit='Sales' order by debit",
        [over.invoiceId],
      )
    ).rows,
    [
      { debit: "Bank", amount: 10000 },
      { debit: "Cash", amount: 8000 },
    ],
  );
  const cardOnly = await quoteOne([{ skuId: "CN1", quantity: 1 }]);
  const cardSale = await pay(
    cashier,
    checkoutBody(cardOnly.saleIntentId, cardOnly.quote, [
      { kind: "CARD", amountPaise: 10000, reference: "SLIP-003" },
    ]),
  );
  assert.equal(cardSale.changePaise, 0);
  const cardJournal = (
    await db.query("select debit,credit,amount::int amount from journal where source=$1", [
      cardSale.invoiceId,
    ])
  ).rows;
  assert.ok(!cardJournal.some((j) => j.debit === "Cash"));
  assert.ok(
    cardJournal.some(
      (j) => j.debit === "Bank" && j.credit === "Sales" && j.amount === 10000,
    ),
  );
  // Three sales on this shift: cash drawer holds 8000 + 8000 + 0 = 16000.
  const expected = await drawerCash(shiftId);
  assert.equal(expected, 16000);
  await cashier("closeShift", countedDrawer(expected), { id: shiftId.toUpperCase(), version: 1 });
  const closed = (await admin("report")).counts.find((x) => x.id === shiftId);
  assert.equal(closed.shortage, 0);
  const control = await reconciled();
  assert.equal(control.ok, true);
  assert.equal(control.tender_drift, "0");
  assert.equal(control.cash_differences, "0");
  assert.equal(control.card_receipts, control.card_journal);
});

test("Fixed counter discount, separate pickup split and discounted refund", async () => {
  const rule = {
    locationId: "shop",
    kind: "AMOUNT",
    value: 1500,
    minimumPaise: 0,
    reason: "Fixed counter offer",
  };
  const prior = (await admin("counterDiscounts")).items.find(
    (x) => x.locationId === "shop",
  );
  await assert.rejects(
    admin("proposeCounterDiscount", { ...rule, previous: null }),
    { code: "STALE_VERSION" },
  );
  await assert.rejects(
    admin("proposeCounterDiscount", {
      ...rule,
      kind: "PERCENT",
      value: 1000,
      minimumPaise: 15000,
      previous: prior.previous,
    }),
    { code: "UNCHANGED" },
  );
  const percentAgain = await admin("proposeCounterDiscount", {
    locationId: "shop",
    kind: "PERCENT",
    value: 1100,
    minimumPaise: 15000,
    reason: "Temporary duplicate check",
    previous: prior.previous,
  });
  await controller("decideCounterDiscount", { approve: false }, percentAgain);
  const draft = await admin("proposeCounterDiscount", {
    ...rule,
    previous: prior.previous.toUpperCase(),
  });
  await controller("decideCounterDiscount", { approve: true }, draft);
  await openShift(50000);
  const mixed = await quoteOne(
    [
      { skuId: "CN1", quantity: 1 },
      { skuId: "CN2", quantity: 1 },
    ],
    "SEPARATE",
  );
  assert.equal(mixed.quote.totalPaise, 28500);
  assert.equal(mixed.quote.counterDiscount.kind, "AMOUNT");
  assert.equal(mixed.quote.counterDiscount.discountPaise, 1500);
  assert.deepEqual(
    mixed.quote.groups[0].items.map((i) => [i.discountPaise, i.netPaise]),
    [
      [500, 9500],
      [1000, 19000],
    ],
  );
  const split = await pay(
    cashier,
    checkoutBody(
      mixed.saleIntentId,
      mixed.quote,
      [
        { kind: "CASH", amountPaise: 10000 },
        { kind: "CARD", amountPaise: 20000, reference: "SLIP-PICKUP" },
      ],
      true,
    ),
  );
  assert.equal(split.fulfilmentStatus, "RESERVED");
  assert.equal(split.totalPaise, 28500);
  assert.equal(split.changePaise, 1500);
  const reserved = (
    await db.query(
      "select debit,credit,amount::int amount from journal where source=$1 order by debit",
      [split.invoiceId],
    )
  ).rows;
  assert.ok(
    reserved.some(
      (j) => j.debit === "Bank" && j.credit === "Advances" && j.amount === 20000,
    ),
  );
  assert.ok(
    reserved.some(
      (j) => j.debit === "Cash" && j.credit === "Advances" && j.amount === 8500,
    ),
  );
  const scan = await warehouse("inspectPickup", { proof: split.proof });
  const issued = await warehouse(
    "issuePickup",
    { proof: split.proof, confirmed: true },
    scan,
  );
  assert.equal(issued.state, "ISSUED");
  const partQuote = await quoteOne([{ skuId: "CN1", quantity: 2 }], "SEPARATE");
  assert.equal(partQuote.quote.totalPaise, 18500);
  const partSale = await pay(
    cashier,
    checkoutBody(
      partQuote.saleIntentId,
      partQuote.quote,
      [{ kind: "CASH", amountPaise: 18500 }],
      true,
    ),
  );
  const partScan = await warehouse("inspectPickup", { proof: partSale.proof });
  const part = await warehouse(
    "issuePickup",
    { proof: partSale.proof, confirmed: true, lines: [{ line: 1, quantity: 1 }] },
    partScan,
  );
  assert.equal(part.state, "PART_RELEASED");
  assert.equal(part.releasePaise, 9250);
  assert.equal(part.remainingPaise, 9250);
  assert.deepEqual(
    part.groups[0].items.map((i) => [i.discountPaise, i.netPaise]),
    [[750, 9250]],
  );
  const partNext = await warehouse("inspectPickup", { proof: part.proof });
  const partDone = await warehouse(
    "issuePickup",
    { proof: part.proof, confirmed: true },
    partNext,
  );
  assert.equal(partDone.state, "ISSUED");
  assert.equal(partDone.releasePaise, 9250);
  const earlier = await cashier("refund", {
    invoiceId: discountedInvoiceId,
    skuId: "CN1",
    quantity: 1,
    reason: "Returned discounted copy",
  });
  assert.equal(
    Number((await read("select amount from refunds where id=$1", earlier.id)).amount),
    9000,
  );
  await assert.rejects(controller("authorize", {}, earlier), {code:"CARD_EXCEPTION_REQUIRED"});
  await controller("authorize", {cardException:{reference:"REVIEW-SPLIT-001",reason:"Terminal reversal unavailable, no chargeback, cash exception approved",noCardRefund:true}}, {...earlier,id:earlier.id.toUpperCase()});
  assert.ok(await read("select id from journal where source=$1 and debit='Sales'", earlier.id));
  assert.equal(
    (await read("select approved from refunds where id=$1", earlier.id)).approved !== null,
    true,
  );
  const expected = await drawerCash(shiftId);
  assert.equal(expected, 68000);
  await cashier("closeShift", countedDrawer(expected), { id: shiftId, version: 1 });
  const closed = (await admin("report")).counts.find((x) => x.id === shiftId);
  assert.equal(closed.shortage, 0);
  // Disable the rule and confirm the loose cart returns to gross pricing.
  const latest = (await admin("counterDiscounts")).items.find(
    (x) => x.locationId === "shop",
  );
  const off = await admin("proposeCounterDiscount", {
    locationId: "shop",
    kind: "PERCENT",
    value: 0,
    minimumPaise: 0,
    reason: "End counter offer",
    previous: latest.previous,
  });
  await controller("decideCounterDiscount", { approve: true }, off);
  await openShift(0);
  const plain = await quoteOne([{ skuId: "CN1", quantity: 2 }]);
  assert.equal(plain.quote.totalPaise, 20000);
  assert.equal(plain.quote.counterDiscount, undefined);
  await cashier("closeShift", countedDrawer(0), { id: shiftId, version: 1 });
  const control = await reconciled();
  assert.equal(control.ok, true);
  assert.equal(control.tender_drift, "0");
  assert.equal(control.pickup_drift, "0");
  assert.equal(control.refund_drift, "0");
  assert.equal(control.cash_differences, "0");
  assert.equal(control.card_receipts, control.card_journal);
});
