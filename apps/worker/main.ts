import { reorder } from "../../packages/planning.js";
import { pool, sql, releaseHolds } from "../api/core.js";
import { writeFileSync } from "node:fs";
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
    await all("begin");
    await all("select pg_advisory_xact_lock(87002)");
    for (const o of await all(
      "select * from orders where state in ('IN_REVIEW','APPROVED') and deadline<=now() order by deadline limit 50 for update skip locked",
    )) {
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
    if (pending.length || Date.now() - last > 900000) {
      const surplus = new Map<string, number>();
      for (const row of await all(
        `select p.*,coalesce(d.waiting,0) waiting,inbound+coalesce(a.timely,0)::integer timely,coalesce(a.uncertain,0)::integer uncertain,coalesce(units-held,0) free,x.id,coalesce(w.spare,0) spare from policy p left join backorder_demand d using(loc,sku) left join stock using(loc,sku) left join shortages x using(loc,sku) left join (select sku,greatest(0,units-held-protected) spare from stock join policy using(loc,sku) where loc='warehouse') w using(sku)
left join lateral (
 select sum(remaining) filter(where expected_at>=now() and expected_at<=p.needed_by) timely,
 sum(remaining) filter(where expected_at<now() or p.needed_by is null or expected_at>p.needed_by) uncertain
 from scheduled_supply where destination=p.loc and sku=p.sku
) a on true order by p.sku,p.loc`,
      )) {
        if (row.free > 0 && !row.id && !row.waiting) continue;
        const avail = surplus.get(row.sku) ?? row.spare;
        const { need, transfer, purchase } =
          row.target == null
            ? {
                need: row.waiting
                  ? Math.max(0, row.waiting - row.timely)
                  : null,
                transfer: 0,
                purchase: null,
              }
            : reorder(
                row.free,
                row.waiting,
                row.target,
                row.timely,
                row.loc === "warehouse" ? 0 : avail,
                row.pack,
                row.minimum_order,
              );
        surplus.set(row.sku, avail - transfer);
        await all(
          `insert into shortages(loc,sku,need,transfer,purchase,timely,uncertain,plan_version) values($1,$2,$3,$4,$5,$6,$7,$8) on conflict(loc,sku) do update set need=$3,transfer=$4,purchase=$5,timely=$6,uncertain=$7,plan_version=$8,revision=shortages.revision+1,updated=now() where (shortages.need,shortages.transfer,shortages.purchase,shortages.timely,shortages.uncertain,shortages.plan_version) is distinct from ($3,$4,$5,$6,$7,$8)`,
          row.loc,
          row.sku,
          need,
          transfer,
          purchase,
          row.timely,
          row.uncertain,
          row.plan_version,
        );
      }
      // This worker holds the transaction advisory lock. Arrival order is
      // independent of sequence numbers allocated by uncommitted writers.
      await all(`insert into replay_events(loc,actor,kind,order_id,revision)
        select loc,actor,op,case when revision is not null then resource::uuid end,revision
        from outbox where id=any($1) and (revision is not null or
          (actor is not null and op in ('allocateOffline','syncOffline','returnOffline','checkout','closeShift','openShift')))
        order by id`,pending.map(x=>x.id));
      await all("delete from replay_events where published < now()-interval '7 days'");
      await all(
        "update outbox set done=clock_timestamp() where id=any($1)",
        pending.map((x) => x.id),
      );
    }
    await all("commit");
    if (process.env.SERVICE === "worker") writeFileSync("/tmp/sweep", "ok");
    if (pending.length || !last || Date.now() - last > 900000)
      last = Date.now();
  } catch (e: any) {
    await all("rollback").catch(() => {});
    console.error({ job: "sweep", code: e.code });
  } finally {
    c.release();
  }
  if (!stopping) await new Promise((r) => setTimeout(r, 500));
} while (!stopping);
await pool.end();
