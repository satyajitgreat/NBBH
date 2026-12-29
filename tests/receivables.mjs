import { test, after } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
assert.equal(process.env.APP_ENV, "test");
const db = new pg.Client(target().config);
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
    call(op, { base, token, body, id: row.id, version: row.version, key, query:row.query });
}
const [admin, controller, warehouse] = await Promise.all(
  ["admin", "controller", "warehouse"].map(session),
);
import Excel from "exceljs";
async function cells(result) {
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await result.arrayBuffer()));
  return wb.worksheets[0].getSheetValues().filter(Boolean);
}
const debtor = "School-A",
  reason = "Bank reconciliation evidence";
const line = (skuId, amountPaise) => ({ skuId, amountPaise });
const invoice = async (reference, unitPaise, party = debtor) => {
  const d = await admin("tradeDraft", {
    debtor: party,
    channel: party === debtor ? "ROUTED" : "WHOLESALE",
    authority: "NONE",
    dueDate: "2021-01-01",
    reference,
    proof: reference,
    lines: [{ skuId: "BK1", quantity: 1, unitPaise, costPaise: 7000 }],
  });
  return controller("tradeConfirm", {}, d);
};
const split = (row, amountPaise) => ({ invoiceId: row.id, amountPaise });
const receipt = (reference, amountPaise, allocations = []) =>
  admin("customerReceipt", {
    debtor,
    reference,
    amountPaise,
    allocations,
    reason,
    proof: "PROOF-" + reference,
  });
const apply = (row, reference, allocations) =>
  admin("applyCustomerBalance", { reference, reason, allocations }, row);
const note = (row, reference, amount) =>
  admin(
    "customerCreditNote",
    {
      reference,
      proof: "ADJ-" + reference,
      reason,
      lines: [line("BK1", amount)],
    },
    row,
  );
const decision = (row, approve = true, user = controller) =>
  user("reviewSettlement", { approve, reason }, row);
const desk = async (row) =>
  (await admin("settlementDesk")).items.find((x) => x.id === row.id);
const live = async (row) =>
  (await admin("tradeList")).items.find((x) => x.id === row.id);
const debt = async () =>
  Number(
    (
      await read(
        "select sum(outstanding) n from exposure where confirmed_by is not null and debtor=$1",
        debtor,
      )
    ).n,
  );
