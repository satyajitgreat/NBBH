import { overlappingCommands } from "./overlap.mjs";
import Excel from "exceljs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { call } from "../packages/api-client/index.ts";
assert.equal(process.env.APP_ENV, "test");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
after(() => db.end());
const users = JSON.parse(readFileSync(".local/test/users.json")),
  base = "http://127.0.0.1:" + (process.env.PORT || 4100);
async function sign(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body, id, key, query) => call(op, { base, token, id, body, key, query });
}
const a = await sign("admin"),
  b = await sign("controller"),
  staff = await sign("cashier");
const customer = {
  kind: "CUSTOMER",
  code: "NEW1",
  segment: "WHOLESALE",
  label: "New Market",
  contact: "",
  limitPaise: 20000,
  revision: 0,
};
const supplier = {
  kind: "SUPPLIER",
  code: "BOOKHOUSE",
  label: "Book House",
  contact: "",
  revision: 0,
};
const reason = "Reconciled with signed legacy statement";
async function stage(rows) {
  const { id } = await a("proposeBatch", {
    reference: randomUUID(),
    reason,
    rows,
  });
  const batch = (await b("controlDesk")).batches.find((r) => r.id === id);
  return (who = b, approve = true, key) =>
    who(
      "reviewBatch",
      { fingerprint: batch.fingerprint, approve, reason },
      id,
      key,
    );
}
test("a year-zero return window cannot enter the approval queue", async () => {
  await assert.rejects(stage([{kind:"WINDOW",reference:"INVALID-WINDOW",location:"shop",
    starts:"0000-01-01",days:5,late:"BLOCK"}]), {status:422});
});
test("directory changes require independent approval, reject stale revisions and hide data from cashiers", async () => {
  await assert.rejects(staff("seasonalReport"), { status: 403 });
  await assert.rejects(
    call("seasonalReport", {
      base,
      token: (
        await call("login", {
          base,
          body: { userId: "admin", password: users.admin },
        })
      ).token,
      query: { location: "shop", cutoff: "2099-01-01" },
    }),
    { code: "INVALID_PERIOD" },
  );
  await assert.rejects(staff("controlDesk"), { status: 403 });
  const publish = await stage([supplier, customer]);
  await assert.rejects(publish(a), { status: 403 });
  await publish();
  await assert.rejects(publish(), { status: 409 });
  const period={kind:"CUSTOMER",code:customer.code,end:"2000-01-01"};
  const prior=await a("partyStatement",{},undefined,undefined,period);
  assert.equal(prior.label,customer.code);
  const snap=await a("freezeStatement",{...period,opening:0,closing:0,previewDigest:prior.previewDigest});
  const stale = await stage([customer]);
  await assert.rejects(stale(), { code: "STALE_PARTY" });
  await stale(b, false);
  await (
    await stage([{ ...customer, label: "Revised Market", revision: 1 }])
  )();
  const revised=await a("partyStatement",{},undefined,undefined,period);
  assert.equal(revised.label,customer.code);
  assert.equal(revised.previewDigest,prior.previewDigest);
  await b("verifyStatement",{snapshot:snap.id,opening:0,closing:0,evidence:"Cutoff before first rename",approve:true});
  const desk = await a("controlDesk");
  assert.deepEqual(desk.forecast, []);
  assert.equal(
    desk.parties.find((r) => r.code === "NEW1").label,
    "Revised Market",
  );
  const alert = desk.alerts.find((r) => r.op === "controlDesk");
  assert.ok(alert);
  await a("reviewAlert", { reason }, alert.id);
  await assert.rejects(b("reviewAlert", { reason }, alert.id), { status: 409 });
});
test("controlled openings post once, reserve credit, reconcile stock and cap bank settlements", async () => {
  const ar = {
    kind: "AR",
    code: "NEW1",
    reference: "OLD01",
    amountPaise: 15000,
    location: "shop",
  };
  const ap = {
    kind: "AP",
    code: "BOOKHOUSE",
    reference: "OLD02",
    amountPaise: 21000,
    location: "shop",
  };
  const stock = {
    kind: "STOCK",
    code: "BK6",
    reference: "OLD03",
    amountPaise: 14000,
    quantity: 2,
    location: "shop",
  };
  await assert.rejects(stage([ar, { ...stock, amountPaise: 1 }]), { code: "OPENING_COST_MISMATCH" });
  await assert.rejects(stage([stock, { ...stock, reference: "OLD04" }]), { code: "DUPLICATE_STOCK" });
  await assert.rejects(stage([ar, { ...ap, reference: "old01" }]), { code: "DUPLICATE_ROWS" });
  // A whole-unit amount still needs to agree with the product at approval.
  const invalid = await stage([ar, { ...stock, amountPaise: 2 }]);
  await assert.rejects(invalid(), { code: "OPENING_COST_MISMATCH" });
  assert.equal((await db.query("select from opening_items")).rowCount, 0);
  const approve = await stage([ar, ap, stock]);
  const key = randomUUID();
  await Promise.all([approve(b, true, key), approve(b, true, key)]);
  assert.equal((await db.query("select from opening_items")).rowCount, 3);
  await assert.rejects((await stage([{ ...ar, reference: "OVER" }]))(), {
    code: "CREDIT_LIMIT",
  });
  const part = {
    kind: "PAYMENT",
    item: "OLD01",
    reference: "BANK01",
    amountPaise: 9000,
  };
  await (
    await stage([part, { ...part, reference: "BANK02", item: "OLD02" }])
  )();
  await assert.rejects((await stage([{ ...part, reference: "BANK03" }]))(), {
    code: "OVER_SETTLEMENT",
  });
  assert.deepEqual(
    (await a("controlDesk")).balances.map((x) => Number(x.balance)),
    [6000, 12000],
  );
  assert.equal((await db.query("select from invoices")).rowCount, 0);
  await assert.rejects(
    db.query("delete from opening_items where reference='OLD03'"),
  );
});

