import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Excel from "exceljs";
import JSZip from "jszip";
import { pool, sql } from "../dist/apps/api/core.js";
import { sendFile } from "../dist/apps/api/office.js";
import { workOrders } from "../dist/apps/api/workOrders.js";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");
test.after(() => pool.end());

async function workbook(op, model, lang) {
  const headers = {};
  let filename, bytes;
  await sendFile(op, model, {
    req: { query: { lang } },
    set(k, v) {
      headers[k] = v;
      return this;
    },
    attachment(n) {
      filename = n;
      return this;
    },
    send(b) {
      bytes = b;
    },
  });
  assert.equal(headers["Content-Language"], lang);
  assert.equal(headers["Cache-Control"], "private, no-store");
  const zip = await JSZip.loadAsync(bytes);
  const entries = Object.entries(zip.files);
  const xml = (
    await Promise.all(
      entries
        .filter(([path]) => /\.(xml|rels)$/.test(path))
        .map(([, file]) => file.async("string")),
    )
  ).join("\n");
  const wb = new Excel.Workbook();
  await wb.xlsx.load(bytes);
  assert.equal(wb.worksheets.length, 1);
  const rows = wb.worksheets[0]
    .getSheetValues()
    .filter(Boolean)
    .map((r) => r.slice(1));
  return {
    filename,
    rows,
    archive: [filename, ...Object.keys(zip.files), xml].join("\n"),
  };
}

async function order(run) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const db = sql(client),
      id = randomUUID().slice(0, 8).toUpperCase();
    const reference = "PUBLIC-" + id,
      reason = "Terms payable on collection",
      privateReason = "INTERNAL-REVIEW-" + id,
      skuId = "BOOK-" + id,
      expires = new Date(Date.now() + 86400000).toISOString(),
      dueDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const maker = { uid: "admin", role: "ADMIN", loc: "shop" },
      reviewer = { ...maker, uid: "controller" };
    await db.all(
      "insert into products(sku,title,price,cost) values($1,'Primary Reader',19999,8059)",
      skuId,
    );
    const draft = await workOrders(db, "quoteCredit", maker, {
      reference,
      debtor: "School-A",
      channel: "ROUTED",
      stockFrom: "warehouse",
      authority: "PRIVATE-COLLECTOR",
      dueDate,
      expires,
      reason,
      lines: [{ skuId, quantity: 115, unitPaise: 19999, costPaise: 8059 }],
    });
    const read = (actor = maker) =>
      workOrders(db, "creditQuoteExcel", actor, {}, draft.id);
    await assert.rejects(read(), { code: "REVIEW_REQUIRED" });
    const act = (op, actor, row, body) =>
      workOrders(
        db,
        op,
        actor,
        { reason: privateReason, ...body },
        row.id,
        row.version,
      );
    const approved = await act("quoteDecision", reviewer, draft, {
      approve: true,
    });
    await assert.rejects(read({ ...maker, loc: "OTHER" }), {
      code: "NOT_FOUND",
    });
    const accepted = await act("acceptCreditQuote", maker, approved, {
      customerOrder: "SALES-" + id,
    });
    const review = await act("requestCreditException", maker, accepted, {
      amountPaise: 1100,
      expires,
    });
    const pending = await read();
    await act("reviewCreditException", reviewer, review, { approve: false });
    const declined = await read();
    const original = await db.one(
      "select state,detail from current_requests where id=$1",
      draft.id,
    );
    assert.equal(original.state, "CREDIT_DECLINED");
    assert.equal(original.detail.lines[0].costPaise, 8059);
    assert.equal(original.detail.stockFrom, "warehouse");
    await run({ pending, declined, reference, reason, skuId, dueDate });
  } finally {
    await client.query("rollback");
    client.release();
  }
}

test("customer quotation renderer only receives approved selling fields", () =>
  order(async ({ pending, declined }) => {
    for (const model of [pending, declined]) {
      assert.deepEqual(
        Object.keys(model).sort(),
        [
          "number",
          "reference",
          "version",
          "created",
          "expires",
          "terms",
          "debtor",
          "dueDate",
          "lines",
          "invoice",
        ].sort(),
      );
      assert.deepEqual(Object.keys(model.lines[0]).sort(), [
        "quantity",
        "skuId",
        "title",
        "unitPaise",
      ]);
    }
  }));