let a, b, c, other;
test("prompt example: five and three lakh invoices, two lakh payment, fifty thousand credit and one lakh invoice", async () => {
  await db.query("update debtors set credit_limit=120000000 where id=$1", [
    debtor,
  ]);
  a = await invoice("FIRST", 50000000);
  b = await invoice("SECOND", 30000000);
  const p = await receipt("MULTI", 20000000, [
    split(a, 12000000),
    split(b, 8000000),
  ]);
  await assert.rejects(decision(p, true, admin), {
    code: "INDEPENDENT_REVIEW",
  });
  await assert.rejects(warehouse("settlementDesk"), { status: 403 });
  await assert.rejects(admin("settlementExcel", {}, p), { status: 404 });
  assert.equal(await debt(), 80000000);
  const key = randomUUID();
  const verify = () =>
    controller("reviewSettlement", { approve: true, reason }, p, key);
  await Promise.all([verify(), verify()]);
  assert.equal(await debt(), 60000000);
  assert.equal((await desk(p)).allocations.length, 2);
  const before = await read("select count(*) n from moves");
  const n = await note(await live(a), "ALLOWANCE", 5000000);
  const upper = { ...n, id: n.id.toUpperCase() };
  await decision(upper);
  assert.equal((await read("select count(*) n from journal where source=$1",n.id)).n,"2");
  assert.deepEqual(await read("select count(*) n from moves"), before);
  const doc = await cells(await admin("settlementExcel", {}, upper));
  assert.equal(doc.find((r) => r[1] === "Amount INR")[2], 50000);
  for(const [lang,heading,label] of [["hi","ग्राहक क्रेडिट नोट","राशि INR"],["bn","গ্রাহকের ক্রেডিট নোট","পরিমাণ INR"]]){
    const rows=await cells(await admin("settlementExcel",{},{...n,query:{lang}}));
    assert.equal(rows[0][2],heading);
    assert.equal(rows.find(r=>r[1]===label)[2],50000);
    assert.ok(!rows.flat().includes(reason)&&!rows.flat().includes("ADJ-ALLOWANCE"));
  }
  assert.ok(
    !doc.flat().includes(reason) && !doc.flat().includes("ADJ-ALLOWANCE"),
  );
  c = await invoice("THIRD", 10000000);
  assert.equal(await debt(), 65000000);
  const statement=await admin("partyStatement",{}, {query:{kind:"CUSTOMER",code:debtor}});
  assert.equal(statement.closing,65000000);
  assert.equal(statement.expected,statement.closing);
  assert.equal(statement.entries.at(-1).balance,65000000);
  assert.equal(statement.entries.filter(e=>e.reference==="MULTI").reduce((s,e)=>s+e.change,0),-20000000);
  assert.equal(statement.increases-statement.decreases,statement.closing);
});
test("duplicate references across payment paths, cross-party invoices and duplicate splits fail", async () => {
  other = await invoice("OTHER", 10000, "Bookseller-A");
  await assert.rejects(receipt("PARTY", 100, [split(other, 100)]), {
    code: "INVALID_INVOICE",
  });
  await assert.rejects(receipt("TWICE", 100, [split(a, 50), split(a, 50)]), {
    code: "DUPLICATE_INVOICE",
  });
  await assert.rejects(receipt("BAD", 99, [split(a, 100)]), {
    code: "INVALID_ALLOCATION",
  });
  await assert.rejects(
    admin(
      "collection",
      { kind: "BANK", amountPaise: 100, reference: "multi", proof: "TX" },
      await live(a),
    ),
    { status: 409 },
  );
  const legacy = await admin(
    "collection",
    { kind: "BANK", amountPaise: 100, reference: "LEGACY", proof: "TX2" },
    other,
  );
  await controller("verifyCollection", {}, legacy);
  await assert.rejects(receipt("legacy", 100), { status: 409 });
});
test("unapplied funds remain separate, one racing application wins and the loser can be rejected", async () => {
  const p = await receipt("UNAPPLIED", 1500000, [split(c, 500000)]);
  const posted = await decision(p);
  assert.equal((await desk(p)).remainingPaise, 1000000);
  assert.equal(await debt(), 64500000);
  const left = await apply(posted, "LEFT", [
    split(a, 500000),
    split(b, 300000),
  ]);
  const right = await apply(posted, "RIGHT", [
    split(a, 400000),
    split(b, 400000),
  ]);
  const results = await Promise.allSettled([decision(left), decision(right)]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  const i = results.findIndex((x) => x.status === "rejected");
  assert.equal(results[i].reason.code, "INSUFFICIENT_BALANCE");
  await decision([left, right][i], false);
  assert.equal((await desk(p)).remainingPaise, 200000);
  assert.equal(await debt(), 63700000);
  await assert.rejects(apply(posted, "STALE", [split(c, 1)]), { status: 412 });
  assert.equal(
    (
      await read(
        "select count(*) n from journal where source=$1 and debit='Bank'",
        p.id,
      )
    ).n,
    "1",
  );
});
test("stale split rolls back the entire approval and excess credit is reusable without new cash", async () => {
  const stale = await receipt("PENDING", 10000000, [
    split(a, 500000),
    split(c, 9500000),
  ]);
  const paid = await receipt("CLOSE", 9500000, [split(c, 9500000)]);
  await decision(paid);
  const current = await debt();
  await assert.rejects(decision(stale), { code: "OVER_ALLOCATION" });
  assert.equal(await debt(), current);
  assert.equal(
    (await read("select count(*) n from journal where source=$1", stale.id)).n,
    "0",
  );
  await decision(stale, false);
  const cn = await note(await live(c), "POST-PAID", 1000000);
  const source = await decision(cn);
  assert.equal((await desk(cn)).remainingPaise, 1000000);
  await assert.rejects(note(await live(c), "TOO-LARGE", 9000001), {
    code: "NOTE_EXCEEDS_LINE",
  });
  const applied = await apply(source, "OFFSET", [
    split(a, 250000),
    split(b, 250000),
  ]);
  await decision(applied);
  assert.equal(await debt(), current - 500000);
  assert.equal((await desk(cn)).remainingPaise, 500000);
  assert.equal(
    (await read("select debit from journal where source=$1", applied.id)).debit,
    "CustomerCredits",
  );
  const wb = new Excel.Workbook();
  await wb.xlsx.load(Buffer.from(await (await admin("excel")).arrayBuffer()));
  const rows = (name) => wb.getWorksheet(name).getSheetValues().filter(Boolean);
  assert.equal(
    rows("Customer credit notes").find((r) => r[2] === "POST-PAID")[5],
    10000,
  );
  assert.equal(
    rows("Customer allocations").filter((r) => r[2] === "OFFSET").length,
    2,
  );
  assert.equal(
    rows("Party statements")
      .filter((r) => r[1] === debtor)
      .at(-1)[8],
    (await debt()) / 100,
  );
});
test("credit review detects intervening payment, rejects duplicate titles and preserves bank evidence", async () => {
  const ref = await invoice("CHANGE", 10000);
  const stale = await note(ref, "PRECHANGE", 9000);
  const pay = await receipt("CHANGE-PAY", 4000, [split(ref, 4000)]);
  await decision(pay);
  await assert.rejects(decision(stale), { code: "STALE_CREDIT_NOTE" });
  await decision(stale, false);
  const now = await live(ref);
  assert.equal(Number(now.outstanding), 6000);
  await assert.rejects(
    admin(
      "customerCreditNote",
      {
        reason,
        proof: "TWO",
        reference: "DUP-SKU",
        lines: [line("BK1", 100), line("BK1", 100)],
      },
      now,
    ),
    { code: "DUPLICATE_SKU" },
  );
  const first = await note(now, "CN-RACE-1", 8000);
  const second = await note(now, "CN-RACE-2", 8000);
  const race = await Promise.allSettled([decision(first), decision(second)]);
  assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
  const loser = race.findIndex((x) => x.status === "rejected");
  assert.equal(race[loser].reason.code, "NOTE_EXCEEDS_LINE");
  await decision([first, second][loser], false);
  assert.equal(Number((await live(ref)).outstanding), 0);
  await assert.rejects(
    db.query("update customer_documents set amount=1 where id=$1", [pay.id]),
    { code: "P0001" },
  );
  await assert.rejects(
    db.query("delete from customer_reviews where document_id=$1", [pay.id]),
    { code: "P0001" },
  );
});
test("a pure advance can be reviewed without an invoice and cannot cross debtors", async () => {
  const advance = await receipt("PREPAY", 10000);
  const prior = await debt();
  const posted = await decision(advance);
  assert.equal(await debt(), prior);
  assert.equal((await desk(posted)).remainingPaise, 10000);
  await assert.rejects(apply(posted, "CROSS", [split(other, 5000)]), {
    code: "INVALID_INVOICE",
  });
  await assert.rejects(apply(posted, "EXCEED", [split(a, 10001)]), {
    code: "INSUFFICIENT_BALANCE",
  });
  await apply(posted, "RECOVERY-PENDING", [split(a, 5000)]);
});