test("cash and bank opening revisions adjust only the difference, preserve review and do not create statement movements", async () => {
  const bank = {
    kind: "BANK",
    location: "shop",
    code: "Current",
    reference: "BANKPROOF",
    revision: 0,
    amountPaise: 400000,
  };
  const cash = {
    ...bank,
    kind: "CASH",
    code: "Reserve",
    amountPaise: 100000,
    reference: "VAULT01",
  };
  await assert.rejects(
    stage([bank, { ...bank, code: "CURRENT", reference: "ALIAS" }]),
    { code: "DUPLICATE_ACCOUNT" },
  );
  const seed = await stage([bank, cash]);
  await assert.rejects(seed(a), { code: "INDEPENDENT_REVIEW" });
  await seed();
  const revised = {
    ...bank,
    reference: "CORRECT01",
    amountPaise: 320000,
    revision: 1,
  };
  const stale = await stage([{ ...revised, reference: "STALE01" }]);
  await (
    await stage([revised])
  )();
  await assert.rejects(stale(), { code: "STALE_FUND" });
  const row = (await a("controlDesk")).funds.find((x) => x.kind === "BANK");
  assert.deepEqual(
    [row.amount, row.delta, row.revision],
    ["320000", "-80000", 2],
  );
  assert.equal(
    (await db.query("select from bank_book where source like 'OPENFUND:%'"))
      .rowCount,
    0,
  );
  assert.equal(
    (await db.query("select from journal where source like 'OPENFUND:%'"))
      .rowCount,
    3,
  );
  await assert.rejects(
    db.query("delete from treasury_openings where kind='CASH'"),
  );
  await assert.rejects(
    (
      await stage([
        { ...cash, reference: "NEW01", revision: 1, amountPaise: 0 },
        {
          ...revised,
          reference: "WRONG02",
          revision: 2,
          location: "A",
          amountPaise: 500,
        },
      ])
    )(),
    { code: "STALE_FUND" },
  );
  assert.equal(
    (await a("controlDesk")).funds.find((x) => x.kind === "CASH").revision,
    1,
  );
});

test("role-filtered help records no phrase or transaction and resolves only full requests", async () => {
  const counts = async () =>
    (
      await db.query(
        "select (select count(*) from commands) commands,(select count(*) from outbox) jobs,(select count(*) from journal) postings",
      )
    ).rows[0];
  const before = await counts();
  const health = (await a("controlDesk")).guide;
  if (process.env.NBBH_GUIDE_SOCKET === "1") {
    assert.equal(health.transport, "PRIVATE_SOCKET");
    if (process.env.NBBH_LOCAL_GUIDE_MODEL === "fixture-unavailable") {
      for (let i = 0; i < 3; i++)
        assert.equal(
          (await staff("staffGuide", { phrase: "Exchange" })).target,
          "Return",
        );
      const paused = (await a("controlDesk")).guide;
      assert.equal(paused.state, "PAUSED");
      assert.ok(paused.retry);
    }
  } else if (!process.env.NBBH_LOCAL_GUIDE_MODEL)
    assert.equal(health.state, "DISABLED");
  const guide = (phrase) => call("guestGuide", { base, body: { phrase } });
  assert.equal((await guide("मेरा ऑर्डर")).intent, "TRACK_OWN_ORDER");
  await assert.rejects(guide("show my bill and school profit"), {
    code: "OUT_OF_SCOPE",
  });
  assert.equal(
    (await staff("staffGuide", { phrase: "Exchange" })).target,
    "Return",
  );
  await assert.rejects(staff("staffGuide", { phrase: "sales report" }), {
    code: "FORBIDDEN",
  });
  assert.equal(
    (await a("staffGuide", { phrase: "school profit" })).intent,
    "schoolProfit",
  );
  const rows = (
    await db.query(
      "select * from audit where op in ('staffGuide','guestGuide')",
    )
  ).rows;
  assert.ok(rows.some((x) => x.ref === "schoolProfit"));
  assert.ok(!JSON.stringify(rows).includes("show my bill"));
  assert.deepEqual(await counts(), before);
});

