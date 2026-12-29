import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { siblingReviewSQL, familyReviewSQL } from "../scripts/family-control.mjs";
import { pool, sql } from "../dist/apps/api/core.js";
import { orders } from "../dist/apps/api/orders.js";
import { sales } from "../dist/apps/api/sales.js";
import { schoolRegister } from "../dist/apps/api/schoolRegister.js";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");
test.after(() => pool.end());

async function checkReview(db, id, expected) {
  const { found } = await db.one(`select exists(select from (${siblingReviewSQL}) s where s.id=$1) found`, id);
  assert.equal(found, expected);
  const reviews = await db.all(`select * from (${familyReviewSQL}) r where id=$1`, id);
  assert.deepEqual(reviews.map((row) => row.issue), expected ? ["UNASSIGNED_SIBLING_ISSUE"] : []);
  if (expected) assert.deepEqual(Object.keys(reviews[0]).sort(), ["event", "id", "issue"]);
}

async function family(run, siblings = true) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const db = sql(client),
      id = randomUUID(),
      loc = "H-" + id.slice(0, 8);
    const actor = (role) => ({
      role,
      uid: loc + "-" + role,
      loc,
      device: "QA",
    });
    const packer = actor("PACKER"),
      guest = actor("GUEST"),
      reviewer = actor("REVIEWER"),
      cashier = { ...actor("CASHIER"), shift: randomUUID() };
    for (const person of [packer, reviewer, cashier, guest])
      await db.all(
        "insert into users(uid,role,loc,device,password) values($1,$2,$3,'QA','')",
        person.uid,
        person.role,
        loc,
      );
    await db.all(
      "insert into shifts(id,uid,loc,opening) values($1,$2,$3,10000)",
      cashier.shift,
      cashier.uid,
      loc,
    );
    await db.all(
      "insert into events(id,name,commission_bps,expense) values($1,'Sibling test',0,0)",
      loc,
    );
    const line = (title) => ({
      skuId: loc + "-" + title,
      title,
      quantity: 1,
      edition: "2026",
      pricePaise: 10000,
    });
    const common = line("Drawing"),
      first = line("Primer"),
      second = line("Geometry");
    const group = (classLabel, book) => ({
      classLabel,
      recipeId: loc + classLabel,
      exclude: [],
      items: [common, book],
      totalPaise: 20000,
    });
    const one = group("LKG", first),
      two = group("5", second);
    const detail = {
      ...one,
      cashDue: true,
      packed: false,
      ...(siblings
        ? {
            childGroups: [one, two],
            items: [{ ...common, quantity: 2 }, first, second],
            totalPaise: 40000,
          }
        : { items: [first, common, second], totalPaise: 30000 }),
    };
    for (const item of detail.items) {
      await db.all(
        "insert into products(sku,title,price,cost) values($1,$2,10000,6000)",
        item.skuId,
        item.title,
      );
      await db.all(
        "insert into stock(loc,sku,units,held) values($1,$2,$3,$3)",
        loc,
        item.skuId,
        item.quantity,
      );
    }
    await db.all(
      "insert into orders(id,owner,secret,event,state,version,deadline,detail) values($1,$2,'test',$3,'APPROVED',1,now()+interval '5 min',$4)",
      id,
      guest.uid,
      loc,
      detail,
    );
    let current = { version: 1 };
    const act = async (actor, op, b = {}) =>
      (current = await orders(db, op, actor, b, id, current.version));
    await act(cashier, "cash", { amountPaise: detail.totalPaise });
    await act(packer, "pack", {
      books: true,
      notebooks: true,
      stationery: true,
    });
    const proof = () => act(guest, "proof");
    await proof();
    const issue = (items, childNumber) =>
      act(packer, "handover", {
        proof: current.proof,
        skuIds: items.map((i) => i.skuId),
        childNumber,
      });
    const report = async () =>
      (await schoolRegister(db, { location: loc }, false)).days;
    const stock = () =>
      db.one(
        "select sum(units)::int units,sum(held)::int held from stock where loc=$1",
        loc,
      );
    await run({
      db,
      id,
      loc,
      issue,
      proof,
      report,
      stock,
      act,
      guest,
      cashier,
      reviewer,
      items: detail.items,
      one,
      two,
      first,
      second,
      common,
    });
  } finally {
    await client.query("rollback");
    client.release();
  }
}