for (const [lang, heading] of [
  ["en", "Quotation"],
  ["hi", "मूल्य प्रस्ताव"],
  ["bn", "দরপত্র"],
]) {
  test(
    "customer workbook keeps quoted totals and hides credit review and refusal in " +
      lang,
    () =>
      order(
        async ({ pending, declined, reference, reason, skuId, dueDate }) => {
          for (const model of [pending, declined]) {
            const { filename, rows, archive } = await workbook(
              "creditQuoteExcel",
              model,
              lang,
            );
            assert.equal(filename, "QUOTE-" + model.number + ".xlsx");
            assert.equal(rows[0][1], heading);
            assert.deepEqual(
              rows.find((r) => r[0] === skuId),
              [skuId, 115, 199.99, 22998.85, "Primary Reader"],
            );
            for (const v of [
              reference,
              model.version,
              reason,
              dueDate,
              "School-A",
              22998.85,
              model.expires.toISOString(),
            ])
              assert.ok(rows.flat().includes(v), String(v));
            if (lang === "en")
              assert.ok(
                rows
                  .flat()
                  .includes(
                    "Subject to stock availability and credit approval.",
                  ),
              );
            for (const marker of [
              "CREDIT_REVIEW",
              "CREDIT_DECLINED",
              "INTERNAL-REVIEW-",
              "warehouse",
              "ROUTED",
              "PRIVATE-COLLECTOR",
              ">8059<",
              ">80.59<",
              ">926785<",
              ">9267.85<",
            ])
              assert.ok(!archive.includes(marker), marker + " is private");
          }
        },
      ),
  );
}
test("packing slip retains state, bin and required copies for internal review", async () => {
  const row = {
    number: "88",
    version: 2,
    reference: "PACK-ONE",
    state: "APPROVED",
    created: new Date(),
    expires: new Date(),
    loc: "WAREHOUSE-BIN",
    detail: {
      recipeId: "CLASS-5",
      target: 5,
      quantity: 5,
      sealed: 0,
      components: [
        {
          skuId: "READER",
          title: "Reader",
          edition: "FIRST",
          required: 5,
          free: 9,
          allocated: 1,
        },
      ],
    },
  };
  const model = await workOrders(
    { one: async () => row, all: async () => [] },
    "packingSlipExcel",
    { role: "ADMIN", loc: "shop" },
    {},
    "test",
  );
  const { rows, filename } = await workbook("packingSlipExcel", model, "en");
  assert.equal(filename, "PACK-88.xlsx");
  for (const v of ["APPROVED", "WAREHOUSE-BIN", "CLASS-5"])
    assert.ok(rows.flat().includes(v));
  assert.deepEqual(
    rows.find((r) => r[0] === "READER"),
    ["READER", "Reader", "FIRST", 5, 9, 1],
  );
});

