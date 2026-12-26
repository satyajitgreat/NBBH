import { test, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { call } from "../packages/api-client/index.ts";
import { target } from "../database/target.mjs";

if (process.env.APP_ENV !== "test") throw Error("Synthetic family data only");
const db = new pg.Client(target().config);
await db.connect();
after(() => db.end());
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
const publicCall = (op, body) => call(op, { base, body });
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
