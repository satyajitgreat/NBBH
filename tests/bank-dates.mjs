import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool, sql } from "../dist/apps/api/core.js";
import { finance } from "../dist/apps/api/finance.js";
import { bank } from "../dist/apps/api/bank.js";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");

test("bank evidence cannot predate the statement booking day in India", async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const db = sql(client),
      maker = { uid: "admin" },
      reviewer = { uid: "controller" };
    const { today, tomorrow } = await db.one(
      `select d::text today,(d+1)::text tomorrow from
        (select (now() at time zone 'Asia/Kolkata')::date d) dates`,
    );
    const entry = (date, direction = "IN") => ({
      reference: randomUUID(),
      rail: "UPI",
      amountPaise: 100,
      direction,
      date,
    });
    const submit = (rows) =>
      finance(
        db,
        "importBankStatement",
        maker,
        {
          reference: randomUUID(),
          account: "Counter",
          rows,
        },
        "",
        0,
      );
    const counts = () =>
      db.one(
        "select (select count(*) from bank_batches) batches,count(*) as entries from bank_rows",
      );
    const before = await counts();
    const future = { status: 422, code: "FUTURE_BANK_DATE" };
    for (const direction of ["IN", "OUT"])
      await assert.rejects(
        submit([entry(today), entry(tomorrow, direction)]),
        future,
      );
    await assert.rejects(submit([entry("0000-01-01")]), { status: 422 });
    assert.deepEqual(await counts(), before);
    const current = await submit([entry(today), entry(today, "OUT")]);
    assert.equal(
      (
        await db.one(
          "select count(*)::int n from bank_rows where batch_id=$1",
          current.id,
        )
      ).n,
      2,
    );

    // Previously imported future rows can be declined, never matched early.
    const id = randomUUID();
    await db.all(
      "insert into bank_rows values($1,$2,$3,'BANK','IN',$4,100,null)",
      id,
      current.id,
      tomorrow,
      randomUUID(),
    );
    const review = (op, body, actor = reviewer) =>
      finance(
        db,
        op,
        actor,
        { reason: "Check statement date", ...body },
        id,
        1,
      );
    await assert.rejects(review("reviewBankRow", { approve: true }, maker), {
      status: 403,
    });
    await assert.rejects(
      review("reviewBankRow", { approve: true, journalId: "1" }),
      future,
    );
    await assert.rejects(
      review("matchSettlement", { journalIds: ["1", "2"] }),
      future,
    );
    await assert.rejects(
      review("splitBankMatch", {
        portions: [{ journalId: "1", amountPaise: 100 }],
      }),
      future,
    );
    const declined = await review("reviewBankRow", { approve: false });
    assert.equal(declined.version, 2);
    const csv = (date) =>
      "date_ist,reference,counterparty,direction,amount_paise,currency,invoice\n" +
      date +
      "," +
      randomUUID() +
      ",SUNRISE,DEBIT,100,INR,";
    const supplier = (date) =>
      bank(
        db,
        "importSupplierStatement",
        maker.uid,
        { reason: "Check test debit", reference: randomUUID(), csv: csv(date) },
        "",
        0,
      );
    await assert.rejects(supplier(tomorrow), {
      status: 422,
      code: "FUTURE_BANK_DEBIT",
    });
    await assert.rejects(supplier("0000-01-01"), { status: 422 });
  } finally {
    await client.query("rollback");
    client.release();
    await pool.end();
  }
});
