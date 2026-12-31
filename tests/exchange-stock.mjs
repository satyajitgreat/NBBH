import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { pool, sql } from "../dist/apps/api/core.js";
import { checkPayoutReference } from "../dist/apps/api/cashEvidence.js";
import { office } from "../dist/apps/api/office.js";
import { sales } from "../dist/apps/api/sales.js";
import { readReturn, returnOutcome } from "../dist/packages/counter-return.js";
import { responses } from "../dist/packages/contracts/responses.js";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");

test.after(() => pool.end());
async function counter(check) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const db = sql(client);
    const shift = randomUUID(),
      loc = "X-" + shift.slice(0, 8),
      uid = loc + "-cash";
    const cashier = { role: "CASHIER", uid, shift, loc, device: "QA" };
    const admin = await db.one(
      "select uid,role,loc from users where role='ADMIN' and active order by uid limit 1",
    );
    await db.all(
      "insert into users(uid,role,loc,device,password) values($1,'CASHIER',$2,'QA','')",
      uid,
      loc,
    );
    await db.all(
      "insert into shifts(id,uid,loc,opening) values($1,$2,$3,10000)",
      shift,
      uid,
      loc,
    );
    const small = loc + "-A",
      large = loc + "-B";
    await db.all(
      "insert into products(sku,title,price,cost) values($1,'Original',10000,6000),($2,'Replacement',50000,30000)",
      small,
      large,
    );
    await db.all(
      "insert into stock(loc,sku,units,held) values($1,$2,2,0),($1,$3,1,0)",
      loc,
      small,
      large,
    );
    const saleIntentId = randomUUID();
    const transact = (op, body) =>
      sales(
        db,
        op,
        cashier,
        { shiftId: shift, saleIntentId, ...body },
        "",
        1,
        randomUUID(),
        {},
      );
    const request = (sale, skuId, replacementSkuId) =>
      office(
        db,
        "refund",
        cashier,
        {
          invoiceId: sale.invoiceId,
          receiptId: sale.receiptId,
          skuId,
          replacementSkuId,
          quantity: 1,
          reason: "Class list correction",
        },
        "",
        1,
      );
    await check({
      db,
      client,
      uid,
      shift,
      loc,
      admin,
      cashier,
      small,
      large,
      transact,
      request,
    });
  } finally {
    await client.query("rollback");
    client.release();
  }
}

