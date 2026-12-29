import pg from "pg";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
import { readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import assert from "node:assert/strict";
const run = promisify(execFile),
  root = ".local/test/",
  verify = process.argv.includes("--verify");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(process.env.APP_ENV, verify ? "recovery" : "test");
async function connect() {
  // pg_ctl can report a running server before the named restore point has
  // been promoted. Hot standby is deliberately disabled for this replay.
  const config = target().config;
  const replay = process.argv.includes("--replay");
  const deadline = Date.now() + 60000;
  for (;;) {
    const client = new pg.Client(config);
    try {
      await client.connect();
      return client;
    } catch (error) {
      await client.end().catch(() => {});
      if (!replay || error.code !== "57P03" || Date.now() >= deadline)
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}
const db = await connect();
const rows = async () =>
  (
    await db.query(
      "select i.id, i.intent, r.id receipt from invoices i join receipts r using(intent) order by i.id",
    )
  ).rows;
const json = (name) => JSON.parse(readFileSync(root + name, "utf8"));
async function drain() {
  for (let n = 0; n < 150; n++) {
    if (
      !(await db.query("select 1 from outbox where done is null limit 1"))
        .rowCount
    )
      return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail("Worker did not drain");
}
try {
  if (process.argv.includes("--mark")) {
    assert.equal(new URL(process.env.DATABASE_URL).port, "55432");
    await db.query("select pg_create_restore_point('nbbh_verified_till')");
    await db.query("create table after_till_marker(id integer)");
    const {
      rows: [{ file }],
    } = await db.query("select pg_walfile_name(pg_current_wal_lsn()) file");
    await db.query("select pg_switch_wal()");
    for (let n = 0; n < 300; n++) {
      const {
        rows: [row],
      } = await db.query("select last_archived_wal from pg_stat_archiver");
      if (row.last_archived_wal === file) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(
      (await db.query("select last_archived_wal from pg_stat_archiver")).rows[0]
        .last_archived_wal,
      file,
    );
    assert.ok(
      (await db.query("select to_regclass('public.after_till_marker') marker"))
        .rows[0].marker,
    );
  } else if (process.argv.includes("--replay")) {
    assert.equal(new URL(process.env.DATABASE_URL).port, "55436");
    const {
      rows: [state],
    } = await db.query(
      "select pg_is_in_recovery() recovering,to_regclass('public.after_till_marker') marker",
    );
    assert.deepEqual(state, { recovering: false, marker: null });
    const live = json("live.json");
    assert.equal(live.length, 8);
    assert.deepEqual(await rows(), live);
    console.log(
      "PASS named point recovered all 8 original receipts including 5 after snapshot and excluded the later marker",
    );
  } else if (verify) {
    const restored = await rows(),
      expected = json("snapshot.json"),
      live = json("live.json");
    assert.deepEqual(restored, expected);
    assert.equal(live.length, restored.length + 5);
    assert.equal(json("live-control").ok, true);
    assert.equal(json("restored-control").ok, true);
    console.log(
      "PASS live snapshot, all reconciliation fields match. Restored",
      restored.length,
      "receipts. Post-snapshot sales requiring replay",
      live.length - restored.length,
    );
  } else {
    const base = "http://127.0.0.1:4100",
      { token, deviceId } = await call("login", {
        base,
        body: { userId: "school", password: json("users.json").school },
      });
    const api = (op, body, version) => call(op, { base, token, body, version });
    const { shiftId } = await api("openShift", {
      deviceId,
      locationId: "A",
      openingCashPaise: 0,
    });
    async function sale() {
      const saleIntentId = randomUUID();
      const q = await api("quote", {
        shiftId,
        saleIntentId,
        cartRevision: 1,
        fulfilmentMode: "IMMEDIATE",
        groups: [
          {
            groupId: "G",
            items: [{ skuId: "BK6", quantity: 1, disposition: "HAND_OVER" }],
          },
        ],
      });
      await api(
        "checkout",
        {
          shiftId,
          saleIntentId,
          quoteId: q.quoteId,
          handoverConfirmed: true,
          tenders: [{ kind: "CASH", amountPaise: q.totalPaise }],
        },
        q.version,
      );
    }
    for (let i = 0; i < 3; i++) await sale();
    await drain();
    await db.query("begin isolation level repeatable read read only");
    const snapshot = (await db.query("select pg_export_snapshot() id")).rows[0]
      .id;
    const first = await rows();
    assert.ok(first.length >= 3);
    writeFileSync(root + "snapshot.json", JSON.stringify(first));
    await Promise.all([
      run("pg_dump", [
        "--no-password",
        "--snapshot=" + snapshot,
        "-Fc",
        "-f",
        root + "live.dump",
        "nbbh_test",
      ]),
      (async () => {
        for (let i = 0; i < 5; i++) await sale();
      })(),
    ]);
    // All five later sales have committed. A fresh report would include
    // them and any worker heartbeats that arrived while the dump ran.
    const report = (id) => run(process.execPath, ["scripts/reconcile.mjs"], {
      env: { ...process.env, NBBH_TEST_EXPORTED_SNAPSHOT: id },
    });
    await assert.rejects(report(snapshot + "-bad"), /Invalid drill snapshot/);
    const { stdout } = await report(snapshot);
    writeFileSync(root + "snapshot-control", stdout);
    console.log("PASS source report imported the dump snapshot after five later sales");
    assert.deepEqual(await rows(), first);
    await db.query("commit");
    await drain();
    writeFileSync(root + "live.json", JSON.stringify(await rows()));
  }
} finally {
  await db.end();
}