test("worker rolls back failed job, reports the event and retries without duplicating it", async () => {
  await assert.rejects(staff("requestSweep", { reason }), { status: 403 });
  await db.query(`create sequence transient_attempt;
 create function fail_first_test_sweep() returns trigger language plpgsql as $$
 begin
 if new.op='requestSweep' and new.done is not null and nextval('transient_attempt')=1 then
 raise exception 'test only' using errcode='P9998';
 end if;
 return new;
 end $$;
 create trigger transient_sweep before update on outbox for each row execute function fail_first_test_sweep()`);
  const key = randomUUID();
  const result = await a("requestSweep", { reason }, undefined, key);
  await a("requestSweep", { reason }, undefined, key);
  let worker;
  for (let i = 0; i < 60; i++) {
    worker = (await a("controlDesk")).worker;
    if (
      worker.history.some((x) => x.code === "P9998") &&
      !worker.failures &&
      worker.pending === 0
    )
      break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.ok(!worker.stale && worker.completed);
  assert.equal(worker.failures, 0);
  assert.equal(worker.pending, 0);
  assert.ok(worker.history.some((x) => x.code === "P9998" && x.backlog >= 1));
  assert.equal(
    (
      await db.query(
        "select from outbox where resource=$1 and done is not null",
        [result.id],
      )
    ).rowCount,
    1,
  );
});

test("approved category and SKU windows limit replenishment and retire back to the base plan", async () => {
  const date = (n) =>
    new Date(Date.now() + 86400000 * n).toISOString().slice(0, 10);
  const baseRule = {
    kind: "CATEGORY",
    code: "books",
    location: "shop",
    reference: "CAT-1",
    starts: date(-1),
    ends: date(20),
    neededBy: date(12),
    threshold: 2,
    target: 10,
    pack: 4,
    minimum: 0,
    protected: 1,
    source: "PURCHASE",
    leadDays: 2,
    ceilingPaise: 1000000,
    preferred: "",
  };
  async function draft(units) {
    for (let i = 0; i < 70; i++) {
      const item = (await a("restock")).items.find((x) => x.skuId === "BK1");
      if (item?.purchase === units) return item;
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.fail("Expected purchase proposal " + units);
  }
  await assert.rejects(
    (
      await stage([{ ...baseRule, reference: "LATE-START", starts: date(11) }])
    )(),
    { code: "CHECK_RULE" },
  );
  const submit = await stage([baseRule]);
  await assert.rejects(submit(a), { code: "INDEPENDENT_REVIEW" });
  await submit();
  await draft(8);
  await assert.rejects((await stage([{ ...baseRule, reference: "CAT-2" }]))(), {
    code: "RULE_OVERLAP",
  });
  const sku = {
    ...baseRule,
    kind: "PLAN",
    code: "BK1",
    target: 15,
    pack: 6,
    reference: "SKU-1",
    ceilingPaise: 130000,
    preferred: "P2",
  };
  await (
    await stage([sku])
  )();
  // Standard valuation is 126,000, but the contracted purchase costs 144,000.
  const term = await a("proposePublisherTerm", {
    reference: "BK1-TERM", publisher: "P2", sku: "BK1", minimum: 1, maximum: 100,
    starts: date(-2), ends: date(30), fixedPaise: 8000, reason,
  });
  const { token: reviewer } = await call("login",{base,body:{userId:"controller", password:users.controller}});
  await call("reviewPublisherTerm",{base,token:reviewer,id:term.id,version:term.version,body:{approve:true,reason}});
  const next = await draft(18);
  const plan = await a("supplyPlan", undefined, next.id);
  assert.equal(plan.seasonal, sku.reference);
  const token = (
    await call("login", {
      base,
      body: { userId: "admin", password: users.admin },
    })
  ).token;
  await assert.rejects(
    call("submitRequisition", {
      base,
      token,
      id: next.id,
      version: next.revision,
      body: {
        quantity: 18,
        kind: "PURCHASE",
        planVersion: plan.version,
        expectedAt: new Date(Date.now() + 4 * 86400000).toISOString(),
        reason,
      },
    }),
    { code: "PURCHASE_LIMIT" },
  );
  await (
    await stage([{ kind: "END_PLAN", item: "SKU-1", reference: "END-1" }])
  )();
  await draft(8);
  const rules = (await a("controlDesk")).rules;
  assert.equal(rules.find((x) => x.reference === "SKU-1").state, "RETIRED");
  assert.ok(!(await a("restock")).items.some((x) => x.skuId === "BK4999"));
});

test("counter windows preserve earlier sales, use Kolkata midnight and reject overlapping start dates", async () => {
  const today = (
    await db.query(
      "select (now() at time zone 'Asia/Kolkata')::date::text today",
    )
  ).rows[0].today;
  const row = {
    kind: "WINDOW",
    reference: "BRANCH-TERMS",
    location: "shop",
    starts: today,
    days: 1,
    late: "BLOCK",
  };
  const approve = await stage([row]);
  await assert.rejects(approve(a), { code: "INDEPENDENT_REVIEW" });
  await approve();
  assert.ok(
    (await a("controlDesk")).windows.find((x) => x.reference === row.reference),
  );
  await assert.rejects((await stage([{ ...row, reference: "AGAIN" }]))(), {
    code: "CHECK_WINDOW",
  });
  await assert.rejects(
    (await stage([{ ...row, reference: "OLD", starts: "2000-01-01" }]))(),
    { code: "CHECK_WINDOW" },
  );
  const before = await db.query(
    "select * from counter_window_at('shop',now()-interval '1 day',now())",
  );
  assert.equal(before.rowCount, 0);
  const terms = (
    await db.query(
      `select w.* from (values (interval '47 hours 59 minutes'),(interval '48 hours')) t(age)
 cross join lateral counter_window_at('shop',($1::date+1)::timestamp at time zone 'Asia/Kolkata', (($1::date+1)::timestamp+t.age) at time zone 'Asia/Kolkata') w order by age`,
      [today],
    )
  ).rows;
  assert.deepEqual(
    terms.map((t) => t.late),
    [false, true],
  );
  assert.equal(terms[1].mode, "BLOCK");
});

test("corrections preserve both opening ledgers and void erroneous payments without inventing bank transactions", async () => {
  const revision = {
    kind: "REVISE_DUE",
    item: "OLD01",
    amountPaise: 11000,
    revision: 0,
    reference: "FIX-AR",
  };
  const adjust = await stage([revision]);
  await assert.rejects(adjust(a), { code: "INDEPENDENT_REVIEW" });
  await assert.rejects(
    (await stage([{ ...revision, reference: "TOO-LOW", amountPaise: 8999 }]))(),
    { code: "CHECK_REVISED_BALANCE" },
  );
  await adjust();
  await assert.rejects((await stage([{ ...revision, reference: "STALE" }]))(), {
    code: "STALE_OPENING",
  });
  await assert.rejects(
    (
      await stage([
        { ...revision, reference: "LIMIT", amountPaise: 50000, revision: 1 },
      ])
    )(),
    { code: "CREDIT_LIMIT" },
  );
  const ap = {
    ...revision,
    item: "OLD02",
    reference: "FIX-AP",
    amountPaise: 22000,
  };
  await (
    await stage([ap])
  )();
  const desk = await b("controlDesk");
  assert.deepEqual(
    desk.balances.map((x) => [
      x.revision,
      Number(x.initial),
      Number(x.balance),
    ]),
    [
      [1, 15000, 2000],
      [1, 21000, 13000],
    ],
  );
  const voidEntry = {
    kind: "VOID_PAYMENT",
    item: "BANK01",
    reference: "STOP01",
    amountPaise: 9000,
  };
  await assert.rejects((await stage([{ ...voidEntry, amountPaise: 1 }]))(), {
    code: "CHECK_OPENING_PAYMENT",
  });
  await (
    await stage([
      voidEntry,
      { ...voidEntry, item: "BANK02", reference: "STOP02" },
    ])
  )();
  await assert.rejects(
    (await stage([{ ...voidEntry, reference: "STOP03" }]))(),
    { code: "CHECK_OPENING_PAYMENT" },
  );
  const final = await b("controlDesk");
  assert.deepEqual(
    final.balances.map((x) => Number(x.balance)),
    [11000, 22000],
  );
  assert.deepEqual(
    final.settlements.map((x) => x.cancellation),
    ["STOP01", "STOP02"],
  );
  assert.equal(
    (
      await db.query(
        "select from mapped_book where source like 'OPENPAY:%' or source like 'OPENVOID:%'",
      )
    ).rowCount,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select from journal where source like 'OPENPAY:%' or source like 'OPENVOID:%'",
      )
    ).rowCount,
    4,
  );
  await assert.rejects(
    db.query("delete from opening_revisions where item='OLD01'"),
  );
});

