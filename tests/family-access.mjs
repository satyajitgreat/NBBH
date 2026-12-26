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
