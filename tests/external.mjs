import { inbox as auditInbox, inspectInbox } from "../scripts/audit-inbox.mjs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
import pg from "pg";
import { target } from "../database/target.mjs";
import { inbox } from "../scripts/payment-inbox.mjs";
import { spawnSync } from "node:child_process";
import { relay, receiver } from "../scripts/audit-relay.mjs";
if (process.env.APP_ENV !== "test") throw Error("Test only");
const c = new pg.Client(target().config);
await c.connect();
try {
  await test("callback integrity, replay, late capture, multiple attempts and settlement ordering", async () => {
    const key = randomBytes(32),
      orderId = randomUUID();
    const callbacks = new pg.Pool({...target().config,max:4});
    const server = inbox(callbacks, key);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const event = {
        eventId: "evt",
        orderId,
        paymentId: "pay",
        amountPaise: 5123,
        currency: "INR",
        occurred: new Date().toISOString(),
        kind: "CAPTURED",
      };
      const post = async (extra = {}, age = 0, k = key) => {
        const body = typeof extra === "string" ? extra : JSON.stringify({ ...event, ...extra }),
          ts = String(Math.floor(Date.now() / 1000) - age);
        const sig = createHmac("sha256", k)
          .update(ts + ".")
          .update(body)
          .digest("hex");
        return (
          await fetch(
            "http://127.0.0.1:" + server.address().port + "/callbacks",
            {
              method: "POST",
              headers: {
                "content-type": "application/json",
                "x-signature": sig,
                "x-signed-at": ts,
              },
              body,
            },
          )
        ).status;
      };
      const state = async () =>
        (
          await c.query(
            "select status from payment_review where payment_id='pay'",
          )
        ).rows[0]?.status;
      assert.equal(await post({}, 301), 401);
      assert.equal(await post({}, 0, randomBytes(32)), 401);
      assert.equal(await post({ currency: "USD" }), 400);
      const raw = JSON.stringify(event);
      for (const invalid of [
        raw.replace(":5123,", ":5123.0000000000000000001,"),
        raw.replace(":5123,", ":5123e0,"),
        raw.replace("{", '{"amount\\u0050aise":1,'),
        "\uFEFF" + raw,
        { occurred:"0000-01-01T00:00:00Z" },
        { occurred:"2000-01-01T00:00:00+16:00" },
      ]) assert.equal(await post(invalid),400);
      assert.equal(await state(), undefined);
      assert.equal(
        await post({ eventId: "settle", kind: "SETTLED", settlement: "bank" }),
        204,
      );
      assert.equal(await state(), "UNKNOWN_ORDER");
      await c.query(
        "insert into orders(id,state,detail,deadline) values($1,'APPROVED',$2,now()+interval '5 min')",
        [orderId, { totalPaise: 5123 }],
      );
      assert.equal(await state(), "MISSING_CAPTURE");
      assert.deepEqual(await Promise.all([post(), post()]), [204, 204]);
      const alternate = randomUUID();
      await c.query("insert into orders(id,state,detail,deadline) values($1,'APPROVED',$2,now()+interval '5 min')",
        [alternate,{totalPaise:100}]);
      const changed={amountPaise:100,orderId:alternate};
      assert.deepEqual(await Promise.all([post(changed),post(changed)]),[409,409]);
      assert.equal((await c.query("select outstanding_payment($1) held",[alternate])).rows[0].held,true);
      assert.equal((await c.query("select status from payment_status where payment_id='pay'")).rows[0].status,"EVENT_CONFLICT");
      assert.equal((await c.query("select count(*) from payment_conflicts")).rows[0].count,"1");
      assert.equal(
        (
          await c.query(
            "select from audit where outcome='INCIDENT' and op='paymentConflict'",
          )
        ).rowCount,
        1,
      );
      assert.equal(await state(), "BANK_REVIEW");
      await c.query("update orders set state='EXPIRED' where id=$1", [orderId]);
      assert.equal(await state(), "LATE_OR_CLOSED");
      assert.equal(await post({ eventId: "other", paymentId: "another" }), 204);
      assert.equal(await state(), "MULTIPLE_PAYMENTS");
      assert.equal(await post({ eventId: "reverse", kind: "REVERSED" }), 204);
      assert.equal(await state(), "REVERSAL");
      assert.equal(await post({ eventId: "conflict", amountPaise: 100 }), 204);
      assert.equal(await state(), "CONFLICT");
      assert.equal(
        (await c.query("select count(*) from payment_evidence")).rows[0].count,
        "5",
      );
      await assert.rejects(c.query("delete from payment_evidence"));
      const cutoff = spawnSync(process.execPath,["scripts/reconcile.mjs","--cutover"],{encoding:"utf8"});
      assert.equal(cutoff.status,1,cutoff.stderr);
      const report = JSON.parse(cutoff.stdout);
      assert.ok(report.blocked.includes("open_payment_reviews"));
      assert.equal(report.cleared,false);
    } finally {
      server.close();
      await callbacks.end();
    }
  });
  await test("separate notification and archive acknowledgements survive interrupted delivery", async () => {
    const target = {
      url: "https://example.invalid/inbox",
      token: "a".repeat(32),
    };
    assert.throws(() => receiver({ ...target, url: "http://example.invalid" }));
    assert.throws(() => receiver({ ...target, url: [target.url] }));
    await assert.rejects(
      receiver(target, async () => new Response(null, { status: 204 }))(
        "a",
        "b",
      ),
    );
    await c.query(
      "insert into audit(actor,op,outcome,reason) select 'private','signin','DENIED','restricted' from generate_series(1,5)",
    );
    const alerts = [],
      seen = new Set();
    let fail = true;
    const sinks = {
      alert: receiver(target, async (_, req) => {
        assert.ok(
          !req.body.includes("private") && !req.body.includes("restricted"),
        );
        alerts.push(JSON.parse(req.body).event);
        return new Response(null, {
          status: 204,
          headers: { "x-accepted-digest": req.headers["idempotency-key"] },
        });
      }),
      archive: async (body, id) => {
        seen.add(id);
        if (fail) throw Error("ack lost");
      },
    };
    assert.equal((await relay(c, "test", sinks)).failed, 1);
    assert.equal(alerts.at(-1).priority, "HIGH");
    assert.equal(alerts[0].op, "paymentConflict");
    assert.equal(alerts[0].priority, "HIGH");
    assert.ok(!("ref" in alerts[0]));
    fail = false;
    await c.query("begin");
    try {
      const {rows:[entry]}=await c.query("insert into audit(op,outcome) values('stub','INCIDENT') returning id");
      await c.query(`insert into audit_dispatch(event_id,channel,payload)
        select $1,channel,payload from audit_dispatch where channel='alert' limit 1`,[entry.id]);
      await assert.rejects(relay(c,"test",sinks),/scope mismatch/);
      assert.equal((await c.query("select from audit_receipts where event_id=$1",[entry.id])).rowCount,0);
    } finally { await c.query("rollback"); }
    for (const channel of ["alert","archive"]) {
      await c.query("begin");
      try {
        const {rows:[row]}=await c.query(`insert into audit(actor,op,outcome)
          values('private','stub',$1) returning id,at,op,outcome`,[channel==="alert"?"INCIDENT":"OK"]);
        const event = channel === "alert"
          ? {...row,record:null,attempts:0,priority:"HIGH",privateField:"restricted"}
          : {...row,record:{...row,actor:"changed"},attempts:null};
        await c.query("insert into audit_dispatch(event_id,channel,payload) values($1,$2,$3)",
          [row.id,channel,JSON.stringify({environment:"test",channel,event})]);
        let transmitted=false;
        await assert.rejects(relay(c,"test",{...sinks,[channel]:async body=>{
          if(JSON.parse(body).event.id===row.id) transmitted=true;
        }}),channel==="alert"?/Unrecognized key/:/archive content mismatch/);
        assert.equal(transmitted,false);
      } finally { await c.query("rollback"); }
    }
    const retry = await relay(c, "test", sinks);
    assert.equal(retry.alert, 0);
    assert.equal(retry.archive, seen.size);
    assert.deepEqual(await relay(c, "test", sinks), {
      alert: 0,
      archive: 0,
      failed: 0,
    });
  });
  await test(
    "disposable production-labelled relay writes both durable receivers and safely retries a lost acknowledgement",
    { skip: process.platform === "win32" },
    async () => {
      const servers = [],
        dirs = [],
        sinks = {};
      try {
        const token = randomBytes(32).toString("hex");
        for (const channel of ["alert", "archive"]) {
          const directory = await mkdtemp(join(tmpdir(), "nbbh-relay-"));
          dirs.push(directory);
          const server = await auditInbox({
            channel,
            directory,
            environment: "production",
            token,
          });
          servers.push(server);
          await new Promise((resolve) =>
            server.listen(0, "127.0.0.1", resolve),
          );
          const deliver = receiver(
            { url: "https://example.invalid/" + channel, token },
            (_, req) =>
              fetch(
                "http://127.0.0.1:" + server.address().port + "/" + channel,
                req,
              ),
          );
          let lost = true;
          sinks[channel] = async (body, id) => {
            await deliver(body, id);
            if (lost) {
              lost = false;
              throw Error("Lost response");
            }
          };
        }
        await c.query(
          "insert into audit(id,op,outcome) values(9007199254740993,'payeeMismatch','INCIDENT')",
        );
        assert.equal((await relay(c, "production", sinks)).failed, 2);
        assert.deepEqual(await relay(c, "production", sinks), {
          failed: 0,
          alert: 1,
          archive: 1,
        });
        for (const [i, channel] of ["alert", "archive"].entries()) {
          assert.deepEqual(await inspectInbox(dirs[i], channel, "production"), {
            channel,
            accepted: 1,
            high: i === 0 ? 1 : 0,
          });
        }
      } finally {
        for (const server of servers)
          await new Promise((resolve) => server.close(resolve));
        for (const dir of dirs) await rm(dir, { recursive: true, force: true });
      }
    },
  );
} finally {
  await c.end();
}