test("bank-matched opening payment must be unmatched before voiding", async () => {
  const reference = "OPENMT01";
  await (
    await stage([
      { kind: "PAYMENT", reference, item: "OLD02", amountPaise: 4000 },
    ])
  )();
  const operator = async (userId) => {
    const { token } = await call("login", {
      base,
      body: { userId, password: users[userId] },
    });
    return (op, body, row = {}) =>
      call(op, { base, body, token, id: row.id, version: row.version });
  };
  const first = await operator("admin"),
    second = await operator("controller");
  const entry = (await a("bankDesk")).unmatched.find(
    (x) => x.reference === reference,
  );
  assert.equal(entry.direction, "OUT");
  const mapping = await first("mapBankEntries", {
    reason,
    account: "Shop",
    rail: "BANK",
    journalIds: [entry.journalId],
  });
  await second("reviewBankMap", { approve: true, reason }, mapping);
  await first("importBankStatement", {
    reference: "STMT-O",
    account: "Shop",
    rows: [
      {
        date: entry.date,
        reference,
        direction: "OUT",
        rail: "BANK",
        amountPaise: 4000,
      },
    ],
  });
  const row = (await a("bankDesk")).items.find(
    (x) => x.reference === reference,
  );
  await second(
    "reviewBankRow",
    { approve: true, reason, journalId: entry.journalId },
    row,
  );
  assert.equal(
    (await a("controlDesk")).settlements.find((x) => x.reference === reference)
      .matched,
    true,
  );
  const request = await stage([
    {
      kind: "VOID_PAYMENT",
      reference: "CANCEL-MATCHED",
      item: reference,
      amountPaise: 4000,
    },
  ]);
  await assert.rejects(request(), { code: "UNMATCH_FIRST" });
});

test("opening deposits apply only to matching balances, preserve cash and reverse under separate approval", async () => {
  const post = async (...rows) => (await stage(rows))();
  const before = async () =>
    Number(
      (
        await db.query(
          "select count(*) n from journal where debit in ('Cash','Bank') or credit in ('Cash','Bank')",
        )
      ).rows[0].n,
    );
  const n = await before();
  const due = (kind, code, reference, amountPaise) => ({
    kind,
    code,
    reference,
    amountPaise,
    location: "shop",
  });
  const use = (reference, advance, item, amountPaise) => ({
    kind: "APPLY_ADVANCE",
    reference,
    advance,
    item,
    amountPaise,
  });
  const undo = (reference, item, amountPaise) => ({
    kind: "VOID_ADVANCE",
    reference,
    item,
    amountPaise,
  });
  const baseline=(await a("report")).supplier;
  await post(
    { ...customer, code: "CARRY" },
    { ...supplier, code: "BOOK-CARRY" },
    due("AR", "CARRY", "OWE-C", 6000),
    due("AP", "BOOK-CARRY", "OWE-S", 9000),
    due("CUSTOMER_ADVANCE", "CARRY", "PRE-C", 4000),
    due("SUPPLIER_ADVANCE", "BOOK-CARRY", "PRE-S", 11000),
  );
  await assert.rejects(post(due("CUSTOMER_ADVANCE", "CARRY", "owe-c", 1)), {
    code: "PROOF_USED",
  });
  await assert.rejects(
    post(use("A1", "PRE-C", "OWE-C", 100), use("BAD", "PRE-C", "OWE-S", 100)),
    { code: "ADVANCE_MISMATCH" },
  );
  const balance = async (ref) => {
    const d = await a("controlDesk");
    return Number(
      [...d.balances, ...d.advances].find((x) => x.reference === ref).balance,
    );
  };
  assert.equal(await balance("PRE-C"), 4000);
  const imported=(await a("report")).supplier;
  assert.equal(imported.payablePaise,baseline.payablePaise+9000);
  assert.equal(imported.advancePaise,baseline.advancePaise+11000);
  await post(
    use("A1", "PRE-C", "OWE-C", 2500),
    use("A2", "PRE-S", "OWE-S", 9000),
  );
  assert.equal(await balance("PRE-C"), 1500);
  assert.equal(await balance("OWE-C"), 3500);
  assert.equal(await balance("PRE-S"), 2000);
  const applied=(await a("report")).supplier;
  assert.equal(applied.payablePaise,baseline.payablePaise);
  assert.equal(applied.advancePaise,baseline.advancePaise+2000);
  const workbook=new Excel.Workbook();
  await workbook.xlsx.load(Buffer.from(await (await a("excel")).arrayBuffer()));
  const findRow=(sheet,ref)=>workbook.getWorksheet(sheet).getSheetValues().find(r=>r?.[2]===ref);
  assert.deepEqual(workbook.getWorksheet("Credit balances").getSheetValues().find(r=>r?.[1]==="CARRY").slice(2,6),[200,35,0,165]);
  assert.deepEqual(findRow("Credit ageing","OWE-C").slice(4,12),[35,0,0,0,0,0,0,35]);
  assert.deepEqual(workbook.getWorksheet("Party statements").getSheetValues().filter(r=>r?.[1]==="CARRY").map(r=>r[8]),[60,35]);
  assert.deepEqual(findRow("Supplier balances","OWE-S").slice(4,9),[90,0,90,0,"AP"]);
  assert.deepEqual(findRow("Supplier prepayments","PRE-S").slice(3,6),[110,20,"SUPPLIER_ADVANCE"]);
  const books = await a("financialBooks");
  assert.equal(
    books.accounts.find(
      (x) => x.name === "CustomerDeposit" && x.kind === "Liability",
    ).closing,
    -1500,
  );
  assert.equal(
    books.accounts.find(
      (x) => x.name === "SupplierPrepayment" && x.kind === "Asset",
    ).closing,
    2000,
  );
  assert.equal(books.assets, books.liabilities + books.equity);
  assert.equal(await balance("OWE-S"), 0);
  await assert.rejects(post(use("OVER", "PRE-S", "OWE-S", 1)), {
    code: "OVER_SETTLEMENT",
  });
  await assert.rejects(post(undo("ERR", "PRE-C", 4000)), {
    code: "CHECK_ADVANCE",
  });
  await post(undo("VOID-A1", "A1", 2500), undo("VOID-C", "PRE-C", 4000));
  await assert.rejects(post(undo("TWICE", "A1", 2500)), {
    code: "CHECK_ADVANCE",
  });
  assert.equal(await balance("OWE-C"), 6000);
  assert.equal(await balance("PRE-C"), 0);
  const account=(kind,code,filters={},actor=a)=>actor("partyStatement",{},undefined,undefined,{kind,code,...filters});
  const ar=await account("CUSTOMER","CARRY");
  const ap=await account("SUPPLIER","BOOK-CARRY");
  assert.equal(ar.closing,6000);
  assert.equal(ar.expected,ar.closing);
  assert.equal((await account("SUPPLIER","BOOK-CARRY",{end:"2099-01-01"})).expected,ap.closing);
  assert.equal((await account("SUPPLIER","BOOK-CARRY",{end:"2000-01-01"})).expected,null);
  assert.equal(ap.expected,ap.closing);
  assert.equal(ap.closing,-2000);
  assert.equal(ar.entries.find(e=>e.reference==="A1").change,0);
  assert.equal(ap.entries.find(e=>e.reference==="A2").change,0);
  assert.equal(ar.revisions[0].label,"New Market");
  assert.equal(ap.revisions[0].label,"Book House");
  assert.equal((await account("SUPPLIER","BOOK-CARRY",{start:"2099-01-01"})).opening,-2000);
  assert.equal((await account("CUSTOMER","CARRY",{end:"2000-01-01"})).closing,0);
  await assert.rejects(account("CUSTOMER","CARRY",{},staff),{status:403});
  await assert.rejects(account("CUSTOMER","BOOK-CARRY"),{status:404});
  await assert.rejects(account("SUPPLIER","BOOK-CARRY",{start:"2026-01-31",end:"2026-01-01"}),{status:422});
  assert.equal(await before(), n);
});

