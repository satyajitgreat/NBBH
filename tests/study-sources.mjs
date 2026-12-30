import test from "node:test";
import assert from "node:assert/strict";
import { createMonitor } from "../apps/customer/study/monitor.ts";
import { liveFact } from "../apps/customer/study/live-facts.ts";
import {
  periodic,
  ciaaw,
  nist,
  identities,
} from "../apps/customer/study/elements.ts";
import {
  classroomDemo,
  copper,
  studySources,
} from "../packages/contracts/studySources.ts";
import {
  recordedClassroom,
  recordedStaffCheck,
} from "../packages/ui/recordedRecovery.ts";
import { routes } from "../packages/contracts/index.ts";
import { sourceReport } from "../apps/api/studySources.ts";
import { recoveryRuns } from "../apps/admin/recoveryRuns.ts";
import { studyWalkthrough } from "../apps/api/studyWalkthrough.ts";
import { walkthroughHtml } from "../apps/admin/walkthroughHtml.ts";
import { responses } from "../packages/contracts/responses.ts";

test("all saved staff PNGs fit the API and offline player without accepting markup", async () => {
  const { screens } = responses.studyWalkthrough.parse(
    await studyWalkthrough(),
  );
  const html = await walkthroughHtml(screens);
  assert.equal(new Set(screens).size, 12);
  for (const screen of screens) {
    const png = Buffer.from(screen, "base64");
    assert.equal(png.readUInt32BE(16), 1366);
    assert.equal(png.readUInt32BE(20), 641);
    assert.ok(html.includes(screen));
  }
  await assert.rejects(walkthroughHtml(screens.slice(1)));
  for (const extra of ["</script>", "A".repeat(262144)]) {
    const invalid = [screens[0] + extra, ...screens.slice(1)];
    await assert.rejects(walkthroughHtml(invalid));
  }
});

test("rejects damaged, duplicated and out-of-order walkthrough frames", async () => {
  const { screens } = await studyWalkthrough();
  const changed = screens[0].replace(/^(.{100})(.)/, (_, start, char) =>
    start + (char === "A" ? "B" : "A"),
  );
  for (const invalid of [
    screens.with(0, changed),
    screens.with(0, screens[0].slice(0, -4)),
    screens.with(7, screens[2]),
    screens.with(7, screens[2]).with(2, screens[7]),
  ]) {
    responses.studyWalkthrough.parse({ screens: invalid });
    await assert.rejects(async () => walkthroughHtml(invalid), /capture/i);
  }
});

