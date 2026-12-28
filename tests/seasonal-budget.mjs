import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { pool, sql } from "../dist/apps/api/core.js";
import { requisition } from "../dist/apps/api/requisition.js";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");
test.after(() => pool.end());

async function seasonal(
  { ceiling = 31999, standard = 6000, discount = false },
  check,
) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const db = sql(client),
      batch = randomUUID(),
      term = randomUUID();
    const loc = "R-" + batch.slice(0, 9),
      sku = loc + "-SKU",
      publisher = loc + "-PUB";
    const maker = { role: "ADMIN", loc, uid: loc + "-M" },
      reviewer = { role: "ADMIN", loc, uid: loc + "-R" };
    await db.all(
      `insert into users(uid,role,loc,device,password) values
      ($1,'ADMIN',$3,'QA',''),($2,'ADMIN',$3,'QA',''),($4,'WAREHOUSE',$3,'QA','')`,
      maker.uid,
      reviewer.uid,
      loc,
      loc + "-W",
    );
    await db.all("insert into publishers(id) values($1)", publisher);
    await db.all(
      "insert into products(sku,title,price,cost,publisher) values($1,'Seasonal book',10000,$2,$3)",
      sku,
      standard,
      publisher,
    );
    await db.all(
      "insert into policy(loc,sku,target) values($1,$2,4)",
      loc,
      sku,
    );
    await db.all(
      "insert into control_batches(id,reference,maker,reason,payload,fingerprint) values($1,$2,$3,'test','[]',$2)",
      batch,
      loc,
      maker.uid,
    );
    await db.all(
      "insert into control_reviews(batch,reviewer,approved,decision) values($1,$2,true,'checked')",
      batch,
      reviewer.uid,
    );
    const rule = await db.one(
      `insert into seasonal_rules(batch,reference,kind,loc,code,starts,ends,needed_by,threshold,target,pack,minimum_order,protected,source,lead_days,ceiling,preferred)
      values($1,$2,'PLAN',$2,$3,current_date-1,current_date+20,now()+interval '14 days',1,4,1,0,0,'PURCHASE',1,$4,$5) returning id`,
      batch,
      loc,
      sku,
      ceiling,
      publisher,
    );
    const draft = await db.one(
      "insert into shortages(loc,sku,need,transfer,purchase,plan_version) values($1,$2,4,0,4,$3) returning id,revision",
      loc,
      sku,
      rule.id,
    );
    await db.all(
      `insert into publisher_terms(id,reference,publisher,sku,starts,ends,minimum,maximum,fixed,discount,maker,reason)
      values($1,$2,$3,$4,current_date-1,current_date+20,1,10,$5,$6,$7,'test')`,
      term,
      loc,
      publisher,
      sku,
      discount ? null : 8000,
      discount ? 2000 : null,
      maker.uid,
    );
    await db.all(
      "insert into publisher_term_reviews(term,reviewer,approved,reason) values($1,$2,true,'checked')",
      term,
      reviewer.uid,
    );
    const expectedAt = new Date(Date.now() + 5 * 86400000).toISOString();
    const submit = () =>
      requisition(
        db,
        "submitRequisition",
        maker,
        {
          kind: "PURCHASE",
          quantity: 4,
          planVersion: rule.id,
          expectedAt,
          reason: "School term",
        },
        String(draft.id),
        draft.revision,
      );
    const review = (row, decision = "APPROVED", user = reviewer) =>
      requisition(
        db,
        "reviewRequisition",
        user,
        { decision, reason: "Reviewed" },
        row.id,
        row.version,
      );
    const convert = (row) =>
      requisition(db, "convertRequisition", reviewer, {}, row.id, row.version);
    const list = async () =>
      (await requisition(db, "requisitions", maker, {}, "", 0)).items;
    const document = (op, row) => requisition(db, op, maker, {}, row.id, 0);
    const purchases = () =>
      db.all(
        "select unit_cost::int price,quantity from procurement where sku=$1",
        sku,
      );
    async function legacy(approved) {
      const id = randomUUID();
      await db.all(
        `insert into requisitions(id,draft,revision,plan_version,kind,sku,destination,quantity,publisher,unit_cost,expected_at,needed_by,maker,reason,evidence)
      values($1,$2,1,$3,'PURCHASE',$4,$5,4,$6,8000,$7,now()+interval '14 days',$8,'Pre-existing',$9)`,
        id,
        draft.id,
        rule.id,
        sku,
        loc,
        publisher,
        expectedAt,
        maker.uid,
        {
          pricing: {
            term,
            standard: String(standard),
            list: "10000",
            amount: 8000,
          },
        },
      );
      await db.all(
        "insert into requisition_events(requisition,version,state,actor,reason) values($1,1,'SUBMITTED',$2,'test')",
        id,
        maker.uid,
      );
      if (approved)
        await db.all(
          "insert into requisition_events(requisition,version,state,actor,reason) values($1,2,'APPROVED',$2,'test')",
          id,
          reviewer.uid,
        );
      return { id, version: approved ? 2 : 1 };
    }
    await check({
      submit,
      review,
      convert,
      list,
      legacy,
      document,
      purchases,
      maker,
    });
  } finally {
    await client.query("rollback");
    client.release();
  }
}

for (const discount of [false, true]) {
  test(
    (discount ? "Discount" : "Fixed rate") +
      " exceeds the seasonal budget by one paisa",
    async () => {
      await seasonal({ discount }, async ({ submit, list, purchases }) => {
        await assert.rejects(submit(), { code: "PURCHASE_LIMIT" });
        assert.deepEqual(await list(), []);
        assert.deepEqual(await purchases(), []);
      });
    },
  );
}
test("Requests at the exact ceiling require independent approval and preserve the agreed price", async () => {
  await seasonal(
    { ceiling: 32000 },
    async ({ maker, submit, review, convert, list, purchases }) => {
      const row = await submit();
      assert.equal((await list())[0].stale, false);
      await assert.rejects(review(row, "APPROVED", maker), {
        code: "INDEPENDENT_REVIEW",
      });
      const approved = await review(row);
      await convert(approved);
      assert.deepEqual(await purchases(), [{ price: 8000, quantity: 4 }]);
    },
  );
});
test("The original inventory valuation ceiling still applies", async () => {
  await seasonal({ standard: 8100, ceiling: 32000 }, async ({ submit }) => {
    await assert.rejects(submit(), { code: "PURCHASE_LIMIT" });
  });
});
test("Legacy excess requests are stale on both documents and can only be closed", async () => {
  await seasonal(
    {},
    async ({ legacy, review, convert, list, document, purchases }) => {
      const pending = await legacy(false);
      assert.equal((await list())[0].stale, true);
      for (const op of ["requisitionExcel", "requisitionPdf"])
        assert.equal((await document(op, pending)).stale, true);
      await assert.rejects(review(pending), { code: "PURCHASE_LIMIT" });
      await review(pending, "SUPERSEDED");
      const approved = await legacy(true);
      await assert.rejects(convert(approved), { code: "PURCHASE_LIMIT" });
      await review(approved, "CANCELLED");
      assert.deepEqual(
        (await list()).map((x) => x.state),
        ["CANCELLED", "SUPERSEDED"],
      );
      assert.deepEqual(await purchases(), []);
    },
  );
});