test("one loose title cannot issue two siblings or remove their individual pickup choices", async () => {
  await family(
    async ({ db, id, loc, issue, stock, report, first, one, two, proof }) => {
      await assert.rejects(issue([first]), { code: "SELECT_COMPLETE_CHILD" });
      await assert.rejects(issue([first], 1), {
        code: "SELECT_COMPLETE_CHILD",
      });
      assert.deepEqual(await stock(), { units: 4, held: 4 });
      assert.equal(
        await db.one("select id from invoices where intent=$1", id),
        undefined,
      );
      assert.equal(
        await db.one(
          "select id from journal where loc=$1 and credit='Sales'",
          loc,
        ),
        undefined,
      );
      assert.equal((await report())[0].full, 0);
      const start = await issue(two.items, 2);
      assert.deepEqual(start.collectedChildren, [2]);
      await checkReview(db, id, false);
      assert.deepEqual((await report())[0].byClass, [
        { label: "5", full: 1, partial: 0 },
      ]);
      assert.deepEqual(await stock(), { units: 2, held: 2 });
      await proof();
      const done = await issue(one.items, 1);
      assert.equal(done.invoiceId, start.invoiceId);
      assert.equal(done.state, "CLOSED");
      assert.deepEqual(await stock(), { units: 0, held: 0 });
      const [day] = await report();
      assert.equal(day.full, 2);
      assert.equal(day.cash, 40000);
      assert.deepEqual(day.byClass.map((c) => c.label).sort(), ["5", "LKG"]);
    },
  );
});

test("a refunded sibling contributes no issue, cash or outstanding advance", async () => {
  await family(
    async ({
      act,
      guest,
      cashier,
      reviewer,
      issue,
      one,
      stock,
      report,
      loc,
      db,
    }) => {
      const reason = "Uncollected sibling set";
      const issued = await issue(one.items, 1);
      await act(guest, "guestRefund", { childNumber: 2, reason });
      await act(reviewer, "decideGuestRefund", { approve: true, reason });
      const { proof } = await act(guest, "refundProof");
      await act(cashier, "payGuestRefund", {
        reference: "REF-" + loc,
        recipientCode: proof,
        verified: true,
        amountPaise: 20000,
      });
      const [day] = await report();
      assert.deepEqual(day.byClass, [{ label: "LKG", full: 1, partial: 0 }]);
      const reportBook = await schoolRegister(db, { location: loc }, true);
      const refundSheet = reportBook.getWorksheet("Pickup refunds");
      assert.equal(
        String(refundSheet.getCell("C2").value),
        String(issued.invoiceNumber),
      );
      assert.equal(refundSheet.getCell("D2").value, 200);
      assert.equal(day.cash, 40000);
      assert.equal(day.cancellations, 20000);
      assert.equal(day.cash - day.cancellations, 20000);
      assert.deepEqual(await stock(), { units: 2, held: 0 });
      assert.equal(
        (
          await db.one(
            "select sum(case when debit='Advances' then -amount when credit='Advances' then amount else 0 end)::int balance from journal where loc=$1",
            loc,
          )
        ).balance,
        0,
      );
    },
  );
});

test("one-visit family still issues all titles on one invoice", async () => {
  await family(async ({ issue, items, report, stock }) => {
    assert.equal((await issue(items)).state, "CLOSED");
    assert.equal((await report())[0].full, 2);
    assert.deepEqual(await stock(), { units: 0, held: 0 });
  });
});

test("single-child and historical unassigned issues can still finish title by title", async () => {
  await family(
    async ({
      issue,
      proof,
      first,
      common,
      second,
      report,
      stock,
      db,
      id,
      one,
      two,
    }) => {
      assert.equal((await issue([first])).state, "PART_RELEASED");
      await proof();
      await checkReview(db, id, false);
      // Backfill an old combined order after the original unassigned title issue.
      await db.all(
        "update orders set detail=jsonb_set(detail,'{childGroups}',$2) where id=$1",
        id,
        JSON.stringify([one, { ...two, items: [second], totalPaise: 10000 }]),
      );
      await checkReview(db, id, true);
      assert.equal((await issue([common])).state, "PART_RELEASED");
      await checkReview(db, id, true);
      await proof();
      assert.equal((await issue([second])).state, "CLOSED");
      await checkReview(db, id, false);
      assert.deepEqual(await stock(), { units: 0, held: 0 });
      assert.equal((await report())[0].cash, 30000);
    },
    false,
  );
});

