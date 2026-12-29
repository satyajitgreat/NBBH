import { test } from "node:test";
import assert from "node:assert/strict";
import { bankReview, compare, weeks } from "../scripts/operating-review.mjs";
import { target } from "../database/target.mjs";
import pg from "pg";
test("bank batch balances fees, holds conflicts and rejects duplicate payment IDs", () => {
  const row = {
    bankReference: "UTR",
    settlement: "day",
    feePaise: 10,
    netPaise: 1990,
    paymentIds: ["p1", "p2"],
  };
  const records = row.paymentIds.map((payment_id) => ({
    payment_id,
    amount: "1000",
    settlement: "day",
    status: "BANK_REVIEW",
  }));
  const run = (rows = [row]) => compare(JSON.stringify(rows), records);
  assert.equal(run().balanced, true);
  assert.throws(() => run([row, row]));
  assert.throws(() => run([{ ...row, paymentIds: ["p1", "p1"] }]));
  assert.equal(run([{ ...row, netPaise: 1989 }]).balanced, false);
  assert.equal(
    run([{ ...row, paymentIds: ["p1"], netPaise: 990 }]).issues[0].reason,
    "MISSING_BANK_ROW",
  );
  const source = Buffer.from(JSON.stringify([row]));
  assert.deepEqual(compare(source, records), run());
  assert.throws(() => compare(source.toString().replace('"feePaise":10','"feePaise":50,"feePaise":10'), records), /Duplicate JSON/);
  assert.throws(() => compare(source.toString().replace('"feePaise":10','"feePaise":10.00000000000000001'), records), /exact integer/);
  assert.throws(() => compare(Buffer.from([0xff]), records));
  assert.throws(() => compare(source, records.concat(records)), /Duplicate evidence/);
  for (const status of ["REVERSAL","EVENT_CONFLICT","AWAITING_SETTLEMENT"]) {
    const extra = {payment_id:"other",settlement:null,status};
    assert.equal(compare(source, [...records,extra]).issues[0].reason, status);
  }
  records[0].status = "REVERSAL";
  assert.equal(run().issues[0].reason, "REVERSAL");
});
test("bank comparison uses the conflict and deadline aware payment desk", async () => {
  assert.equal(process.env.APP_ENV, "test");
  const c = new pg.Client(target().config);
  await c.connect();
  try {
    await c.query(`create temp table payment_review as select 'p'::text payment_id, 100 amount, 'S'::text settlement, 'BANK_REVIEW'::text status;
      create temp table payment_status as select * from payment_review`);
    const raw = Buffer.from(JSON.stringify([{settlement:"S",bankReference:"B",feePaise:0,netPaise:100,paymentIds:["p"]}]));
    assert.equal((await bankReview(c,raw)).balanced,true);
    for(const status of ["EVENT_CONFLICT","LATE_OR_CLOSED"]) {
      await c.query("update payment_status set status=$1",[status]);
      const report = await bankReview(c,raw);
      assert.equal(report.balanced,false);
      assert.equal(report.issues[0].reason,status);
    }
  } finally {
    await c.end();
  }
});
test("104 weeks use Kolkata calendar, exclude current day and isolate locations", async () => {
  if (process.env.APP_ENV !== "test") throw Error("test only");
  const c = new pg.Client(target().config);
  await c.connect();
  try {
    await c.query(`create temp table invoices(id int,loc text);
 create temp table cost_history(invoice int,sku text,at timestamptz,units int);
 insert into invoices values (1,'X'),(2,'Y');
 insert into cost_history values (1,'SKU','2024-01-01T18:29:59Z',4),(1,'SKU','2024-01-01T18:30:00Z',5),
 (1,'SKU','2024-01-01T18:29:58Z',-3),(2,'SKU','2024-01-01T18:29:59Z',2),
 (1,'SKU',(date '2024-01-02'-728 + time '00:00') at time zone 'Asia/Kolkata',6)`);
    const [head, line] = (await weeks(c, "2024-01-02", "X")).trim().split("\n");
    assert.equal(head.split(",").length, 106);
    const row = line.split(",");
    assert.equal(row.at(-1), "4");
    assert.equal(row[2], "6");
    await assert.rejects(weeks(c, "2024-01-02", "UNKNOWN"));
    await assert.rejects(weeks(c, "0000-01-01", "X"), {name:"ZodError"});
  } finally {
    await c.end();
  }
});
