import { proposals } from "../api/replenish.js";
import { compatible } from "../api/readiness.js";
import { pool, releaseConnection, sql, releaseHolds, hosted } from "../api/core.js";
import { writeFileSync } from "node:fs";
if(!await compatible(pool,hosted))throw Error("Worker schema or role mismatch");
const sweepSeconds = Number(process.env.NBBH_SWEEP_SECONDS ?? 900);
if (!Number.isInteger(sweepSeconds) || sweepSeconds < 10 || sweepSeconds > 3600)
  throw Error("NBBH_SWEEP_SECONDS must be between 10 and 3600");
let heartbeat = 0,
  pruned = 0,
  consecutive = 0;
let stopping = false,
  last = 0;
process.on("SIGTERM", () => {
  stopping = true;
});
do {
  const c = await pool.connect().catch(() => null);
  if (!c) {
    console.error({ job: "sweep", code: "DB_UNAVAILABLE" });
    await new Promise((resolve) => setTimeout(resolve, 2000));
    continue;
  }
  const { all } = sql(c);
  try {
    const started=performance.now();
    await all("begin");
    await all("select pg_advisory_xact_lock(87002)");
    const active=(await all("select mode from service_gate where singleton for share"))[0]?.mode==="OPEN";
    if(active)for (const o of await all(
      "select * from orders where state in ('IN_REVIEW','APPROVED') and deadline<=now() and (state='IN_REVIEW' or not outstanding_payment(id,deadline)) order by deadline limit 50 for update skip locked",
    )) {
      // A callback may have committed between the selection snapshot and row lock.
      if(o.state==="APPROVED"&&(await all("select from orders where id=$1 and outstanding_payment(id,deadline)",o.id)).length) continue;
      await releaseHolds(sql(c), o);
      await all(
        "update orders set state=$2,deadline=null,claimant=null,version=version+1 where id=$1",
        o.id,
        o.state === "APPROVED" ? "EXPIRED" : "SUBMITTED",
      );
      await all(
        "insert into outbox(loc,op,resource) values($1,'timeout',$2)",
        o.event,
        o.id,
      );
    }
    const pending = await all(
      "select id from outbox where done is null order by id limit 500 for update skip locked",
    );
    const sweep = active && (
      pending.length > 0 ||
      !last ||
      Date.now() - last >= sweepSeconds * 1000 ||
      consecutive > 0);
    const pulse = sweep || Date.now() - heartbeat >= 15000;
    const prune = sweep && Date.now()-pruned>=3600000;
    let proposalCount = 0;
    if (sweep) {
      if (prune)
        await all("delete from auth_limits where started<now()-interval '24 hours'");
      // Preserve proposal order and revision semantics, avoiding one round trip per title.
      await all(`insert into policy(loc,sku,origin) select loc,sku,'BOOKLIST' from active_list_items
        order by loc,sku on conflict do nothing`);
      const changes = (await proposals(all)).map(
        ({ row, need, transfer, purchase }) => ({
          loc: row.loc,
          sku: row.sku,
          need,
          transfer,
          purchase,
          timely: row.timely,
          uncertain: row.uncertain,
          plan_version: row.plan_version,
        }),
      );
      proposalCount = changes.length;
      for (let start = 0; start < changes.length; start += 1000) {
        await all(
          `insert into shortages(loc,sku,need,transfer,purchase,timely,uncertain,plan_version)
          select * from jsonb_to_recordset($1::jsonb) as r(loc text,sku text,need int,transfer int,purchase int,timely int,uncertain int,plan_version int)
          order by sku,loc
          on conflict(loc,sku) do update set need=excluded.need,transfer=excluded.transfer,purchase=excluded.purchase,
            timely=excluded.timely,uncertain=excluded.uncertain,plan_version=excluded.plan_version,
            revision=shortages.revision+1,updated=now()
          where (shortages.need,shortages.transfer,shortages.purchase,shortages.timely,shortages.uncertain,shortages.plan_version)
          is distinct from (excluded.need,excluded.transfer,excluded.purchase,excluded.timely,excluded.uncertain,excluded.plan_version)`,
          JSON.stringify(changes.slice(start, start + 1000)),
        );
      }
    }
    if(pending.length){
      // This worker holds the transaction advisory lock. Arrival order is
      // independent of sequence numbers allocated by uncommitted writers.
      await all(
        `insert into replay_events(loc,actor,kind,order_id,revision)
        select loc,actor,op,case when revision is not null then resource::uuid end,revision
        from outbox where id=any($1) and (revision is not null or
          (actor is not null and op in ('allocateOffline','syncOffline','returnOffline','checkout','closeShift','openShift')))
        order by id`,
        pending.map((x) => x.id),
      );
      await all(
        "delete from replay_events where published < now()-interval '7 days'",
      );
      await all(
        "update outbox set done=clock_timestamp() where id=any($1)",
        pending.map((x) => x.id),
      );
    }
    if (pulse)
      await all(
        `insert into planning_worker(worker,heartbeat,completed,processed,proposals,interval_seconds)
    values ('replenishment',clock_timestamp(),case when $1 then clock_timestamp() end,$2,$3,$4)
    on conflict(worker) do update set heartbeat=excluded.heartbeat,interval_seconds=excluded.interval_seconds,
    completed=coalesce(excluded.completed,planning_worker.completed),
    processed=case when $1 then excluded.processed else planning_worker.processed end,
    proposals=case when $1 then excluded.proposals else planning_worker.proposals end`,
        sweep,
        pending.length,
        proposalCount,
        sweepSeconds,
      );
    await all("commit");
    if(sweep&&process.env.APP_ENV==="test"&&process.env.NBBH_MEASURE_SWEEP==="1")
      console.log("SWEEP_COMMIT",JSON.stringify({ms:Math.round(performance.now()-started),proposals:proposalCount,jobs:pending.length}));
    if (prune) pruned = Date.now();
    if (pulse) heartbeat = Date.now();
    if (sweep) last = Date.now();
    consecutive = 0;
    if (process.env.SERVICE === "worker" && process.env.DB_PROVIDER !== "ecs") writeFileSync("/tmp/sweep", "ok");
  } catch (e: any) {
    await all("rollback").catch(() => {});
    consecutive++;
    const code = /^[A-Z0-9_]{3,40}$/.test(String(e.code))
      ? e.code
      : "SWEEP_FAILED";
    console.error({ job: "sweep", code });
    await all(
      "insert into planning_failures(code,oldest,backlog) select $1,min(id),count(*)::int from outbox where done is null",
      code,
    ).catch(() => {});
  } finally {
    releaseConnection(c);
  }
  if (!stopping)
    await new Promise((r) =>
      setTimeout(r, Math.min(10000, 500 * 2 ** Math.min(5, consecutive))),
    );
} while (!stopping);
await pool.end();
