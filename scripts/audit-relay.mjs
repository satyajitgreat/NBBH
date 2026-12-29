import { reviewJson } from "./review-json.mjs";
import { envelope } from "./audit-inbox.mjs";
import { isDeepStrictEqual } from "node:util";
import pg from "pg";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { target } from "../database/target.mjs";

export function receiver(config, send = fetch) {
  if (typeof config.url !== "string") throw Error("Invalid receiver");
  const url = new URL(config.url);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    typeof config.token !== "string" || !/^\S{32,512}$/.test(config.token)
  )
    throw Error("Invalid receiver");
  return async (body, id) => {
    const r = await send(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + config.token,
        "idempotency-key": id,
      },
      body,
    });
    await r.body?.cancel();
    if (r.status !== 204 || r.headers.get("x-accepted-digest") !== id)
      throw Error("Missing durable acknowledgement");
  };
}
export function auditSinks(config, env) {
  const {alert, archive} = config;
  if (!["staging","production"].includes(env.APP_ENV) || env.DB_ROLE !== "app" ||
      (env.APP_ENV === "production" && (env.DB_PROVIDER !== "lightsail" ||
       config.environment !== env.APP_ENV || config.releaseId !== env.NBBH_RELEASE_ID ||
       !config.releaseId)) ||
      (config.environment && config.environment !== env.APP_ENV) ||
      new URL(alert.url).origin === new URL(archive.url).origin || alert.token === archive.token)
    throw Error("Invalid audit destinations");
  return { alert: receiver(alert), archive: receiver(archive) };
}
export async function relay(client, env, sinks) {
  const counts = { alert: 0, archive: 0, failed: 0 };
  if (
    !(await client.query("select pg_try_advisory_lock(87069) locked")).rows[0]
      .locked
  )
    throw Error("Relay busy");
  try {
    for (const channel of ["alert", "archive"]) {
      const { rows } = await client.query(
        `select a.id,a.at,a.outcome,a.op,
 case when $1='archive' then case when a.id > 9007199254740991
   then to_jsonb(a) || jsonb_build_object('id',a.id::text) else to_jsonb(a) end end record,
 case when $1='alert' then (select count(*)::int from audit b where b.outcome='DENIED'
 and b.actor is not distinct from a.actor and b.op=a.op and b.at between a.at-interval '10 minutes' and a.at) end attempts
 from audit a where ($1='archive' or a.outcome in ('DENIED','INCIDENT'))
 and not exists(select from audit_receipts r where r.event_id=a.id and r.channel=$1)
 order by ($1='alert' and a.outcome='INCIDENT') desc,a.id limit 100`,
        [channel],
      );
      for (const row of rows) {
        if (channel === "alert")
          row.priority =
            row.outcome === "INCIDENT" || row.attempts >= 5 ? "HIGH" : "REVIEW";
        // Freeze the first envelope before contacting the receiver. Later audit
        // entries or changed formatting must not change the retry key.
        await client.query(
          "insert into audit_dispatch(event_id,channel,payload) values($1,$2,$3) on conflict do nothing",
          [
            row.id,
            channel,
            JSON.stringify({ environment: env, channel, event: row }),
          ],
        );
        const body = (
          await client.query(
            "select payload from audit_dispatch where event_id=$1 and channel=$2",
            [row.id, channel],
          )
        ).rows[0].payload;
        // Validate frozen retries locally before sending their bytes. An alert
        // must never carry an archive row, even if the event identity matches.
        const saved = envelope(Buffer.from(body), channel, env);
        if (saved.id !== row.id || saved.op !== row.op ||
            saved.outcome !== row.outcome || saved.at !== row.at.toISOString())
          throw Error("Audit envelope scope mismatch");
        // PostgreSQL can render the original timestamp in a different session
        // zone. Compare its instant in envelope() and all other fields here.
        if (channel === "archive" &&
            !isDeepStrictEqual({...saved.record, at:row.record.at}, row.record))
          throw Error("Audit archive content mismatch");
        const digest = createHash("sha256").update(body).digest("hex");
        try {
          await sinks[channel](body, digest);
        } catch {
          counts.failed++;
          break;
        }
        await client.query(
          "insert into audit_receipts(event_id,channel,digest) values($1,$2,$3)",
          [row.id, channel, digest],
        );
        counts[channel]++;
      }
    }
    return counts;
  } finally {
    await client.query("select pg_advisory_unlock(87069)");
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const sinks = auditSinks(reviewJson(
      readFileSync("/run/secrets/audit_receivers", "utf8"),
    ), process.env);
    const c = new pg.Client({
      ...target().config,
      connectionTimeoutMillis: 5000,
      statement_timeout: 10000,
    });
    await c.connect();
    try {
      const result = await relay(c, process.env.APP_ENV, sinks);
      console.log(JSON.stringify(result));
      if (result.failed) process.exitCode = 1;
    } finally {
      await c.end();
    }
  } catch {
    console.error("Audit relay unavailable");
    process.exitCode = 1;
  }
}