function table(url) {
  if (url === periodic)
    return Response.json({
      Table: {
        Columns: { Column: ["AtomicNumber", "Symbol", "Name"] },
        Row: identities.map((pair, i) => ({
          Cell: [String(i + 1), ...pair.split(":")],
        })),
      },
    });
  const rows = identities
    .slice(0, url === nist ? 92 : 118)
    .map(
      (pair, i) =>
        "<tr><td>" +
        (i + 1) +
        "</td><td>" +
        pair.replace(":", "</td><td>") +
        "</td></tr>",
    );
  return new Response("<table>" + rows.join("") + "</table>", {
    headers: { "Content-Type": "text/html" },
  });
}
const hi = { question: copper[0].question, lang: "hi", grade: 8 };
async function finish(drills) {
  const deadline = Date.now() + 20000;
  while (!Object.values(drills).every((test) => test.complete)) {
    assert.ok(Date.now() < deadline);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
test("saved administrator replays preserve the two independent live recovery traces", () => {
  assert.equal(recoveryRuns.length, 2);
  for (const [i, run] of recoveryRuns.entries()) {
    const { outage, retry, complete, withheld } = run.test;
    classroomDemo.parse({ enabled: true, test: run.test, cooldown: 0 });
    assert.equal(run.origin, ["Study Room", "Staff portal"][i]);
    assert.ok(
      complete && withheld && retry.complete && retry.symbol && retry.number,
    );
    assert.deepEqual(
      outage.attempts.map((a) => a.source),
      ["PubChem", "PubChem", "PubChem", "CIAAW", "NIST"],
    );
    assert.ok(outage.attempts.every((a) => a.status === 503 && !a.validated));
    assert.equal(outage.accepted, null);
    assert.equal(outage.retrieved, null);
    assert.equal(outage.cacheHits, 0);
    assert.equal(outage.elapsed, [1059, 839][i]);
    const { lookup } = retry;
    assert.equal(
      Date.parse(lookup.started) - Date.parse(outage.started) - outage.elapsed,
      [6618, 6504][i],
    );
    assert.equal(lookup.elapsed, [4316, 1397][i]);
    assert.equal(lookup.accepted, ["CIAAW", "PubChem"][i]);
    assert.deepEqual(
      lookup.attempts.map((a) => [a.source, a.at, a.status, a.validated]),
      i === 0
        ? [
            ["PubChem", 0, "unavailable", false],
            ["PubChem", 709, "unavailable", false],
            ["PubChem", 1436, "unavailable", false],
            ["CIAAW", 2117, 200, true],
          ]
        : [["PubChem", 0, 200, true]],
    );
    assert.ok(Date.parse(lookup.retrieved) >= Date.parse(lookup.started));
    assert.equal(lookup.cacheHits, 1);
    assert.equal(retry.followUpMs, 1);
  }
});
test("the fixed classroom exercise is shared, bounded and separate from staff and family lookups", async () => {
  for (const test of [recordedStaffCheck, recordedClassroom]) {
    classroomDemo.parse({ enabled: true, test, cooldown: 0 });
    assert.ok(
      test.withheld && test.complete && test.retry.symbol && test.retry.number,
    );
    assert.equal(test.retry.lookup.cacheHits, 1);
    assert.equal(test.outage.attempts.length, 5);
  }
  const calls = [];
  const monitor = createMonitor(async (url) => {
    calls.push(url);
    return table(url);
  });
  assert.deepEqual(monitor.demo(true, false), {
    enabled: false,
    test: null,
    cooldown: 0,
  });
  assert.equal(monitor.demo(false, true).test, null);
  const { test: exercise } = monitor.demo(true, true);
  assert.equal(exercise.complete, false);
  assert.equal(exercise, monitor.demo(true, true).test);
  assert.equal(exercise, monitor.demo(false, true).test);
  assert.ok(monitor.demo(false, true).cooldown > 0);
  assert.deepEqual(calls, []);
  await finish({ exercise });
  const result = classroomDemo.parse(monitor.demo(false, true));
  assert.equal(result.test.withheld, true);
  assert.equal(result.test.retry.lookup.accepted, "PubChem");
  assert.equal(result.test.retry.lookup.cacheHits, 1);
  assert.ok(result.test.retry.symbol && result.test.retry.number);
  assert.equal(exercise, monitor.demo(true, true).test);
  assert.deepEqual(calls, [periodic]);
  assert.deepEqual(monitor.report(false, true).recent, []);
  assert.equal(monitor.report(false, true).drills, null);
  assert.equal(
    classroomDemo.safeParse({ ...result, recent: [] }).success,
    false,
  );
  assert.doesNotMatch(
    JSON.stringify(result),
    /Copper|ताँबे|question|answer|cookie|https:/i,
  );
  await liveFact(hi, monitor.online);
  assert.deepEqual(calls, [periodic, periodic]);
  assert.equal(monitor.report(false, true).recent.length, 1);
  assert.equal(monitor.demo(true, false).test, null);
});
test("family and isolated drill caches stay separate and every step is measured", async () => {
  const calls = [];
  const monitor = createMonitor(async (url, init) => {
    calls.push(url);
    assert.equal(init.credentials, "omit");
    assert.deepEqual(Object.keys(init.headers), ["Accept"]);
    return table(url);
  });
  const initial = monitor.report(true, true);
  assert.equal(initial.drills.single.complete, false);
  assert.equal(initial.drills, monitor.report(true, true).drills);
  const [first, shared] = await Promise.all([
    liveFact(hi, monitor.online),
    liveFact(hi, monitor.online),
  ]);
  assert.equal(first.lesson.explanation, copper[0].answer);
  assert.deepEqual(first, shared);
  const next = await liveFact(
    { ...hi, question: copper[1].question, previous: first.about },
    monitor.online,
  );
  assert.equal(next.lesson.explanation, copper[1].answer);
  await finish(initial.drills);
  const data = studySources.parse(monitor.report(false, true));
  assert.deepEqual(calls.sort(), [ciaaw, nist, periodic, periodic].sort());
  const { recovery } = data.drills;
  assert.equal(recovery.withheld, true);
  assert.equal(recovery.outage.accepted, null);
  assert.equal(recovery.outage.cacheHits, 0);
  assert.deepEqual(
    recovery.outage.attempts.map((a) => [a.source, a.status]),
    [...Array(3).fill(["PubChem", 503]), ["CIAAW", 503], ["NIST", 503]],
  );
  assert.ok(recovery.retry.symbol && recovery.retry.number);
  assert.equal(recovery.retry.lookup.accepted, "PubChem");
  assert.equal(recovery.retry.lookup.cacheHits, 1);
  assert.equal(recovery.retry.lookup.attempts.length, 1);
  assert.deepEqual(monitor.report(true, true).drills, initial.drills);
  assert.equal(data.recent.length, 1);
  assert.equal(data.recent[0].accepted, "PubChem");
  assert.equal(data.recent[0].cacheHits, 1);
  for (const [test, source] of [
    [data.drills.single, "CIAAW"],
    [data.drills.double, "NIST"],
  ]) {
    assert.equal(test.lookup.accepted, source);
    assert.ok(test.symbol && test.number && test.complete);
    assert.equal(test.lookup.cacheHits, 1);
    assert.ok(test.followUpMs >= 0);
    assert.deepEqual(
      test.lookup.attempts.map((a) => [a.source, a.status, a.validated]),
      [
        ...Array(3).fill(["PubChem", 503, false]),
        ...(source === "NIST" ? [["CIAAW", 503, false]] : []),
        [source, 200, true],
      ],
    );
  }
  assert.doesNotMatch(
    JSON.stringify(data),
    /Copper|ताँबे|परमाणु|question|answer|cookie|https:/i,
  );
  assert.equal(
    studySources.safeParse({
      ...data,
      recent: [{ ...data.recent[0], question: "private" }],
    }).success,
    false,
  );
});
test("a continuing outage stops after one live recheck and never fabricates an answer", async () => {
  const calls = [];
  const monitor = createMonitor(async (url) => {
    calls.push(url);
    return new Response(null, { status: 503 });
  });
  const { drills } = monitor.report(true, true);
  await finish(drills);
  const { recovery } = studySources.parse(monitor.report()).drills;
  assert.equal(recovery.withheld, true);
  assert.equal(recovery.retry.lookup.attempts.length, 5);
  assert.equal(recovery.retry.lookup.accepted, null);
  assert.equal(recovery.retry.lookup.cacheHits, 0);
  assert.equal(recovery.retry.symbol, false);
  assert.equal(recovery.retry.number, false);
  assert.equal(recovery.retry.followUpMs, null);
  assert.equal(calls.filter((x) => x === periodic).length, 3);
  assert.deepEqual(monitor.report().recent, []);
});
test("only temporary table outages propose a recheck, in either language", async () => {
  const en = {
    ...hi,
    lang: "en",
    question: "What is the chemical symbol of copper?",
  };
  const offline = createMonitor(
    async () => new Response(null, { status: 503 }),
  );
  for (const reply of await Promise.all(
    [hi, en].map((q) => liveFact(q, offline.online)),
  )) {
    assert.deepEqual(reply, { source: "unconfirmed", retry: true });
  }
  for (const failure of [
    () => new Response(null, { status: 403 }),
    () =>
      new Response(null, { status: 503, headers: { "Retry-After": "120" } }),
    () => Response.json({}),
  ]) {
    assert.deepEqual(await liveFact(hi, createMonitor(failure).online), {
      source: "unconfirmed",
    });
  }
  assert.deepEqual(
    await liveFact(
      { ...en, question: "What is the chemical symbol of wonderland?" },
      createMonitor(table).online,
    ),
    { source: "unconfirmed" },
  );
});
test("no fake success on invalid HTTP 200, hard failure or live mode off", async () => {
  let count = 0;
  const monitor = createMonitor(async (url) => {
    count++;
    if (url === periodic) return Response.json({});
    if (url === ciaaw) return new Response(null, { status: 403 });
    throw Error("sensitive detail");
  });
  assert.equal(monitor.report(true, false).state, "disabled");
  assert.equal(count, 0);
  for (let i = 0; i < 13; i++)
    assert.equal((await liveFact(hi, monitor.online)).source, "unconfirmed");
  const { recent } = studySources.parse(monitor.report(false, true));
  assert.equal(recent.length, 12);
  assert.equal(recent[0].accepted, null);
  assert.deepEqual(
    recent[0].attempts.map((a) => a.status),
    [200, 403, "unavailable"],
  );
  assert.equal(recent[0].attempts[0].validated, false);
  assert.doesNotMatch(JSON.stringify(recent), /sensitive/);
});
test("a successful drill needs evidence of its accepted publisher and follow-up", () => {
  const report = test => ({ enabled: true, test, cooldown: 0 });
  const run = structuredClone(recordedStaffCheck);
  assert.equal(classroomDemo.safeParse(report(run)).success, true);
  for (const patch of [
    { accepted: "NIST" }, { retrieved: null },
    { attempts: [] },
    { attempts: run.retry.lookup.attempts.map(x => ({ ...x, status: 503 })) },
  ]) {
    const invalid = structuredClone(run);
    Object.assign(invalid.retry.lookup, patch);
    assert.equal(classroomDemo.safeParse(report(invalid)).success, false);
  }
  for (const patch of [{ symbol: false }, { lookup: { ...run.retry.lookup, cacheHits: 0 } }])
    assert.equal(classroomDemo.safeParse(report({ ...run, retry: { ...run.retry, ...patch } })).success, false);
  assert.equal(classroomDemo.safeParse(report({ ...run, withheld: false })).success, false);
});

test("monitor replies require bounded, correctly labelled UTF-8 JSON", async t => {
  const saved = process.env.NBBH_STUDY_MONITOR_KEY;
  t.after(() => {
    if (saved === undefined) delete process.env.NBBH_STUDY_MONITOR_KEY;
    else process.env.NBBH_STUDY_MONITOR_KEY = saved;
  });
  process.env.NBBH_STUDY_MONITOR_KEY = "a".repeat(64);
  const report = { state: "ready", recent: [], drills: null, cooldown: 0 };
  const body = JSON.stringify(report);
  const headers = { "content-type": "application/json; charset=utf-8", "content-length": String(body.length) };
  let reply;
  t.mock.method(globalThis, "fetch", async () => reply);
  reply = new Response(body, { headers });
  assert.deepEqual(await sourceReport(false), report);
  for (const [data, changes] of [
    [body, { "content-type": "application/json-patch+json" }],
    [body, { "content-length": "1" }],
    [body, { "content-length": "-1" }],
    [body + " ".repeat(32768), {}],
    [body, { "content-encoding": "gzip" }],
  ]) {
    reply = new Response(data, { headers: { ...headers, ...changes } });
    assert.equal((await sourceReport(false)).state, "disconnected");
  }
});

test("staff operations require ADMIN and the server bridge fails closed", async (t) => {
  assert.equal(routes.studySources[2], "ADMIN");
  assert.equal(routes.studyWalkthrough[2], "ADMIN");
  assert.equal(routes.runStudyChecks[2], "ADMIN");
  assert.throws(() =>
    routes.runStudyChecks[3].parse({ url: "https://example.org/" }),
  );
  const saved = process.env.NBBH_STUDY_MONITOR_KEY;
  t.after(() => {
    if (saved === undefined) delete process.env.NBBH_STUDY_MONITOR_KEY;
    else process.env.NBBH_STUDY_MONITOR_KEY = saved;
  });
  delete process.env.NBBH_STUDY_MONITOR_KEY;
  assert.equal((await sourceReport(false)).state, "unconfigured");
  process.env.NBBH_STUDY_MONITOR_KEY = "b".repeat(64);
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.match(
      url,
      /^http:\/\/(127\.0\.0\.1|customer):4102\/api\/study-sources$/,
    );
    assert.equal(init.method, "POST");
    assert.equal(init.redirect, "error");
    assert.equal(
      init.headers["x-study-monitor"],
      process.env.NBBH_STUDY_MONITOR_KEY,
    );
    assert.equal(init.headers.cookie, undefined);
    return Response.json(
      { question: "untrusted" },
      { headers: { "content-length": "24" } },
    );
  });
  assert.equal((await sourceReport(true)).state, "disconnected");
  assert.equal(fetch.mock.calls.length, 1);
  assert.equal(fetch.mock.calls[0].error, undefined);
});
