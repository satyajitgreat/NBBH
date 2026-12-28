import assert from "node:assert/strict";

// Make two requests wait on a real command lock. No sleeps to guess whether
// the first request has already committed before the second one starts.
export async function overlappingCommands(db, key, send) {
  await db.query("begin");
  let results;
  try {
    await db.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [key]);
    results = Promise.allSettled([send(), send()]);
    const limit = Date.now() + 4500;
    let queued = 0;
    while (queued < 2 && Date.now() < limit) {
      const waiting = await db.query(`select count(*) as total from pg_locks a join pg_locks b
        on (a.locktype,a.database,a.classid,a.objid,a.objsubid)=(b.locktype,b.database,b.classid,b.objid,b.objsubid)
        where a.pid=pg_backend_pid() and a.locktype='advisory' and a.granted and not b.granted`);
      queued = Number(waiting.rows[0].total);
      if (queued < 2) await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(queued, 2, "both requests must overlap");
  } finally {
    await db.query("rollback");
  }
  const responses = await results;
  assert.deepEqual(
    responses.map(x => x.status === "fulfilled" ? "ok" : x.reason.code),
    ["ok", "ok"],
  );
  return responses.map(x => x.value);
}
