import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
if (process.env.APP_ENV !== "test") throw Error("Only synthetic titles");
const port = process.env.PORT || "4100";
assert.match(port, /^[1-9][0-9]{0,4}$/);
assert.ok(Number(port) <= 65535);
const base = "http://127.0.0.1:" + port;
const db = new pg.Client(target().config);
await db.connect();
after(() => db.end());
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
async function login(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body = {}, row = {}, key = randomUUID()) =>
    call(op, {
      base,
      token,
      body,
      id: row.id,
      version: row.version,
      key,
      query: row.query,
    });
}
const [admin, other, warehouse] = await Promise.all(
  ["admin", "controller", "buyer"].map(login),
);
const basic = "skuId,title,pricePaise,publisher";
const header = basic + ",publisherName,category,costPaise,barcode\n";
// Keep this ISBN distinct from the alias and settlement rehearsals in ops verify.
const first =
  'RVREAD,"Reader, Class 5",19000,RVPRINT,সকাল প্রকাশনী,books,13150,9780131103627';
const csv =
  header +
  first +
  "\nRVNOTE,Exercise book,6000,RVPRINT,সকাল প্রকাশনী,notebooks,3500,008989747474";
const reason = "Publisher catalogue verified";
const deny = (p, code) => assert.rejects(p, { code });
const stage = (csv) => admin("stage", { csv });
const check = (p) => other("checkImport", {}, p);
const publish = async (p, plan) =>
  other("publish", { reviewKey: (plan ?? (await check(p))).reviewKey }, p);
const one = async (sql, ...values) => (await db.query(sql, values)).rows[0];

test("Review a mixed publisher list, approve purchasing and place Eastern Carrier copies in a class bin", async () => {
  await deny(warehouse("stage", { csv }), "ADMIN_COSTS_ONLY");
  await deny(warehouse("publisherDirectory"), "FORBIDDEN");
  await deny(
    stage(csv.replace("9780131103627", "9780131103628")),
    "INVALID_ISBN",
  );
  await deny(stage(csv.replace("9780131103627", "978-0-13-110362-8")), "INVALID_ISBN");
  await deny(stage(csv.replace("13150", "0")), "CHECK_UNIT_COST");
  await deny(stage(csv.replace("notebooks", "misc")), "CHECK_CATEGORY");
  const pending = await stage(csv),
    review = await check(pending);
  await deny(warehouse("checkImport", {}, pending), "FORBIDDEN");
  await deny(warehouse("importHistory", {}, pending), "FORBIDDEN");
  assert.equal(review.extended, true);
  assert.deepEqual(
    [review.rows[1].costPaise, review.rows[1].barcode],
    ["3500", "008989747474"],
  );
  assert.equal(review.additions, 2);
  assert.equal(review.issueCount, 0);
  assert.deepEqual(review.publishers, [
    { code: "RVPRINT", name: "সকাল প্রকাশনী", action: "CREATE" },
  ]);
  await deny(
    admin("publish", { reviewKey: review.reviewKey }, pending),
    "REVIEW_REQUIRED",
  );
  await deny(other("publish", {}, pending), "RECHECK_IMPORT");
  assert.equal(
    await one("select id from publishers where id='RVPRINT'"),
    undefined,
  );
  const key = randomUUID(),
    save = () =>
      other("publish", { reviewKey: review.reviewKey }, pending, key);
  assert.equal((await save()).posted, 2);
  assert.equal((await save()).posted, 2);
  const entry = (await admin("publisherDirectory")).items.find(
    (r) => r.id === "RVPRINT",
  );
  assert.deepEqual(
    [entry.titles, entry.incomplete, entry.reviewer, entry.batch],
    [2, 0, "controller", pending.id],
  );
  assert.equal(await one("select 1 from stock where sku='RVREAD'"), undefined);
  const product = (
    await warehouse("products", {}, { query: { q: "9780131103627" } })
  ).items[0];
  assert.equal(product.skuId, "RVREAD");
  assert.equal(product.title, "Reader, Class 5");
  assert.equal(product.costPaise, undefined);
  assert.deepEqual((await warehouse("products",{}, {query:{q:"978-0-13-110362-7"}})).items.map(x=>x.skuId),["RVREAD"]);
  const duplicate=await stage(header+"RVDUP,Duplicate,19000,RVPRINT,সকাল প্রকাশনী,books,13150,978-0-13-110362-7");
  await deny(publish(duplicate), "CATALOGUE_CONFLICT");
  const hyphenated=await stage(header+"RVSEP,Separated,19000,RVPRINT,সকাল প্রকাশনী,books,13150,978-3-16-148410-0");
  await publish(hyphenated);
  await deny(admin("addAlias",{skuId:"BK3",kind:"ISBN",label:"9783161484100",reason}),"RESERVED_CODE");
  assert.equal((await warehouse("products",{}, {query:{q:"9783161484100"}})).items[0].skuId,"RVSEP");
  const list = await admin("proposeRecipe", {
    eventId: "A",
    previous: null,
    academicYear: "2030-31",
    classLabel: "5",
    section: "Intake",
    language2: "Bengali",
    language3: null,
    kind: "BOOKS",
    reason,
    items: [
      { skuId: product.skuId, quantity: 1, edition: "2030", optional: false },
    ],
  });
  await other("decideRecipe", { approve: true, reason }, list);
  const destination = "warehouse",
    bin = await admin(
      "addBin",
      { label: "INTAKE-5", recipeId: list.id, sets: 5, due: "2030-06-01" },
      { id: destination },
    );
  const eta = new Date(Date.now() + 86400000).toISOString(),
    lines = [{ skuId: product.skuId, quantity: 5 }];
  const purchase = await admin("purchase", {
    reference: "PO-INTAKE",
    publisher: "RVPRINT",
    destination,
    expectedAt: eta,
    lines,
  });
  assert.equal(purchase.totalCostPaise, 65750);
  const po = await other("signPurchase", {}, purchase);
  const load = await warehouse(
    "addLoad",
    {
      carrier: "Eastern Carrier",
      lr: "EC-INTAKE",
      mode: "PICKUP",
      cartons: 1,
      eta,
    },
    po,
  );
  const desk = await warehouse("dockDesk", {}, { id: destination });
  const carton = desk.cartons.find((x) => x.loadId === load.id);
  assert.equal(
    desk.orders.find((x) => x.id === po.id).lines[0].barcode,
    "9780131103627",
  );
  await warehouse(
    "checkCarton",
    { checked: true, lines, exceptions: [] },
    { id: carton.id, version: po.version },
  );
  await warehouse(
    "routeStock",
    { ...lines[0], label: "INTAKE-5", carton: carton.id, checked: true },
    { id: bin.id, version: 1 },
  );
  assert.equal(
    (
      await one(
        "select sum(quantity)::int n from sort_log where bin=$1 and action='PLACE'",
        bin.id,
      )
    ).n,
    5,
  );
  await assert.rejects(
    db.query(
      "update publisher_profiles set name='Elsewhere' where publisher='RVPRINT'",
    ),
    {code:"P0001"},
  );
});