test("a child refunded before pickup leaves just the other child's titles to issue", async () => {
  await family(
    async ({
      act,
      guest,
      cashier,
      reviewer,
      one,
      two,
      report,
      stock,
      loc,
      issue,
      proof,
      db,
    }) => {
      const reason = "Sibling no longer needs this set";
      await act(guest, "guestRefund", { childNumber: 1, reason });
      await act(reviewer, "decideGuestRefund", { approve: true, reason });
      const auth = await act(guest, "refundProof");
      const partial = await act(cashier, "payGuestRefund", {
        reference: "REF-" + loc,
        recipientCode: auth.proof,
        verified: true,
        amountPaise: 20000,
      });
      assert.deepEqual(partial.refundedChildren, [1]);
      assert.deepEqual(await stock(), { units: 4, held: 2 });
      const pending = await schoolRegister(db, { location: loc }, true);
      const returned = pending.getWorksheet("Pickup refunds");
      assert.equal(returned.getCell("C2").value, null);
      assert.equal(returned.getCell("D2").value, 200);
      assert.equal(returned.getCell("E2").value, partial.refundHistory[0].id);
      const daily = pending.getWorksheet("Daily activity");
      assert.deepEqual(
        ["F2", "I2", "J2"].map((k) => daily.getCell(k).value),
        [400, 200, 200],
      );
      const waiting = pending.getWorksheet("Remaining pickups");
      assert.deepEqual(
        [2, 3].map((row) => waiting.getCell("G" + row).value).sort(),
        two.items.map((i) => i.skuId).sort(),
      );
      assert.equal(waiting.rowCount, 3);
      assert.equal(
        waiting.getCell("H2").value + waiting.getCell("H3").value,
        2,
      );
      await proof();
      await assert.rejects(issue(one.items, 1), { code: "ALREADY_RELEASED" });
      assert.equal((await issue(two.items, 2)).state, "CLOSED");
      const [day] = await report();
      assert.deepEqual(day.byClass, [{ label: "5", full: 1, partial: 0 }]);
      assert.equal(day.cash, 40000);
      assert.equal(day.cancellations, 20000);
      assert.equal(day.cash - day.cancellations, 20000);
      assert.deepEqual(await stock(), { units: 2, held: 0 });
      const done = await schoolRegister(db, { location: loc }, true);
      assert.equal(done.getWorksheet("Remaining pickups").rowCount, 1);
      assert.equal(
        done.getWorksheet("Pickup refunds").getCell("C2").value,
        null,
      );
    },
  );
});

// Read the same family ledger through each counter document path.
test("family invoice, intent and PDF agree after separate pickup and reimbursement", async () => {
  await family(
    async ({ db, id, cashier, issue, one, act, guest, reviewer, loc }) => {
      const first = await issue(one.items, 1);
      const read = (op, who = cashier) =>
        sales(
          db,
          op,
          who,
          {},
          op === "invoice"
            ? first.invoiceId
            : op === "pdf"
              ? first.receiptId
              : id,
          1,
          "",
          {},
        );
      for (const op of ["invoice", "pdf", "recovery"]) {
        await assert.rejects(read(op, { ...cashier, uid: loc + "-other" }), {
          code: "NOT_FOUND",
        });
        await assert.rejects(read(op, { ...cashier, loc: loc + "-other" }), {
          code: "NOT_FOUND",
        });
      }
      const snapshot = async () => {
        const results = [];
        for (const op of ["invoice", "recovery", "pdf"]) {
          const doc = await read(op);
          assert.equal(doc.invoiceId, first.invoiceId);
          assert.equal(doc.receiptId, first.receiptId);
          assert.equal(doc.fulfilmentStatus, "SEE_ORDER");
          assert.equal(doc.totalPaise, 40000);
          assert.equal(doc.tenders[0].amountPaise, 40000);
          if (op === "pdf") {
            assert.equal(doc.statement.collected, 20000);
            results.push([doc.statement.awaiting, doc.statement.refunded]);
          }
          results.push([doc.pendingPaise, doc.refundPaise]);
        }
        return results;
      };
      const before = await snapshot();
      const reason = "Family cancelled the other set";
      await act(guest, "guestRefund", { childNumber: 2, reason });
      await act(reviewer, "decideGuestRefund", { approve: true, reason });
      const { proof } = await act(guest, "refundProof");
      const reviewed = await snapshot();
      await act(cashier, "payGuestRefund", {
        reference: "PAY-" + loc,
        recipientCode: proof,
        verified: true,
        amountPaise: 20000,
      });
      assert.deepEqual(
        { before, reviewed, paid: await snapshot() },
        {
          before: Array(4).fill([20000, 0]),
          reviewed: Array(4).fill([20000, 0]),
          paid: Array(4).fill([0, 20000]),
        },
      );
    },
  );
});
