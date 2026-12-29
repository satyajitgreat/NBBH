import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import { inbox, inspectInbox } from "../scripts/audit-inbox.mjs";
for (const channel of ["alert", "archive"])
  test(
    "durable " +
      channel +
      " acknowledgement survives retries and detects damage",
    { skip: process.platform === "win32" },
    async () => {
      const directory = await mkdtemp(join(tmpdir(), "nbbh-inbox-")),
        token = randomBytes(32).toString("hex"),
        environment = "test";
      const server = await inbox({ directory, channel, token, environment });
      try {
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const base = {
          id: "4",
          outcome: "INCIDENT",
          op: "payeeMismatch",
          at: new Date().toISOString(),
        };
        const event =
          channel === "alert"
            ? { ...base, priority: "HIGH", attempts: 0, record: null }
            : { ...base, record: base, attempts: null };
        const body = JSON.stringify({ environment, channel, event });
        const hash = (b) => createHash("sha256").update(b).digest("hex");
        const send = (raw = body, key = hash(raw), auth = token) =>
          fetch("http://127.0.0.1:" + server.address().port + "/" + channel, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "idempotency-key": key,
              authorization: "Bearer " + auth,
            },
            body: raw,
          });
        assert.equal((await send(body, "wrong")).status, 400);
        assert.equal((await send(body, hash(body), "bad")).status, 401);
        assert.equal(
          (
            await send(
              JSON.stringify({
                environment,
                channel,
                event: { ...event, unexpected: "private" },
              }),
            )
          ).status,
          422,
        );
        assert.equal((await send(body.replace("{", '{"environment":"staging",'))).status,422);
        if(channel==="archive"){
          for(const id of [["4"],9007199254740992]) {
            const invalid = {...event,record:{...base,id}};
            assert.equal((await send(JSON.stringify({environment,channel,event:invalid}))).status,422);
          }
          const inconsistent={...event,record:{...base,at:"2001-01-01T00:00:00.000Z"}};
          assert.equal((await send(JSON.stringify({environment,channel,event:inconsistent}))).status,422);
        }
        for (const result of await Promise.all([send(), send(), send()])) {
          assert.equal(result.status, 204);
          assert.equal(result.headers.get("x-accepted-digest"), hash(body));
        }
        assert.deepEqual(await inspectInbox(directory, channel, environment), {
          channel,
          accepted: 1,
          high: channel === "alert" ? 1 : 0,
        });
        assert.equal(
          (await send(body.replaceAll("payeeMismatch", "paymentConflict")))
            .status,
          503,
        );
        assert.equal(
          (await inspectInbox(directory, channel, environment)).accepted,
          1,
        );
        await writeFile(join(directory, "4.accepted"), "corrupt");
        await assert.rejects(inspectInbox(directory, channel, environment));
        assert.equal((await send()).status, 503);
      } finally {
        server.close();
        await rm(directory, { recursive: true, force: true });
      }
    },
  );