test("replacement stock failure rolls back intake and cash, later exchanges post only the differences", async () => {
  await counter(
    async ({
      db,
      client,
      loc,
      admin,
      cashier,
      small,
      large,
      transact,
      request,
    }) => {
      const { quoteId } = await transact("quote", {
        cartRevision: 1,
        fulfilmentMode: "IMMEDIATE",
        groups: [
          {
            groupId: "SCHOOL",
            items: [{ skuId: small, quantity: 1, disposition: "HAND_OVER" }],
          },
        ],
      });
      const initial = await transact("checkout", {
        quoteId,
        handoverConfirmed: true,
        tenders: [{ kind: "CASH", amountPaise: 10000 }],
      });
      const approve = (r, actor = admin) =>
        office(db, "authorize", actor, {}, r.id, 1);
      const finish = (r, extra) =>
        office(
          db,
          "completeExchange",
          cashier,
          { differencePaise: r.differencePaise, verified: true, ...extra },
          r.id,
          2,
        );
      function verifyHandset(request, payment, result) {
        const entry = readReturn(
          JSON.stringify({
            kind: "counter-return-v1",
            key: randomUUID(),
            location: loc,
            shiftId: cashier.shift,
            op: "completeExchange",
            id: request.id,
            version: 2,
            body: {
              verified: true,
              differencePaise: request.differencePaise,
              ...payment,
            },
          }),
        );
        assert.ok(entry?.service);
        const confirmed = responses.completeExchange.parse(result);
        const notice = returnOutcome(entry.service, confirmed, String);
        assert.ok(notice?.includes(confirmed.receiptId));
        assert.ok(notice.includes(confirmed.invoiceId));
      }
      const balances = () =>
        db.one(
          `select
      coalesce((select sum(case when debit='Cash' then amount when credit='Cash' then -amount end) from journal where loc=$1),0)::int cash,
      coalesce((select sum(case when debit='COGS' then amount when credit='COGS' then -amount end) from journal where loc=$1),0)::int cost,
      (select count(*) from invoices where loc=$1)::int bills,
      (select count(*) from receipts where loc=$1)::int receipts,
      coalesce((select sum(units) from stock where loc=$1||'#inspection'),0)::int inspecting,
      (select units from stock where loc=$1 and sku=$2) original,
      (select units from stock where loc=$1 and sku=$3) replacement`,
          loc,
          small,
          large,
        );
      const first = await request(initial, small, large);
      const tender = { cashReceivedPaise: 50000 };
      await assert.rejects(approve(first, cashier), {
        code: "APPROVAL_INVALID",
      });
      await assert.rejects(finish(first, tender), {
        code: "EXCHANGE_NOT_APPROVED",
      });
      await approve(first);
      for (const cashReceivedPaise of [39999, 40001]) {
        await assert.rejects(finish(first, { cashReceivedPaise }), {
          code: "CHECK_EXCHANGE_CASH",
        });
      }
      // Stock reserved at another desk after authorization. Roll back the failed
      // command exactly as the request transaction would, keeping the reservation.
      await db.all(
        "update stock set held=1 where loc=$1 and sku=$2",
        loc,
        large,
      );
      const before = await balances();
      assert.deepEqual(before, {
        cash: 10000,
        cost: 6000,
        bills: 1,
        receipts: 1,
        inspecting: 0,
        original: 1,
        replacement: 1,
      });
      await client.query("savepoint handover");
      await assert.rejects(finish(first, tender), { code: "STOCK_CONFLICT" });
      await client.query("rollback to savepoint handover");
      assert.deepEqual(await balances(), before);
      assert.equal(
        (await db.one("select approved from refunds where id=$1", first.id))
          .approved,
        null,
      );
      await db.all(
        "update stock set held=0 where loc=$1 and sku=$2",
        loc,
        large,
      );
      const swap = await finish(first, tender);
      assert.equal(swap.changePaise, 10000);
      verifyHandset(first, tender, swap);
      assert.deepEqual(await balances(), {
        cash: 50000,
        cost: 30000,
        bills: 2,
        receipts: 2,
        inspecting: 1,
        original: 1,
        replacement: 0,
      });
      await assert.rejects(finish(first, tender), { code: "APPROVAL_INVALID" });
      const second = await request(swap, large, small);
      // Reproduce an open quote with less time left than the completed one.
      await db.all(
        "update refunds set expires=now()+interval '2 minutes' where id=$1",
        second.id,
      );
      await approve(second);
      const queue = await office(db, "myExchanges", cashier, {}, "", 1);
      await assert.rejects(finish(second, {}), {
        code: "CHECK_EXCHANGE_PAYOUT",
      });
      const proof = loc + "-SLIP";
      const returned = await finish(second, { payoutReference: proof });
      verifyHandset(second, { payoutReference: proof }, returned);
      assert.equal(returned.differencePaise, -40000);
      assert.equal(returned.payoutReference, proof.toUpperCase());
      assert.deepEqual(await balances(), {
        cash: 10000,
        cost: 6000,
        bills: 3,
        receipts: 3,
        inspecting: 2,
        original: 0,
        replacement: 0,
      });
      const lookup = async (key, actor = cashier) =>
        (await office(db, "lookupReturn", actor, {}, key, 1)).items
          .map((row) => row.id)
          .sort();
      const chain = [first.id, second.id].sort();
      assert.deepEqual(
        {
          next: queue.items[0].id,
          original: await lookup(initial.receiptId),
          middle: await lookup(swap.receiptId),
          middleInvoice: await lookup(swap.invoiceId.toUpperCase()),
          replacement: await lookup(returned.invoiceId),
          replacementReceipt: await lookup(returned.receiptId.toUpperCase()),
          oversight: await lookup(returned.receiptId, admin),
          differentCashier: await lookup(returned.receiptId, {
            ...cashier,
            uid: loc + "-other",
          }),
          otherSchool: await lookup(returned.invoiceId, {
            ...cashier,
            loc: loc + "-other",
          }),
          unrelated: await lookup(randomUUID()),
        },
        {
          next: second.id,
          original: [first.id],
          middle: chain,
          middleInvoice: chain,
          replacement: [second.id],
          replacementReceipt: [second.id],
          oversight: [second.id],
          differentCashier: [],
          otherSchool: [],
          unrelated: [],
        },
      );
      const history = await office(db, "myExchanges", cashier, {}, "", 1);
      assert.equal(history.items.length, 2);
      assert.equal(
        history.items.find((x) => x.id === first.id).changePaise,
        10000,
      );
      assert.equal(
        history.items.find((x) => x.id === second.id).payoutReference,
        proof.toUpperCase(),
      );
    },
  );
});

