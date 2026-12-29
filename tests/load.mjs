import { call } from "../packages/api-client/index.ts";
import fs from "node:fs";
import { randomUUID as uuid } from "node:crypto";
import assert from "node:assert/strict";
if (process.env.APP_ENV !== "test") throw Error("isolated test only");
const base = "http://127.0.0.1:4100";
const users = JSON.parse(fs.readFileSync(".local/test/users.json"));
const sessions = [];
const mixed = process.argv.includes("--devices");
const distinct = mixed || process.argv.includes("--staff");
if (distinct) {
  const { target } = await import("../database/target.mjs");
  const { default: pg } = await import("pg");
  const { scryptSync } = await import("node:crypto");
  const db = new pg.Client(target().config);
  await db.connect();
  try {
    for (let i = 0; i < 100; i++) {
      const uid = "load" + i;
      users[uid] = uuid();
      await db.query("insert into users(uid,role,loc,device,password) values($1,'CASHIER',$2,$3,$4)",
        [uid, "ABCD"[i%4], uid+"-device", scryptSync(users[uid],uid,32).toString("hex")]);
    }
  } finally { await db.end(); }
}
async function setupLogin(userId) {
  const options = {
    base,
    body: { userId, password: users[userId] },
  };
  try {
    return await call("login", options);
  } catch (error) {
    // The worker-outage scenario shares a server with earlier browser tests.
    // Allow one fresh login window during setup only. Timed requests never retry.
    if (!process.argv.includes("--staff") || error.status !== 429 ||
        error.code !== "RATE_LIMIT" || !error.retryable) throw error;
    console.log("Staff setup reached the login limit. Waiting one minute before retrying.");
    await new Promise((resolve) => setTimeout(resolve, 61000));
    return call("login", options);
  }
}
for (let i = 0; i < (distinct ? 100 : 4); i++) {
  const locationId = "ABCD"[i%4];
  const userId = distinct ? "load" + i : "staff" + locationId;
  const { token, deviceId } = await setupLogin(userId);
  const { shiftId } = await call("openShift", {
    base,
    token,
    body: { deviceId, locationId, openingCashPaise: 0 },
  });
  sessions.push({ token, shiftId });
}
let monitor,admin;
try {
if (distinct) {
  const { default: pg } = await import("pg");
  const { target } = await import("../database/target.mjs");
  monitor = new pg.Client(target().config);
  await monitor.connect();
  if (mixed) admin=(await call("login",{base,body:{userId:"admin",password:users.admin}})).token;
}
const cpu = () => {
  const path = "/sys/fs/cgroup/cpu.stat";
  if (fs.existsSync(path)) return Number(fs.readFileSync(path,"utf8").match(/usage_usec (\d+)/)?.[1]);
};
for (const n of [4, 25, 50, 100]) {
  const floor=mixed && (await monitor.query("select coalesce(max(id),0) watermark from outbox")).rows[0].watermark;
  let concurrentReport;
  const startWall = performance.now();
  const startCpu = cpu();
  let peak = 0, sampling, sampleError;
  const timer = monitor && setInterval(() => {
    if (!sampling) sampling = monitor.query("select count(*)::int n from pg_stat_activity where datname=current_database()")
      .then(({rows}) => { peak = Math.max(peak, rows[0].n); })
      .catch(error => { sampleError = error; })
      .finally(() => { sampling = null; });
  }, 50);
  const times = { search: [], quote: [], checkout: [], ...(mixed ? {guest: [], guestSession: [], draft: [], estimate: [], submit: []} : {}) };
  const guests = mixed ? Promise.allSettled(Array.from({length:n}, async () => {
    const start = performance.now();
    const {token} = await call("guestSession", {base, body:{}});
    const sessionAt = performance.now();
    times.guestSession.push(sessionAt-start);
    const draft = await call("draft", {base, token, body:{eventId:"A"}});
    const draftAt = performance.now();
    times.draft.push(draftAt-sessionAt);
    const quote = await call("estimate", {base, token, id:draft.id, version:draft.version,
      body:{recipeId:"A-5-Hindi", exclude:["BK3"]}});
    const quoteAt = performance.now();
    times.estimate.push(quoteAt-draftAt);
    const order = await call("submit", {base, token, id:draft.id, version:quote.version,
      body:{quoteId:quote.quoteId}});
    assert.equal(order.state,"SUBMITTED");
    const submittedAt = performance.now();
    times.submit.push(submittedAt-quoteAt);
    times.guest.push(submittedAt-start);
    return order.id;
  })) : null;
  const results = await Promise.allSettled(
    Array.from({ length: n }, async (_, j) => {
      const { token, shiftId } = sessions[j % sessions.length];
      const saleIntentId = uuid();
      const t = performance.now();
      const search = await call("products", { base, token, query: { q: "BK6" } });
      assert(search.items.some(item=>item.skuId==="BK6" && !item.suggestion), "Missing exact SKU");
      times.search.push(performance.now() - t);
      const quoteStart = performance.now();
      const { quoteId, version, totalPaise } = await call("quote", {
        base,
        token,
        body: {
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
        },
      });
      times.quote.push(performance.now() - quoteStart);
      const start = performance.now();
      if(mixed&&!concurrentReport)concurrentReport=call("report",{base,token:admin}).then(data=>{
        assert.equal(data.cashPaise+data.cardPaise,data.items.reduce((sum,i)=>sum+i.totalPaise,0));
        return {ms:Math.round(performance.now()-start),rows:data.items.length};
      }).catch(error=>({error}));
      const r = await call("checkout", {
        base,
        token,
        version,
        body: {
          shiftId,
          saleIntentId,
          quoteId,
          handoverConfirmed: true,
          tenders: [{ kind: "CASH", amountPaise: totalPaise }],
        },
      });
      assert.ok(r.invoiceId && r.receiptId, "Checkout did not return both posting identifiers");
      times.checkout.push(performance.now() - start);
      return {invoice:r.invoiceId, receipt:r.receiptId};
    }),
  );
  const guestResults = await guests;
  if (monitor) {
    clearInterval(timer);
    await sampling;
    if(sampleError) throw sampleError;
    const memory = "/sys/fs/cgroup/memory.peak";
    console.log({concurrency:n, sampledConnections:peak,
      cumulativePeakMiB:fs.existsSync(memory) ? Math.ceil(Number(fs.readFileSync(memory,"utf8"))/1048576) : null,
      cpuPercentOfOneCore:startCpu ? Math.round((cpu()-startCpu)/(10*(performance.now()-startWall))) : null});
  }
  if (mixed) {
    assert(concurrentReport, "No concurrent report started. Check quote and search failures.");
    const during=await concurrentReport;
    if(during.error)throw during.error;
    let lag;
    for(let attempt=0;attempt<150;attempt++){
      lag=(await monitor.query(`select count(*) filter(where done is null)::int pending,
        round(max(extract(epoch from done-at))*1000)::int max_ms,
        count(*) filter(where op='checkout')::int posted from outbox where id>$1`,[floor])).rows[0];
      if(!lag.pending)break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert.equal(lag.pending,0);
    assert.equal(lag.posted,n);
    const final=await call("report",{base,token:admin});
    assert.equal(final.items.length,(await monitor.query("select count(*)::int n from invoices")).rows[0].n);
    assert.equal(new Set(final.items.map(i=>i.invoiceNumber)).size,final.items.length);
    assert.equal(final.cashPaise+final.cardPaise,final.items.reduce((sum,i)=>sum+i.totalPaise,0));
    console.log(JSON.stringify({concurrency:n,reportDuringCheckout:during,finalInvoices:final.items.length,duplicateInvoices:0,projection:lag}));
  }
  for (const [op, t] of Object.entries(times)) {
    t.sort((a, b) => a - b);
    console.log({
      concurrency: n,
      staffSessions: Math.min(sessions.length,n),
      op,
      p50ms: Math.round(t[Math.ceil(t.length * 0.5) - 1]),
      p95ms: Math.round(t[Math.ceil(t.length * 0.95) - 1]),
      errors: n - t.length,
    });
  }
  if (guestResults) {
    const failed=guestResults.filter(x=>x.status==="rejected");
    if(failed.length)console.error("Guest failures by response code",Object.fromEntries(Object.entries(Object.groupBy(failed,x=>x.reason?.code??"UNKNOWN")).map(([code,items])=>[code,items.length])));
    assert.equal(failed.length,0);
    assert.equal(new Set(guestResults.map(x=>x.value)).size,n);
  }
  assert.equal(results.filter((x) => x.status === "rejected").length, 0);
  assert.equal(new Set(results.map((x) => x.value.invoice)).size, n);
  assert.equal(new Set(results.map((x) => x.value.receipt)).size, n);
}

} finally {
  await monitor?.end();
}