test("frozen statements require a different reviewer, matching cutoff and unchanged posting detail",async()=>{
  const key=randomUUID(),query={kind:"CUSTOMER",code:"CARRY"},period={...query,end:"2000-01-01",opening:0,closing:0};
  const preview=await a("partyStatement",{},undefined,undefined,{...query,end:period.end});
  assert.equal(preview.label,query.code);
  period.previewDigest=preview.previewDigest;
  await assert.rejects(a("freezeStatement",{...period,previewDigest:"0".repeat(64)}),{code:"RELOAD_STATEMENT"});
  const get=(actor,snapshot)=>actor("statementArchive",{},undefined,undefined,{...query,snapshot});
  await assert.rejects(staff("freezeStatement",period),{status:403});
  await assert.rejects(a("freezeStatement",{...period,end:"2099-01-01"}),{code:"COMPLETED_DAY_REQUIRED"});
  await assert.rejects(a("freezeStatement",{...period,closing:1}),{code:"RELOAD_STATEMENT"});
  const {id}=await a("freezeStatement",period,undefined,key);
  assert.equal((await a("freezeStatement",period,undefined,key)).id,id);
  const review={snapshot:id,opening:0,closing:0,evidence:"Manual book 31",approve:true};
  await assert.rejects(a("verifyStatement",review),{code:"INDEPENDENT_REVIEW"});
  await assert.rejects(b("verifyStatement",{...review,opening:1}),{code:"CUTOFF_BALANCE_MISMATCH"});
  await assert.rejects(get(staff,id),{status:403});
  await assert.rejects(a("statementArchive",{},undefined,undefined,{...query,code:"OTHER",snapshot:id}),{status:404});
  const before=await get(b,id.toUpperCase());
  assert.equal(before.records[0].own,false);
  assert.equal(before.records[0].approved,null);
  await b("verifyStatement",review);
  await assert.rejects(b("verifyStatement",review),{code:"ALREADY_REVIEWED"});
  const after=await get(a,id);
  assert.equal(after.records[0].approved,true);
  assert.deepEqual(after.report,before.report);
  await assert.rejects(db.query("delete from statement_snapshots where id=$1",[id]));
  await assert.rejects(db.query("update statement_verifications set approved=false where id=$1",[id]));
  // Simulate a saved report predating a correction without editing any ledger.
  const stale=randomUUID();
  await db.query("insert into statement_snapshots(id,maker,report) values($1,'admin',$2)",[stale,{...before.report,label:"Prior name"}]);
  await assert.rejects(b("verifyStatement",{...review,snapshot:stale}),{code:"CUTOFF_CHANGED"});
  await b("verifyStatement",{...review,snapshot:stale,approve:false});
  assert.equal((await get(a,stale)).records.find(r=>r.id===stale).approved,false);
});

