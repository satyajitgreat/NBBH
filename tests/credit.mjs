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
    call(op, { base, token, body, id: row.id, version: row.version, key });
}
const [admin, controller, manager, buyer, warehouse] = await Promise.all(
  ["admin", "controller", "manager", "buyer", "warehouse"].map(session),
);
import Excel from "exceljs";
const line = (skuId, quantity = 1) => ({
  skuId,
  quantity,
  unitPaise: 12000,
  costPaise: 7000,
});
const body = {
  channel: "WHOLESALE",
  debtor: "Bookseller-A",
  reference: "WHO-1",
  authority: "NONE",
  dueDate: "2020-01-01",
  proof: "DEL-1",
  lines: [line("BK1"), line("BK5")],
};
test("credit stock failure on second line rolls back first line, duplicate titles and invalid costs rejected", async () => {
  await assert.rejects(
    admin("tradeDraft", { ...body, lines: [line("BK1"), line("BK1")] }),
    { code: "DUPLICATE_SKU" },
  );
  await assert.rejects(
    admin("tradeDraft", { ...body, lines: [line("BK1"), line("BK2")] }),
    { code: "CHECK_COST" },
  );
  const draft = await admin("tradeDraft", {
    ...body,
    reference: "FAIL1",
    lines: [line("BK1"), line("BK5", 20)],
  });
  await assert.rejects(controller("tradeConfirm", {}, draft), {
    code: "STOCK_CONFLICT",
  });
  assert.equal(
    (await read("select count(*) n from moves where source=$1", draft.id)).n,
    "0",
  );
});
test("wholesale credit posts once, preserves rates, settles partially and exports both lines", async () => {
  const draft = await admin("tradeDraft", body);
  await assert.rejects(admin("tradeConfirm", {}, draft), {
    code: "INDEPENDENT_REVIEW",
  });
  const key = randomUUID();
  const confirmed = await controller("tradeConfirm", {}, draft, key);
  assert.equal((await controller("tradeConfirm", {}, draft, key)).id, draft.id);
  const list = await admin("tradeList");
  const order = list.items.find((x) => x.id === draft.id);
  assert.equal(order.lines.length, 2);
  assert.ok(order.overdue_days > 90);
  assert.equal(Number(order.invoice), 24000);
  assert.equal(Number(order.cost), 14000);
  const c = await admin(
    "collection",
    { reference: "CRED-1", kind: "BANK", amountPaise: 4000, proof: "BANK-1" },
    confirmed,
  );
  await controller("verifyCollection", {}, {...c,id:c.id.toUpperCase()});
  assert.deepEqual(await read("select debit,credit,amount from journal where source=$1", c.id),
    {debit:"Bank",credit:"Receivable",amount:"4000"});
  assert.equal(
    Number(
      (await read("select outstanding from exposure where id=$1", draft.id))
        .outstanding,
    ),
    20000,
  );
  const book = new Excel.Workbook();
  await book.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  const statement = book
    .getWorksheet("Party statements")
    .getSheetValues()
    .filter((r) => r?.[1] === body.debtor);
  assert.deepEqual(
    statement.map((r) => r.slice(5, 9)),
    [
      ["INVOICE", 240, 0, 240],
      ["BANK", 0, 40, 200],
    ],
  );
  assert.deepEqual(
    book
      .getWorksheet("Credit balances")
      .getSheetValues()
      .find((r) => r?.[1] === body.debtor)
      .slice(2, 6),
    [500000, 200, 0, 499800],
  );
  assert.equal(
    book
      .getWorksheet("Credit ageing")
      .getSheetValues()
      .find((r) => r?.[2] === "WHO-1")[9],
    200,
  );
  assert.equal(
    book
      .getWorksheet("Credit settlements")
      .getSheetValues()
      .find((r) => r?.[3] === "CRED-1")[6],
    40,
  );
  assert.equal(
    book
      .getWorksheet("Credit lines")
      .getSheetValues()
      .filter((r) => r?.[1] === "WHO-1").length,
    2,
  );
});
test("routed delivery does not touch stock and concurrent credit checks share school exposure", async () => {
  const make = (reference) =>
    admin("tradeDraft", {
      ...body,
      channel: "ROUTED",
      debtor: "School-A",
      reference,
      lines: [line("BK8", 1500), line("BK9", 1000)],
    });
  const drafts = await Promise.all([make("ROUTE1"), make("ROUTE2")]);
  const rs = await Promise.allSettled(
    drafts.map((d) => controller("tradeConfirm", {}, d)),
  );
  assert.equal(rs.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    rs.find((r) => r.status === "rejected").reason.code,
    "CREDIT_LIMIT",
  );
  assert.equal(
    (
      await read(
        "select count(*) n from moves where source=any($1)",
        drafts.map((x) => x.id),
      )
    ).n,
    "0",
  );
});

test("direct school credit competes for the last loose copy across opposite line orders", async () => {
  const parts = [line("BK51"), line("BK52", 2)];
  for (const l of parts)
    await warehouse("receive", {
      skuId: l.skuId,
      quantity: l.quantity,
      reference: "DIRECT-" + l.skuId,
    });
  const submit = (ref, lines) =>
    admin("tradeDraft", {
      ...body,
      channel: "SCHOOL",
      debtor: "School-A",
      reference: ref,
      lines,
    });
  await assert.rejects(manager("tradeDraft", body), { status: 403 });
  await assert.rejects(
    submit("TOO-LARGE", [
      { ...parts[0], quantity: 100000, unitPaise: 1000000000000 },
    ]),
    { status: 422 },
  );
  const orders = await Promise.all([
    submit("SCHOOL-51", parts),
    submit("SCHOOL-52", [...parts].reverse()),
  ]);
  const results = await Promise.allSettled(
    orders.map((o) => controller("tradeConfirm", {}, o)),
  );
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(
    results.find((x) => x.status === "rejected").reason.code,
    "STOCK_CONFLICT",
  );
  const winner = results.findIndex((x) => x.status === "fulfilled");
  assert.equal(
    (
      await read(
        "select count(*) n from moves where source=$1",
        orders[winner].id,
      )
    ).n,
    "2",
  );
  assert.equal(
    (
      await read(
        "select count(*) n from moves where source=$1",
        orders[1 - winner].id,
      )
    ).n,
    "0",
  );
  const remaining = await read(
    "select sum(units) n from stock where loc='shop' and sku=any($1)",
    parts.map((x) => x.skuId),
  );
  assert.equal(Number(remaining.n), 0);
});
