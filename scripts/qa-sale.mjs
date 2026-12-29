import { countedDrawer } from "../scripts/count-fixture.mjs";
import { call } from "../packages/api-client/index.ts";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { target } from "../database/target.mjs";
import pg from "pg";
import { setTimeout as delay } from "node:timers/promises";

const container = process.env.COMPOSE_LOCAL === "yes";
const url = new URL(process.env.DATABASE_URL);
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(process.env.APP_ENV, container ? "local" : "test");
assert.equal(url.hostname, container ? "postgres" : "127.0.0.1");
assert.equal(url.pathname, container ? "/nbbh_local" : "/nbbh_test");
const db = new pg.Client(target().config);
await db.connect();
const scalar = async (sql) => (await db.query(sql)).rows[0].n;
try {
  assert.equal(await scalar("select count(*)::int n from invoices"), 0);
  const base = container ? "http://admin:4101" : "http://127.0.0.1:4101";
  const password = JSON.parse(
    readFileSync(".local/" + process.env.APP_ENV + "/users.json"),
  ).cashier;
  const { token, deviceId } = await call("login", {
    base,
    body: { userId: "cashier", password },
  });
  const invoke = (op, body, opts = {}) =>
    call(op, { base, token, body, ...opts });
  try {
    const { shiftId } = await invoke("openShift", {
      deviceId,
      locationId: "shop",
      openingCashPaise: 0,
    });
    const saleIntentId = randomUUID();
    const { quoteId, version, totalPaise } = await invoke("quote", {
      shiftId,
      saleIntentId,
      cartRevision: 1,
      fulfilmentMode: "IMMEDIATE",
      groups: [
        {
          groupId: "G",
          items: [{ skuId: "BK1", quantity: 1, disposition: "HAND_OVER" }],
        },
      ],
    });
    assert.equal(totalPaise, 10000);
    const body = {
      shiftId,
      saleIntentId,
      quoteId,
      handoverConfirmed: true,
      tenders: [{ kind: "CASH", amountPaise: totalPaise }],
    };
    const opts = { version, key: randomUUID() };
    const first = await invoke("checkout", body, opts);
    assert.ok(first.receiptId);
    assert.equal(
      (await invoke("checkout", body, opts)).receiptId,
      first.receiptId,
    );
    await invoke(
      "closeShift",
      countedDrawer(totalPaise),
      { id: shiftId, version: 1 },
    );
  } finally {
    await invoke("logout", {});
  }
  assert.equal(await scalar("select count(*)::int n from receipts"), 1);
  assert.equal(await scalar("select count(*)::int n from invoices"), 1);
  assert.ok(await scalar("select count(*)::int n from outbox"));
  for (let i = 0; i < 40; i++) {
    if (
      !(await scalar("select count(*)::int n from outbox where done is null"))
    )
      break;
    await delay(500);
  }
  assert.equal(
    await scalar("select count(*)::int n from outbox where done is null"),
    0,
  );
  console.log(
    "PASS one cash sale, same-key retry, drawer close and worker processing",
  );
} finally {
  await db.end();
}