test("legacy edition observations page without exposing them as verified stock",async()=>{
  const {items}=await a("editionHistory",undefined,"BK3");
  const legacy=items.find(r=>r.recipe==="A-5-Hindi");
  const sample={recipe:legacy.recipe,title:legacy.title,pricePaise:legacy.pricePaise,quantity:legacy.quantity,
    listRef:"Archival class 5 page 3",copyRef:"Library 001",edition:"2024",copyEdition:"2024"};
  const observation=await a("observeEdition",sample,"BK3");
  assert.equal(observation.status,"INCOMPLETE");
  await b("reviewEdition",{accepted:false,reason:"Original publication lacks edition"},observation.id.toUpperCase());
  await assert.rejects(staff("editionChecks"),{status:403});
  const read=(query={})=>b("editionChecks",undefined,undefined,undefined,{skuId:"BK3",...query});
  assert.equal((await read()).items.length,0);
  await assert.rejects(read({cursor:"abc"}),{code:"INVALID_CURSOR"});
  await db.query("begin");
  try{
    await db.query(`insert into edition_observations(id,recipe,sku,maker,snapshot,evidence,outcome,differences)
      select gen_random_uuid(),recipe,sku,maker,snapshot,evidence||jsonb_build_object('copyRef','Library '||n),outcome,differences
      from edition_observations cross join generate_series(2,52) n where id=$1`,[observation.id]);
    // Exercise the real query on this connection, then discard the synthetic page.
    const {sales}=await import("../dist/apps/api/sales.js");
    const {sql}=await import("../dist/apps/api/core.js");
    const page=cursor=>sales(sql(db),"editionChecks",{loc:"shop"},{},"",0,"",{skuId:"BK3",cursor});
    const first=await page(),last=await page(first.nextCursor);
    assert.equal(first.items.length,50);
    assert.equal(last.items.length,1);
    assert.equal(last.nextCursor,null);
    assert.equal(new Set([...first.items,...last.items].map(r=>r.id)).size,51);
  }finally{await db.query("rollback")}
});

test("IST cutoff carries earlier amounts, includes the last instant and detects offsetting corrections",async()=>{
  const {statement,archive}=await import("../dist/apps/api/partyStatement.js");
  const {sql}=await import("../dist/apps/api/core.js");
  const ctx=sql(db),period={kind:"CUSTOMER",code:"CARRY",start:"2000-01-02",end:"2000-01-02"};
  await db.query("begin");
  try{
    const post=async(ref,stamp,amount,credit=false)=>{
      await db.query(`insert into opening_items(reference,batch,kind,code,loc,amount)
        select $1,batch,'AR','CARRY','shop',$2 from opening_items where code='CARRY' limit 1`,[ref,amount]);
      await db.query(`insert into journal(loc,source,debit,credit,amount,at)
        values('shop',$1,$2,$3,$4,$5)`,["OPENITEM:"+ref,credit?"Opening":"Receivable",credit?"Receivable":"Opening",amount,stamp]);
    };
    await post("day0","2000-01-01T18:29:59.999Z",125);
    await post("day1","2000-01-01T18:30:00Z",250);
    await post("day2","2000-01-02T18:29:59.999999Z",300);
    await post("day3","2000-01-02T18:30:00Z",999);
    const saved=await statement(ctx,period);
    assert.deepEqual(saved.entries.map(e=>e.reference),["day1","day2"]);
    assert.deepEqual([saved.opening,saved.closing],[125,675]);
    const freeze=()=>archive(ctx,"freezeStatement","admin",{...period,opening:125,closing:675,previewDigest:saved.previewDigest});
    const check=snapshot=>archive(ctx,"verifyStatement","controller",{snapshot,opening:125,closing:675,evidence:"External statement",approve:true});
    const approved=await freeze();
    await check(approved.id);
    const pending=await freeze();
    await post("late1","2000-01-02T10:00:00Z",75);
    await post("late2","2000-01-02T10:01:00Z",75,true);
    assert.equal((await statement(ctx,period)).closing,675);
    await assert.rejects(freeze(),{code:"RELOAD_STATEMENT"});
    await assert.rejects(check(pending.id),{code:"CUTOFF_CHANGED"});
    const frozen=await archive(ctx,"statementArchive","admin",{kind:"CUSTOMER",code:"CARRY",snapshot:approved.id});
    const {previewDigest,...archived}=saved;
    assert.match(previewDigest,/^[a-f0-9]{64}$/);
    assert.deepEqual(frozen.report,archived);
  }finally{await db.query("rollback")}
});

test("10,000 simultaneous postings preserve journal order and exact cutoff totals, overflow requires a narrower range",async()=>{
  const {statement,archive}=await import("../dist/apps/api/partyStatement.js");
  const {sql}=await import("../dist/apps/api/core.js");
  const ctx=sql(db),period={kind:"CUSTOMER",code:"CARRY",start:"1999-01-01",end:"1999-01-01"};
  await db.query("begin");
  try{
    const add=async(first,last)=>db.query(`
      with batch as (select batch from opening_items where code='CARRY' limit 1),
      inserted as (
        insert into opening_items(reference,batch,kind,code,loc,amount)
        select 'MASS-'||n,batch,'AR','CARRY','shop',101 from batch cross join generate_series($1::int,$2::int) n
        returning reference,amount
      )
      insert into journal(loc,source,debit,credit,amount,at)
      select 'shop','OPENITEM:'||reference,'Receivable','Opening',amount,'1999-01-01T08:00:00Z' from inserted`,[first,last]);
    await add(1,10000);
    const report=await statement(ctx,period);
    assert.equal(report.entries.length,10000);
    assert.equal(report.closing,1010000);
    assert.equal(new Set(report.entries.map(e=>e.reference)).size,10000);
    const values={opening:0,closing:1010000,previewDigest:report.previewDigest};
    const {id}=await archive(ctx,"freezeStatement","admin",{...period,...values});
    await archive(ctx,"verifyStatement","controller",{...values,snapshot:id,evidence:"Synthetic volume check",approve:true});
    await add(10001,10001);
    await assert.rejects(statement(ctx,period),{code:"NARROW_REPORT_DATES"});
    await assert.rejects(archive(ctx,"freezeStatement","admin",{...period,...values}),{code:"NARROW_REPORT_DATES"});
    const saved=await archive(ctx,"statementArchive","admin",{kind:period.kind,code:period.code,snapshot:id});
    assert.deepEqual(saved.report.entries,report.entries);
  }finally{await db.query("rollback")}
});