test("reserve a signed payout under review, release on rejection and keep the card exception separate", async () => {
  await counter(
    async ({ db, loc, uid, cashier, admin, small, transact, request }) => {
      const reviewer = await db.one(
        "select uid,role,loc from users where role='ADMIN' and active and uid<>$1 order by uid limit 1",
        admin.uid,
      );
      const quote = await transact("quote", {
        cartRevision: 1,
        fulfilmentMode: "IMMEDIATE",
        groups: [
          {
            groupId: "COUNTER",
            items: [{ skuId: small, quantity: 2, disposition: "HAND_OVER" }],
          },
        ],
      });
      const original = await transact("checkout", {
        quoteId: quote.quoteId,
        handoverConfirmed: true,
        tenders: [
          { kind: "CASH", amountPaise: 15000 },
          { kind: "CARD", amountPaise: 5000, reference: loc + "-CARD" },
        ],
      });
      const recorded = async (reference) => {
        const r = await request(original, small);
        await office(
          db,
          "authorize",
          admin,
          {
            cardException: {
              reference,
              noCardRefund: true,
              reason: "Synthetic terminal decision",
            },
          },
          r.id,
          1,
        );
        return r;
      };
      const first = await recorded(loc + "-APPROVAL1"),
        second = await recorded(loc + "-APPROVAL2");
      const slip = loc + "-proof";
      const pending = (r, reference = slip) =>
        office(
          db,
          "proposePayoutProof",
          admin,
          {
            reference,
            reason: "Signed record",
            verified: true,
            amountPaise: 10000,
          },
          r.id,
          1,
        );
      const paid = (r, reference) =>
        office(
          db,
          "confirmReturnPayment",
          cashier,
          { reference, verified: true, amountPaise: 10000 },
          r.id,
          1,
        );
      const decide = (proposal, approve, actor = reviewer) =>
        office(
          db,
          "decidePayoutProof",
          actor,
          {
            approve,
            evidence: loc + "-REVIEW",
            reason: "Checked drawer and evidence",
          },
          proposal.id,
          1,
        );
      const lookup = async (actor) =>
        (await office(db, "lookupReturn", actor, {}, slip.toLowerCase(), 1))
          .items;
      const ledger = () =>
        db.all(
          "select id,debit,credit,amount from journal where loc=$1 order by id",
          loc,
        );
      const before = await ledger();
      const proposed = await pending(first);
      // A second connection can process a different payout. Even before this
      // pending proposal commits, the same normalized reference must wait.
      const other = await pool.connect();
      try {
        await other.query("begin");
        await other.query("set local lock_timeout = '350ms'");
        const competitor = sql(other);
        await checkPayoutReference(competitor, slip + "-other");
        await assert.rejects(
          checkPayoutReference(competitor, slip.toLowerCase()),
          { code: "55P03" },
        );
      } finally {
        await other.query("rollback");
        other.release();
      }

      await assert.rejects(paid(second, slip.toLowerCase()), {
        code: "PROOF_USED",
      });
      await assert.rejects(pending(second, slip.toUpperCase()), {
        code: "PROOF_USED",
      });
      assert.deepEqual(
        (await lookup(admin)).map((x) => x.id),
        [first.id],
      );
      assert.deepEqual(
        await lookup(cashier),
        [],
        "A cashier cannot look up a proposed proof by the private reference",
      );
      await assert.rejects(decide(proposed, true, admin), {
        code: "SECOND_ADMIN_REQUIRED",
      });
      await decide(proposed, false);
      await assert.rejects(paid(first, loc + "-APPROVAL1"), {
        code: "SEPARATE_EVIDENCE_REQUIRED",
      });
      await assert.rejects(pending(second, loc + "-approval2"), {
        code: "SEPARATE_EVIDENCE_REQUIRED",
      });
      const corrected = await pending(second, slip);
      await decide(corrected, true);
      assert.deepEqual(
        (await lookup(cashier)).map((x) => x.id),
        [second.id],
      );
      await assert.rejects(paid(first, slip), { code: "PROOF_USED" });
      await paid(first, loc + "-NEW");
      assert.deepEqual(
        await ledger(),
        before,
        "Verification must not create any accounting entry",
      );
      assert.equal(
        (
          await db.one(
            "select count(*)::int n from counter_payment_proofs where cashier=$1",
            uid,
          )
        ).n,
        2,
      );
    },
  );
});
