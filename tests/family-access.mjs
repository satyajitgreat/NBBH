import { test, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { call } from "../packages/api-client/index.ts";
import { familyQuoteDriftSQL } from "../scripts/family-control.mjs";
import { target } from "../database/target.mjs";

if (process.env.APP_ENV !== "test") throw Error("Synthetic family data only");
const db = new pg.Client(target().config);
await db.connect();
after(() => db.end());
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
const publicCall = (op, body) => call(op, { base, body });
test("Reconciliation detects quote and receipt discrepancies without touching stored orders", async () => {
  // Shadow the transactional tables with synthetic rows for this statement.
  const detail = (await db.query("select detail from recipes where id='A-5-Hindi'")).rows[0].detail;
  const [line, ...omitted] = detail.items;
  const totalPaise = line.quantity * line.pricePaise;
  const order = { ...detail, quoteId:"quote", items:[line], totalPaise, receiptId:"receipt",
    exclude:omitted.map((i)=>i.skuId) };
  async function drift(patch={}, amount=totalPaise, school="A", consent=patch, state="FUNDED") {
    const sql = `with orders as (
      select 'order'::text id,$1::jsonb detail,$2::text event,$5::text state
    ), quote_consents as (
      select 'order'::text order_id,'quote'::text quote,$4::jsonb detail where $4 is not null
    ), receipts as (
      select 'order'::text intent,'receipt'::text id,$3::bigint amount,'A'::text loc where $3 is not null
    ) ` + familyQuoteDriftSQL;
    const result = await db.query(sql, [{ ...order, ...patch }, school, amount, consent && {...order,...consent}, state]);
    return Number(result.rows[0].count);
  }
  assert.equal(await drift(), 0);
  const child = {...detail, items:[line],exclude:order.exclude,totalPaise};
  const combined = {...line,quantity:line.quantity*2};
  const pair = {childGroups:[child,child],items:[combined],totalPaise:totalPaise*2};
  assert.equal(await drift(pair,totalPaise*2),0);
  for (const field of ["classLabel","language2","language3","recipeVersion","academicYear","section","kind"]) {
    const wrong = {[field]:field === "recipeVersion" ? 99 : "other"};
    assert.equal(await drift(wrong),1,field);
    assert.equal(await drift({...pair,...wrong},totalPaise*2),1,field);
    assert.equal(await drift({...pair,childGroups:[child,{...child,...wrong}]},totalPaise*2),1,field);
  }
  assert.equal(await drift({...pair,exclude:[]},totalPaise*2),1);
  assert.equal(await drift({},totalPaise,"A",null),1);
  assert.equal(await drift({receiptId:null},null,"A",null,"REVISION_REQUIRED"),0);
  assert.equal(await drift({receiptId:null},null,"A",null,"SUBMITTED"),1);
  assert.equal(await drift({items:[{...line,issuedQuantity:line.quantity,released:true}]},totalPaise,"A",{},"CLOSED"),0);
  const all = {items:detail.items,exclude:[],totalPaise:detail.items.reduce((n,i)=>n+i.quantity*i.pricePaise,0)};
  assert.equal(await drift({...all,items:[...all.items].reverse()},all.totalPaise,"A",all),0);
  assert.equal(await drift({...pair,items:[line]},totalPaise*2),1);
  assert.equal(await drift({...pair,items:[combined,combined]},totalPaise*2),1);
  assert.equal(await drift({...pair,childGroups:[child,{...child,totalPaise:0}]},totalPaise*2),1);
  assert.equal(await drift({},totalPaise-1), 1);
  assert.equal(await drift({receiptId:"wrong"}), 1);
  assert.equal(await drift({totalPaise:totalPaise-1}), 1);
  assert.equal(await drift({},totalPaise,"B"), 1);
  assert.equal(await drift({exclude:[line.skuId]}), 1);
  assert.equal(await drift({exclude:[...order.exclude,"UNKNOWN"]}),1);
  assert.equal(await drift({exclude:[...order.exclude,order.exclude[0]]}),1);
  assert.equal(await drift({...pair,childGroups:[child,{...child,exclude:[...child.exclude,"UNKNOWN"]}]},totalPaise*2),1);
  assert.equal(await drift({items:[{...line,edition:"wrong"}]}), 1);
  assert.equal(await drift({items:[line,line],totalPaise:2*totalPaise},2*totalPaise), 1);
  assert.equal(await drift({exclude:[]}), 1);
  const changed = {items:[{...line,pricePaise:1}],totalPaise:line.quantity};
  assert.equal(await drift(changed,line.quantity), 1);
  const revised = {...changed,previous:{quoteId:"prior"}};
  assert.equal(await drift(revised,line.quantity), 0);
  assert.equal(await drift(revised,line.quantity,"A",{}), 1);
  assert.equal(await drift(revised,line.quantity,"A",{...revised,previous:{quoteId:"other"}}), 1);
  assert.equal(await drift({...revised,items:[{...line,pricePaise:0}],totalPaise:0},0), 1);
});
test("Bookshop pages contain only currently open published lists and reconcile to the school catalogue", async () => {
  const search = (query = {}) => call("findBooklists", { base, query });
  const expected = (await db.query(
    "select r.id from published_recipes r join family_events e on r.event=e.id where e.active",
  )).rows.map((r) => r.id);
  const first = await search();
  assert.equal(first.total, expected.length);
  assert.equal(first.items.length, 8);
  assert.ok(first.hasMore);
  const ids = first.items.map((r) => r.recipeId);
  for (let i=2; i<=Math.ceil(expected.length/8); i++) {
    const next = await search({ page: String(i) });
    assert.equal(next.page, i);
    assert.equal(next.hasMore, i*8 < expected.length);
    ids.push(...next.items.map((r) => r.recipeId));
  }
  assert.deepEqual(ids.sort(), expected.sort());
  const { items } = await call("catalogue", { base, id:"A" });
  const results = await search({ school: "A", grade:"5", q:"  hiNDI    maTHs " });
  assert.ok(results.items.length);
  for (const row of results.items) {
    assert.equal(row.eventId, "A");
    assert.equal(row.classLabel, "5");
    assert.equal(row.language2, "Hindi");
    const list = items.find((r) => row.recipeId === r.recipeId);
    assert.ok(list.items.some((i) => i.title === "Maths"));
    for (const opt of [false, true]) {
      const lines = list.items.filter((i) => !!i.optional === opt);
      assert.equal(row[opt ? "optionalPaise" : "requiredPaise"],
        lines.reduce((n,i) => n + i.quantity*i.pricePaise, 0));
    }
    assert.equal(row.copies,list.items.reduce((n,i) => n+i.quantity,0));
    assert.equal(row.optionalCopies,list.items.reduce((n,i) => n+(i.optional ? i.quantity : 0),0));
    assert.ok(!("items" in row));
    assert.doesNotMatch(JSON.stringify([row,list]), /"(cost|costPaise|margin|publisher|proposer|reviewer)":/);
  }
  assert.equal((await search({ school:"unlisted-school" })).total,0);
  for (const query of [{page:"0"},{page:"9999999"},{q:"x".repeat(81)},{role:"ADMIN"}])
    await assert.rejects(search(query), {status:422});
});
test("Recovery limits follow the order across both family entry points", async () => {
  const owner = await guest();
  const joining = await guest();
  const draft = await owner("draft", { body: { eventId: "A" } });
  const body = { id: draft.id, secret: draft.secret };
  await db.query(
    "insert into auth_limits values(encode(sha256(convert_to($1,'utf8')),'hex'),now(),15)",
    ["sensitive:recover:" + draft.id],
  );
  await assert.rejects(joining("restoreToFamily", { body }), { code: "RATE_LIMIT" });
  await assert.rejects(publicCall("recover", body), { code: "RATE_LIMIT" });
  assert.equal((await owner("track", { id: draft.id })).version, draft.version);
});
test("Family switcher isolates siblings and recovery moves only the chosen order", async () => {
  const [family, old, stranger] = await Promise.all([
    guest(),
    guest(),
    guest(),
  ]);
  await assert.rejects(call("familyOrders", { base }), { status: 401 });
  const first = await family("draft", { body: { eventId: "A" } });
  const second = await old("draft", { body: { eventId: "B" } });
  const third = await old("draft", { body: { eventId: "A" } });
  const request = {
    key: randomUUID(),
    body: { id: second.id, secret: second.secret },
  };
  const ids = async (f) =>
    (await f("familyOrders")).items.map((o) => o.id).sort();
  assert.deepEqual(await ids(stranger), []);
  await assert.rejects(
    stranger("restoreToFamily", {
      body: { id: second.id, secret: first.secret },
    }),
    { code: "INVALID_RECOVERY" },
  );
  assert.deepEqual(await ids(family), [first.id]);
  const restored = await family("restoreToFamily", request);
  assert.ok(restored.secret && restored.secret !== second.secret);
  assert.equal(restored.id, second.id);
  assert.equal(restored.version, second.version + 1);
  assert.equal((await family("restoreToFamily", request)).secret, undefined);
  assert.deepEqual(await ids(family), [first.id, second.id].sort());
  assert.deepEqual(await ids(old), [third.id]);
  assert.deepEqual(await ids(stranger), []);
  const listed = (await family("familyOrders")).items.find(
    (o) => o.id === second.id,
  );
  assert.equal(listed.eventId, "B");
  assert.equal(listed.state, "DRAFT");
  assert.deepEqual(
    Object.keys(listed).sort(),
    [
      "id",
      "eventId",
      "school",
      "state",
      "classLabel",
      "language2",
      "language3",
      "createdAt",
    ].sort(),
  );
  await assert.rejects(old("track", { id: second.id }), { status: 403 });
  await assert.rejects(publicCall("recover", request.body), {
    code: "INVALID_RECOVERY",
  });
  for (const [owner, row] of [
    [family, first],
    [family, restored],
    [old, third],
  ]) {
    await owner("withdraw", {
      id: row.id,
      version: row.version,
      body: { reason: "End sibling test" },
    });
  }
  const completed = await family("familyOrders");
  assert.equal(completed.items.length, 2);
  assert.ok(completed.items.every((o) => o.state === "CANCELLED"));
  await family("guestLogout");
  await assert.rejects(family("familyOrders"), { status: 401 });
});
async function guest() {
  const { token } = await publicCall("guestSession", {});
  return (op, fields = {}) => call(op, { base, token, ...fields });
}
test("Pickup queue pages by class and locates a family by reference without exposing a second school", async () => {
  const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
  const { token } = await publicCall("login", { userId:"reviewer", password:users.reviewer });
  const queue = (query, id="A") => call("queue", {base, token, query, id});
  await assert.rejects(queue({}, "B"), {status:403});
  await assert.rejects(queue({page:"0"}), {status:422});
  const filter = {scope:"ready", grade:"5", q:"Hindi"};
  const old = await queue(filter);
  const pending = [];
  for (let i=0; i<7; i++) {
    const f = await guest();
    for (let j=0; j<3; j++) {
      const draft = await f("draft", {body:{eventId:"A"}});
      const quote = await f("estimate", {id:draft.id, version:draft.version,
        body:{recipeId:"A-5-Hindi", exclude:[]}});
      const row = await f("submit", {id:quote.id, version:quote.version, body:{quoteId:quote.quoteId}});
      pending.push({f, row});
    }
  }
  const page = await queue(filter);
  assert.equal(page.ready, old.ready+21);
  assert.equal(page.items.length, 20);
  assert.equal(page.nextCursor, "2");
  assert.ok(page.grades.includes("5"));
  const next = await queue({...filter, page:page.nextCursor});
  assert.ok(next.items.length >= 1);
  assert.ok(!next.items.some(b=>page.items.some(a=>a.id===b.id)));
  const sample = pending[12].row;
  const single = await queue({q:sample.id.slice(-12).toUpperCase()});
  assert.deepEqual(single.items.map(x=>x.id), [sample.id]);
  assert.equal((await queue({q:sample.id, grade:"6"})).matched, 0);
  for (const {f,row} of pending)
    await f("withdraw", {id:row.id,version:row.version,body:{reason:"End queue test"}});
  assert.equal((await queue(filter)).ready, old.ready);
});
test("A lost family secret can be replaced only by the owner, without exposing it on retry", async () => {
  const [family, other] = await Promise.all([guest(), guest()]);
  const original = await family("draft", { body: { eventId: "A" } });
  const { id, version } = original;
  const key = randomUUID();
  await assert.rejects(other("replaceRestoreSecret", { id, version }), {
    status: 403,
  });
  const command = { id, version, key };
  const rotated = await family("replaceRestoreSecret", command);
  assert.ok(rotated.secret && rotated.secret !== original.secret);
  assert.equal(rotated.version, version + 1);
  assert.equal(
    (await family("replaceRestoreSecret", command)).secret,
    undefined,
  );
  await assert.rejects(family("replaceRestoreSecret", { id, version }), {
    status: 412,
  });
  await assert.rejects(publicCall("recover", { id, secret: original.secret }), {
    code: "INVALID_RECOVERY",
  });
  const saved = (
    await db.query("select result from commands where key=$1", [key])
  ).rows[0].result;
  assert.deepEqual(saved, { id, version: rotated.version });
  const detail = await family("track", { id });
  assert.equal(detail.secret, undefined);
  assert.equal(detail.state, "DRAFT");
  const recovered = await publicCall("recover", { id, secret: rotated.secret });
  assert.equal(recovered.id, id);
  assert.ok(recovered.secret && recovered.secret !== rotated.secret);
  await assert.rejects(family("track", { id }), { status: 403 });
  await assert.rejects(publicCall("recover", { id, secret: rotated.secret }), {
    code: "INVALID_RECOVERY",
  });
  await call("withdraw", {
    base,
    token: recovered.token,
    id,
    version: recovered.version,
    body: { reason: "End family test" },
  });
});
test("Signing out invalidates the session for every order, retaining recovery by its own secret", async () => {
  const family = await guest();
  const rows = await Promise.all(
    ["A", "B"].map((eventId) => family("draft", { body: { eventId } })),
  );
  for (const row of rows)
    assert.equal((await family("track", { id: row.id })).id, row.id);
  assert.equal((await family("guestLogout")).signedOut, true);
  for (const { id, secret } of rows) {
    await assert.rejects(family("track", { id }), { status: 401 });
    const x = await publicCall("recover", { id, secret });
    assert.equal(x.id, id);
    await call("withdraw", {
      base,
      token: x.token,
      id,
      version: x.version,
      body: { reason: "Closed synthetic order" },
    });
  }
});
test("Concurrent family drafts respect the three open order cap", async () => {
  const family = await guest();
  const results = await Promise.allSettled(
    Array.from({ length: 5 }, () =>
      family("draft", { body: { eventId: "A" } }),
    ),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 3);
  for (const r of results) {
    if (r.status === "rejected") assert.equal(r.reason.code, "LIMIT");
    else
      await family("withdraw", {
        id: r.value.id,
        version: r.value.version,
        body: { reason: "Closing test order" },
      });
  }
});
