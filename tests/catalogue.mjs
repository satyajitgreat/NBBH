import { test } from "node:test";
import assert from "node:assert/strict";
import { call } from "../packages/api-client/index.ts";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
assert.equal(process.env.APP_ENV, "test");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const base = "http://127.0.0.1:4100";
async function session(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, options) =>
    call(op, { base, token, key: randomUUID(), ...options });
}
const admin = await session("admin"),
  cashier = await session("cashier"),
  school = await session("school");
const search = (q, cursor, who = cashier) =>
  who("products", { query: cursor ? { q, cursor } : { q } });
test("typos suggest titles but do not approximate identifiers or interpret wildcards", async () => {
  const [geo] = (await search("Geograpy")).items;
  assert.equal(geo.skuId, "BK3");
  assert.equal(geo.suggestion, true);
  assert.equal(geo.available, (await search("BK3")).items[0].available);
  for (const q of ["BK3", "000000000003", "Geography", " Geography ", " BK3 ", " 000000000003 "]) {
    const { items } = await search(q);
    assert.equal(items[0].skuId, "BK3");
    assert.equal(items[0].suggestion, undefined);
    assert.deepEqual((await search(q, "50")).items, []);
  }
  for (const q of ["BK999999", "9780306406158", "%", "_"])
    assert.deepEqual((await search(q)).items, []);
});
test("extra whitespace in a pasted title keeps literal results on every page", async () => {
  for (const cursor of [undefined, "50"]) {
    const normal = await search("Practice title", cursor);
    assert.equal(normal.items.length, 50);
    assert(normal.items.every((item) => !item.suggestion));
    const padded = await search("  Practice   title  ", cursor);
    assert.deepEqual(padded.items, normal.items);
    assert.equal(padded.nextCursor, normal.nextCursor);
    assert.notEqual(padded.requestId, normal.requestId);
  }
});
test("ranked suggestions page without repeating a SKU", async () => {
  const first = await search("Practce title");
  assert.equal(first.items.length, 50);
  assert.equal(first.nextCursor, "50");
  const next = await search("Practce title", first.nextCursor);
  const both = [...first.items, ...next.items];
  assert.equal(new Set(both.map((x) => x.skuId)).size, 100);
  assert.ok(both.every((x) => x.suggestion));
});
test("local names are scoped and retired immediately for similar searches", async () => {
  const alias = await admin("addAlias", {
    body: {
      skuId: "BK2",
      kind: "NAME",
      label: "गणित पुस्तक",
      reason: "Catalogue test",
    },
  });
  try {
    const q = "गणित पुस्ताक";
    assert.deepEqual(
      (await search(q)).items.map((i) => i.skuId),
      ["BK2"],
    );
    assert.deepEqual((await search(q, null, school)).items, []);
  } finally {
    await admin("retireAlias", {
      id: alias.id,
      version: alias.version,
      body: { reason: "Fixture complete" },
    });
  }
  assert.deepEqual((await search("गणित पुस्ताक")).items, []);
});
