// Local protocol for rehearsing a provider bridge. Never authorizes a sale.
import { reviewJson } from "./review-json.mjs";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { instant } from "../packages/contracts/calendar.ts";
import { z } from "zod";
import { target } from "../database/target.mjs";
const ref = z.string().regex(/^[a-zA-Z0-9_.-]{1,100}$/);
const schema = z.strictObject({
  eventId: ref,
  paymentId: ref,
  orderId: z.uuid(),
  currency: z.literal("INR"),
  amountPaise: z.int().positive(),
  kind: z.enum(["PENDING", "FAILED", "CAPTURED", "SETTLED", "REVERSED"]),
  occurred: instant,
  settlement: ref.optional(),
});
export function inbox(pool, key) {
  if (!Buffer.isBuffer(key) || key.length < 32)
    throw Error("Missing callback key");
  const server = createServer(
    { requestTimeout: 10000, headersTimeout: 5000 },
    async (req, res) => {
      const finish = (code) => {
        res.writeHead(code, { connection: "close" });
        res.end();
      };
      try {
        if (
          req.method !== "POST" ||
          req.url !== "/callbacks" ||
          req.headers["content-type"] !== "application/json"
        )
          return finish(400);
        const ts = req.headers["x-signed-at"],
          mac = req.headers["x-signature"];
        if (
          !/^\d{10}$/.test(ts) ||
          Math.abs(Date.now() / 1000 - Number(ts)) > 300 ||
          !/^([a-f0-9]{64})$/.test(mac)
        )
          return finish(401);
        let size = 0,
          parts = [];
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 8192) return finish(413);
          parts.push(chunk);
        }
        const raw = Buffer.concat(parts);
        const signature = createHmac("sha256", key)
          .update(ts + ".")
          .update(raw)
          .digest();
        if (!timingSafeEqual(signature, Buffer.from(mac, "hex")))
          return finish(401);
        let body, e;
        try {
          body = new TextDecoder("utf8", {
            fatal: true,
            ignoreBOM: true,
          }).decode(raw);
          if (body.startsWith("\uFEFF")) return finish(400);
          e = schema.parse(reviewJson(body));
          if (
            (e.kind === "SETTLED") !== Boolean(e.settlement) ||
            Date.parse(e.occurred) > Date.now() + 300000
          )
            return finish(400);
        } catch {
          return finish(400);
        }
        // Keep the order locks through duplicate detection and conflict recording.
        // A conflicting event may name a different order from the first callback.
        const db = await pool.connect();
        let status = 204, discard = false;
        try {
          await db.query("begin");
          await db.query("select pg_advisory_xact_lock(hashtextextended($1,87069))", [e.eventId]);
          await db.query(
            "select id from orders where id=$1 or id=(select order_id from payment_evidence where event_id=$2) order by id for update",
            [e.orderId,e.eventId],
          );
          const inserted = await db.query(
            "insert into payment_evidence(event_id,payment_id,order_id,kind,amount,settlement,occurred,raw_body,signed_at,signature) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing returning event_id",
            [
              e.eventId,
              e.paymentId,
              e.orderId,
              e.kind,
              e.amountPaise,
              e.settlement,
              e.occurred,
              body,
              ts,
              mac,
            ],
          );
          if (!inserted.rowCount) {
            const prior = await db.query(
              "select 1 from payment_evidence where event_id=$1 and raw_body=$2",
              [e.eventId, body],
            );
            if (!prior.rowCount) {
              await db.query(
                "insert into payment_conflicts(event_id,payment_id,order_id,body_hash,raw_body,signed_at,signature) values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing",
                [
                  e.eventId,
                  e.paymentId,
                  e.orderId,
                  createHash("sha256").update(body).digest("hex"),
                  body,
                  ts,
                  mac,
                ],
              );
              status = 409;
            }
          }
          await db.query("commit");
        } catch (error) {
          await db.query("rollback").catch(() => { discard = true; });
          throw error;
        } finally {
          db.release(discard);
        }
        finish(status);
      } catch {
        finish(503);
      }
    },
  );
  server.maxConnections = 32;
  return server;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (!["test", "local"].includes(process.env.APP_ENV))
    throw Error("Simulation only");
  const pool = new pg.Pool({
    ...target().config,
    max: 4,
    connectionTimeoutMillis: 3000,
    statement_timeout: 5000,
  });
  inbox(pool, readFileSync(process.env.CALLBACK_KEY_FILE)).listen(
    4194,
    "127.0.0.1",
  );
}
