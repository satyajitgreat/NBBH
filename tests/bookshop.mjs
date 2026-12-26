import { test } from "node:test";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { call } from "../packages/api-client/index.ts";
if (process.env.APP_ENV !== "test") throw Error("Test data only");
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
const users = JSON.parse(readFileSync(".local/test/users.json"));
const login = async (userId) =>
  (await call("login", { base, body: { userId, password: users[userId] } }))
    .token;
test("Admin bookshop reflects public sets, versioned pickup details and the family workflow without disclosing orders", async () => {
  const [token, reviewer] = await Promise.all(["admin", "reviewer"].map(login));
  const guest = (await call("guestSession", { base })).token;
  const school = async () =>
    (await call("shopDesk", { base, token })).schools.find((s) => s.id === "A");
  const event = async () =>
    (await call("events", { base })).items.find((s) => s.id === "A");
  const before = await school();
  assert.ok(before.active);
  const query = { school: "A", grade: "5" };
  const lists = await call("shopLists", { base, token, query });
  assert.deepEqual(
    lists.items,
    (await call("findBooklists", { base, query })).items,
  );
  assert.ok(lists.items.length);
  const collection = {
    desk: "Library counter 2",
    hours: "Saturday, 9 am to noon",
    phone: "0000000000",
  };
  const request = {
    id: "A",
    key: randomUUID(),
    version: before.version,
    body: { collection },
  };
  for (const outsider of [guest, reviewer]) {
    for (const op of ["shopDesk", "shopLists", "publishNotice"])
      await assert.rejects(call(op, { ...request, base, token: outsider }), {
        status: 403,
      });
  }
  await assert.rejects(
    call("publishNotice", {
      ...request,
      base,
      token,
      body: { collection: { ...collection, phone: "invalid" } },
    }),
    { status: 422 },
  );
  const result = await call("publishNotice", { ...request, base, token });
  try {
    assert.equal(result.version, before.version + 1);
    assert.equal(
      (await call("publishNotice", { ...request, base, token })).version,
      result.version,
    );
    await assert.rejects(
      call("publishNotice", { ...request, base, token, key: randomUUID() }),
      { status: 412 },
    );
    assert.deepEqual((await event()).collection, collection);
    assert.equal((await event()).actor, undefined);
    const draft = await call("draft", {
      base,
      token: guest,
      body: { eventId: "A" },
    });
    const quote = await call("estimate", {
      base,
      token: guest,
      id: draft.id,
      version: draft.version,
      body: { recipeId: lists.items[0].recipeId, exclude: [] },
    });
    const submitted = await call("submit", {
      base,
      token: guest,
      id: draft.id,
      version: quote.version,
      body: { quoteId: quote.quoteId },
    });
    try {
      const current = await school();
      assert.equal(current.review, before.review + 1);
      assert.ok(!JSON.stringify(current).includes(draft.id));
    } finally {
      await call("withdraw", {
        base,
        token: guest,
        id: draft.id,
        version: submitted.version,
        body: { reason: "Close test order" },
      });
    }
  } finally {
    await call("publishNotice", {
      base,
      token,
      id: "A",
      version: result.version,
      body: { collection: before.collection ?? null },
    });
  }
  assert.deepEqual((await event()).collection, before.collection ?? null);
});