test("opening advances settle current invoices once, respect party and location, and reverse without bank entries", async () => {
  const actor = async (userId) => {
    const { token } = await call("login", {
      base,
      body: { userId, password: users[userId] },
    });
    return (op, body, row = {}) =>
      call(op, { base, token, body, id: row.id, version: row.version });
  };
  const admin = await actor("admin"),
    controller = await actor("controller"),
    warehouse = await actor("warehouse");
  const post = async (...rows) => (await stage(rows))();
  const lines = [
    { skuId: "BK30", quantity: 2 },
    { skuId: "BK135", quantity: 1 },
  ];
  const po = await admin("purchase", {
    reference: "CURRENT-PO",
    publisher: "P31",
    destination: "shop",
    expectedAt: new Date(Date.now() + 86400000).toISOString(),
    lines,
  });
  const signed = await controller("signPurchase", {}, po);
  const bill = await admin(
    "matchInvoice",
    {
      reference: "BILL-CURRENT",
      invoiceDate: "2026-12-01",
      lines: lines.map((x) => ({ ...x, unitPaise: 7000 })),
    },
    signed,
  );
  const due = (kind, code, reference, amountPaise, location = "shop") => ({
    kind,
    code,
    reference,
    amountPaise,
    location,
  });
  await post(
    { ...customer, code: "CURRENT", limitPaise: 50000 },
    due("CUSTOMER_ADVANCE", "CURRENT", "DEPOSIT", 15000),
    due("SUPPLIER_ADVANCE", "P31", "PREPAY", 40000),
    due("SUPPLIER_ADVANCE", "P31", "OTHER-LOC", 4000, "warehouse"),
  );
  const apply = (reference, advance, item, amountPaise) => ({
    kind: "APPLY_INVOICE",
    reference,
    advance,
    item,
    amountPaise,
  });
  const usePo = apply("TO-PO", "PREPAY", "CURRENT-PO", 14000);
  await assert.rejects(post(usePo), { code: "MATCHED_PURCHASE_REQUIRED" });
  const matched = await warehouse(
    "acceptGoods",
    { reference: "CURRENT-GRN", lines },
    bill,
  );
  assert.equal(matched.state, "MATCHED");
  const draft = await admin("tradeDraft", {
    debtor: "CURRENT",
    channel: "WHOLESALE",
    authority: "NONE",
    dueDate: "2026-12-01",
    reference: "CURRENT-SALE",
    proof: "CURRENT-PROOF",
    lines: [{ skuId: "BK30", quantity: 1, unitPaise: 10000, costPaise: 7000 }],
  });
  const sale = await controller("tradeConfirm", {}, draft);
  const useSale = apply("TO-SALE", "DEPOSIT", "CURRENT-SALE", 9000);
  const outstanding = async () =>
    Number(
      (
        await db.query("select outstanding from exposure where id=$1", [
          sale.id,
        ])
      ).rows[0].outstanding,
    );
  const payable = async () =>
    Number(
      (
        await db.query("select balance from purchase_balances where id=$1", [
          po.id,
        ])
      ).rows[0].balance,
    );
  const liquid = async () =>
    (
      await db.query(
        "select from journal where debit in ('Cash','Bank') or credit in ('Cash','Bank')",
      )
    ).rowCount;
  const before = await liquid();
  await assert.rejects(
    post(useSale, { ...usePo, advance: "OTHER-LOC", amountPaise: 100 }),
    { code: "ADVANCE_MISMATCH" },
  );
  assert.equal(await outstanding(), 10000);
  await assert.rejects(post({ ...useSale, advance: "PREPAY" }), {
    code: "ADVANCE_MISMATCH",
  });
  const verifyPayables = async () => {
    const { valuation } = await a("returnInventory");
    const { supplier } = await a("report");
    assert.equal(valuation.payable, supplier.payablePaise - supplier.creditPaise);
    assert.equal(valuation.payableLedger, valuation.payable);
  };
  await verifyPayables();
  const beforeApply=(await a("report")).supplier;
  await post(usePo, useSale);
  const afterApply=(await a("report")).supplier;
  assert.equal(afterApply.payablePaise,beforeApply.payablePaise-14000);
  assert.equal(afterApply.advancePaise,beforeApply.advancePaise-14000);
  assert.equal(await outstanding(), 1000);
  assert.equal(await payable(), 7000);
  const verifyAccounts = async ()=>{
    await verifyPayables();
    for(const [kind,code,closing] of [["SUPPLIER","P31",-23000],["CUSTOMER","CURRENT",-5000]]){
      const report=await a("partyStatement",{},undefined,undefined,{kind,code});
      assert.equal(report.closing,closing);
      assert.equal(report.expected,closing);
      assert.equal(report.entries.filter(e=>e.activity==="APPLY_INVOICE").length,1);
    }
  };
  await verifyAccounts();
  await assert.rejects(
    admin("reverseInvoice", { splitId: null, reason }, matched),
    { code: "RESOLVE_PAYMENTS_FIRST" },
  );
  await assert.rejects(
    post({ ...useSale, reference: "OVER-CURRENT", amountPaise: 1001 }),
    { code: "OVER_SETTLEMENT" },
  );
  await assert.rejects(
    post({ ...usePo, reference: "OVER-PO", amountPaise: 7001 }),
    { code: "OVER_SETTLEMENT" },
  );
  const reverse = (x) => ({
    kind: "VOID_ADVANCE",
    reference: "VOID-" + x.reference,
    item: x.reference,
    amountPaise: x.amountPaise,
  });
  await post(reverse(usePo), reverse(useSale));
  assert.deepEqual((await a("report")).supplier,beforeApply);
  await verifyAccounts();
  assert.equal(await payable(), 21000);
  assert.equal(await outstanding(), 10000);
  const contenders = await Promise.all(
    ["ONE", "TWO"].map((reference) => stage([{ ...useSale, reference }])),
  );
  const outcomes = await Promise.allSettled(
    contenders.map((approve) => approve()),
  );
  assert.equal(outcomes.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(
    outcomes.find((x) => x.status === "rejected").reason.code,
    "OVER_SETTLEMENT",
  );
  assert.equal(await outstanding(), 1000);
  assert.equal(before, await liquid());
  await post({ ...usePo, reference: "FINAL-PO" });
  const entries = (await a("controlDesk")).advances;
  assert.equal(
    Number(entries.find((x) => x.reference === "DEPOSIT").balance),
    6000,
  );
  assert.equal(
    Number(entries.find((x) => x.reference === "PREPAY").balance),
    26000,
  );
  assert.equal(
    entries.find((x) => x.reference === "TO-PO").cancellation,
    "VOID-TO-PO",
  );
  assert.equal(await liquid(), before);
  const wb = new Excel.Workbook();
  await wb.xlsx.load(await a("excel").then((x) => x.arrayBuffer()));
  const register = wb.getWorksheet("Carried advances").getSheetValues();
  assert.deepEqual(wb.getWorksheet("Party statements").getSheetValues().filter(r=>r?.[1]==="CURRENT").map(r=>r[8]),[100,10,100,10]);
  const applied = register.find((x) => x?.[1] === "TO-PO");
  assert.equal(applied[8], "CURRENT-PO");
  assert.equal(applied[14], "VOID-TO-PO");
  assert.equal(applied[17], "controller");
  assert.equal(register.find((x) => x?.[1] === "PREPAY")[6], 260);
});

test("incident stop fences approvals, requires evidence and independent reopening",async()=>{
 const actor=async(userId)=>{
 const {token}=await call("login",{base,body:{userId,password:users[userId]}});
 return (action,row,extra={},key)=>call("changeGate",{base,token,id:row.id,version:row.version,key,body:{action,evidence:randomUUID(),reason,...extra}});
 };
 const submit=await actor("admin"),review=await actor("controller");
 const first=await a("gateStatus"),key=randomUUID(),proof={evidence:"INC-STOP"};
 await assert.rejects(staff("gateStatus"),{status:403});
 const approve=await stage([{...customer,code:"RESUMED"}]);
 const hold=await submit("STOP",first,proof,key);
 assert.equal(hold.mode,"HOLD");
 await assert.rejects(approve(),{code:"SERVICE_PAUSED"});
 await assert.rejects(submit("REQUEST_OPEN",first),{code:"STALE_VERSION"});
 await assert.rejects(submit("REQUEST_OPEN",hold,{evidence:"inc-stop"}),{code:"PROOF_USED"});
 const pending=await submit("REQUEST_PICKUP",hold);
 await assert.rejects(submit("ACCEPT",pending,{reconciled:true}),{code:"INDEPENDENT_REVIEW"});
 await assert.rejects(review("ACCEPT",pending),{code:"INTEGRITY_REVIEW_REQUIRED"});
 const rejected=await review("DECLINE",pending);
 assert.equal(rejected.mode,"HOLD");
 const reopened=await review("ACCEPT",await submit("REQUEST_OPEN",rejected),{reconciled:true});
 assert.equal(reopened.mode,"OPEN");
 await submit("STOP",first,proof,key);
 const current=await a("gateStatus");
 assert.equal(current.version,reopened.version);
 assert.equal(current.history[0].reconciled,true);
 await approve();
 await assert.rejects(db.query("delete from service_gate_log"));
});

test("Statement snapshot retries preserve the original decision, maker and command", async () => {
  const code = "SNAP" + randomUUID().slice(0, 8).toUpperCase();
  await (await stage([{ ...customer, code }]))();
  const cutoff = { kind: "CUSTOMER", code, end: "2000-01-01" };
  const {previewDigest} = await a("partyStatement", {}, undefined, undefined, cutoff);
  const period = { ...cutoff, opening: 0, closing: 0, previewDigest };
  const count = async (query, param) => Number((await db.query(query, [param])).rows[0].count);
  const once = async (op, actor, body, other) => {
    const key = randomUUID();
    const [one, two] = await overlappingCommands(db, key, () => actor(op, body, undefined, key));
    assert.equal(one.id, two.id);
    assert.equal(await count("select count(*) from commands where key=$1", key), 1);
    const events = await db.query("select 1 from outbox where resource=$1 and op=$2", [one.id, op]);
    assert.equal(events.rowCount, 1);
    await assert.rejects(other(op, body, undefined, key), { status: 403 });
    await assert.rejects(actor(op, { ...body, opening: 1 }, undefined, key), { code: "KEY_REUSED" });
    const lock = await db.query(
      "select pg_try_advisory_xact_lock(hashtextextended($1,0)) as free", [key],
    );
    assert.equal(lock.rows[0].free, true, "the API must release the session lock after replay and denial");
    return one.id;
  };
  await assert.rejects(call("freezeStatement", {base, body:period}), {status:401});
  await assert.rejects(staff("freezeStatement", period), {status:403});
  const id = await once("freezeStatement", a, period, b);
  assert.equal(await count("select count(*) from statement_snapshots where report->>'code'=$1", code), 1);
  const decision = { snapshot:id, opening:0, closing:0, evidence:"Independent register 031", approve:true };
  await assert.rejects(a("verifyStatement", decision), {code:"INDEPENDENT_REVIEW"});
  assert.equal(await once("verifyStatement", b, decision, a), id);
  assert.equal(await count("select count(*) from statement_verifications where id=$1", id), 1);
  const query = {kind:period.kind,code,snapshot:id};
  const stored = await a("statementArchive", {}, undefined, undefined, query);
  assert.equal(stored.records[0].approved, true);
  assert.equal(stored.records[0].own, true);
  assert.equal(stored.report.closing, 0);
});