test("Four-column lists keep legacy access and obtain missing costs only via independent approval", async () => {
  const row = "OLDER,Printed Reader,4560,P1";
  const p = await warehouse("stage", { csv: basic + "\n" + row });
  await deny(
    admin(
      "reviseImport",
      { reason, csv: header + row + ",Press One,books,2300,ABC1234" },
      p,
    ),
    "KEEP_IMPORT_FORMAT",
  );
  assert.equal((await other("publish", {}, p)).posted, 1);
  const fix = await stage(header + row + ",Press One,books,2300,ABC1234");
  const review = await check(fix);
  assert.equal(review.completions, 1);
  assert.equal(review.publishers[0].action, "NAME");
  await publish(fix, review);
  assert.deepEqual(
    await one("select cost::int,barcode from products where sku='OLDER'"),
    { cost: 2300, barcode: "ABC1234" },
  );
  const overwrite = await stage(header + row + ",Press One,books,2301,ABC1234");
  await deny(publish(overwrite), "CATALOGUE_CONFLICT");
  assert.equal(
    (await one("select cost::int from products where sku='OLDER'")).cost,
    2300,
  );
});

test("Barcode, SKU, local aliases and publisher names are checked again at publication", async () => {
  const proposal = await stage(
    header + "IN-01,Title,4500,KLP,Kolkata Print,books,2900,TRIAL441",
  );
  const plan = await check(proposal);
  assert.equal(plan.issueCount, 0);
  const alias = await admin("addAlias", {
    label: "TRIAL441",
    kind: "NAME",
    skuId: "BK3",
    reason,
  });
  await deny(publish(proposal, plan), "CATALOGUE_CONFLICT");
  assert.equal(
    await one("select id from publishers where id='KLP'"),
    undefined,
  );
  await admin("retireAlias", { reason }, alias);
  const p = await stage(
    header + "IN-02,Title,4500,KLP,Kolkata Print,books,2900,TRIAL442",
  );
  await publish(p);
  await deny(publish(proposal, plan), "RECHECK_IMPORT");
  await publish(proposal);
  const conflict = await stage(
    header + "IN-03,Title,4500,NEWCODE,Kolkata Print,books,2900,IN-01",
  );
  const report = await check(conflict);
  assert.equal(report.issueCount, 2);
  await deny(publish(conflict), "CATALOGUE_CONFLICT");
  assert.equal(
    await one("select id from publishers where id='NEWCODE'"),
    undefined,
  );
});