test("warehouse pick revisions distinguish each top-up and refuse an empty pick", async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const db = sql(client),
      key = randomUUID().slice(0, 8).toUpperCase(),
      skuId = "BIN-" + key;
    const maker = { uid: "admin", role: "ADMIN", loc: "shop" },
      reviewer = { ...maker, uid: "controller" };
    const qty = (quantity) => [{ skuId, quantity }];
    await db.all(
      "insert into products(sku,title,price,cost) values($1,'Class Five Reader',15000,5149)",
      skuId,
    );
    await db.move("warehouse", skuId, 4, 0, "stock-" + key);
    const draft = await workOrders(db, "quoteCredit", maker, {
      reference: "PICK-" + key,
      debtor: "School-A",
      channel: "ROUTED",
      stockFrom: "warehouse",
      authority: "PRIVATE-AGENT",
      reason: "School order",
      expires: new Date(Date.now() + 86400000).toISOString(),
      dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      lines: [{ skuId, quantity: 4, unitPaise: 15000, costPaise: 5149 }],
    });
    const act = (op, row, body, actor = maker) =>
      workOrders(
        db,
        op,
        actor,
        { reason: "Staff review", ...body },
        row.id,
        row.version,
      );
    const approved = await act(
      "quoteDecision",
      draft,
      { approve: true },
      reviewer,
    );
    const accepted = await act("acceptCreditQuote", approved, {
      customerOrder: "ORDER-" + key,
    });
    const one = await act("reserveCredit", accepted, { lines: qty(1) });
    const pick = () => workOrders(db, "creditPickExcel", maker, {}, draft.id);
    const first = await pick();
    const sent = await act("deliverCreditQuote", one, {
      reference: "INVOICE-" + key,
      proof: "PROOF-" + key,
      lines: qty(1),
    });
    const slip = await workOrders(
      db,
      "challanExcel",
      maker,
      {},
      sent.invoiceId,
    );
    await assert.rejects(pick(), { code: "NO_PICK" });
    const more = await act("reserveCredit", sent, { lines: qty(2) });
    const second = await pick();
    for (const model of [first, second, slip]) {
      for (const field of [
        "costPaise",
        "unitPaise",
        "PRIVATE-AGENT",
        "confirmed_by",
        '"invoice":',
        "authority",
        '"cost":',
      ])
        assert.ok(!JSON.stringify(model).includes(field), field);
    }
    for (const [lang, checker, receiver] of [
      ["en", "Checked by", "Received by"],
      ["hi", "जाँचकर्ता", "प्राप्तकर्ता"],
      ["bn", "পরীক্ষক", "গ্রহীতা"],
    ]) {
      const oldFile = await workbook("creditPickExcel", first, lang);
      const updated = await workbook("creditPickExcel", second, lang);
      const delivery = await workbook("challanExcel", slip, lang);
      assert.equal(
        oldFile.filename,
        "PICK-" + first.number + "-" + one.version + ".xlsx",
      );
      assert.equal(
        updated.filename,
        "PICK-" + first.number + "-" + more.version + ".xlsx",
      );
      assert.equal(
        delivery.filename,
        "DC-" + first.number + "-" + one.version + ".xlsx",
      );
      assert.ok(updated.rows.flat().includes("warehouse"));
      assert.ok(updated.rows.flat().includes(checker));
      assert.ok(delivery.rows.flat().includes(receiver));
      assert.ok(delivery.rows.flat().includes("PROOF-" + key));
      assert.deepEqual(
        oldFile.rows.find((r) => r[0] === skuId),
        [skuId, "Class Five Reader", 1],
      );
      assert.deepEqual(
        updated.rows.find((r) => r[0] === skuId),
        [skuId, "Class Five Reader", 2],
      );
      assert.deepEqual(
        delivery.rows.find((r) => r[0] === skuId),
        [skuId, "Class Five Reader", 1],
      );
    }
  } finally {
    await client.query("rollback");
    client.release();
  }
});

test("wholesale challan keeps both carton titles and labels without duplicate totals", async () => {
  const order = {
    number: "412",
    customer_order: "PO-202",
    reference: "INV-412",
    proof: "POD-412",
    version: 3,
    detail: {
      debtor: "Bookseller-A",
      channel: "WHOLESALE",
      titles: [
        { sku: "A", title: "Algebra" },
        { sku: "B", title: "Biology" },
        { sku: "C", title: "Undelivered book" },
      ],
      authority: "INTERNAL",
    },
  };
  const db = {
    one: async () => order,
    all: async (query) =>
      query.includes("delivery_cartons")
        ? [
            {
              reference: "BOX-1",
              lines: [
                { skuId: "B", quantity: 1 },
                { skuId: "A", quantity: 2 },
              ],
            },
            { reference: "BOX-2", lines: [{ skuId: "A", quantity: 1 }] },
          ]
        : [
            { sku: "A", quantity: 3 },
            { sku: "B", quantity: 1 },
          ],
  };
  const slip = await workOrders(
    db,
    "challanExcel",
    { role: "ADMIN", loc: "shop" },
    {},
    "test",
  );
  const { rows, archive } = await workbook("challanExcel", slip, "en");
  assert.deepEqual(
    rows.find((r) => r[0] === "Total units"),
    ["Total units", "", 4],
  );
  const cartons = rows.findIndex((r) => r[0] === "Carton");
  assert.deepEqual(rows.slice(cartons, cartons + 5), [
    ["Carton", "BOX-1"],
    ["B", "Biology", 1],
    ["A", "Algebra", 2],
    ["Carton", "BOX-2"],
    ["A", "Algebra", 1],
  ]);
  assert.ok(rows.flat().includes("PO-202"));
  assert.doesNotMatch(archive, /INTERNAL|Undelivered book/);
});
