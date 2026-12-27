import { test } from "node:test";
import assert from "node:assert/strict";
import { compare, weeks } from "../scripts/operating-review.mjs";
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
  records[0].status = "REVERSAL";
  assert.equal(run().issues[0].reason, "REVERSAL");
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
  } finally {
    await c.end();
  }
});
