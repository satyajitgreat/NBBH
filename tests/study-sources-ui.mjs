import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { mockApiReply } from "./mock-api-reply.mjs";
import { copper } from "../packages/contracts/studySources.ts";
import { testGuidedReplay, testSavedRuns } from "./study-saved-runs-ui.mjs";
import { savedPath, testWalkthrough } from "./study-walkthrough-ui.mjs";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const staff = "http://127.0.0.1:4101";
const path = "/api/v1/admin/study-sources";
const nav = (page) =>
  page.getByRole("button", { name: "Study Room sources", exact: true });
const login = async (user) => {
  const page = await browser.newPage();
  await page.goto(staff);
  await page.getByLabel("Staff ID").fill(user);
  await page.getByLabel("Password").fill(users[user]);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  return page;
};
try {
  const probe = await fetch("http://127.0.0.1:4102/api/study-sources");
  assert.equal(probe.status, 404);
  assert.equal((await fetch(staff + path)).status, 401);
  assert.equal((await fetch(staff + savedPath)).status, 401);
  const other = await login("manager");
  await other.goto(staff + "/#recovery-replays");
  await other.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  assert.equal(
    await other.getByRole("region", { name: "Recovery walkthrough" }).count(),
    0,
  );
  assert.equal(await nav(other).count(), 0);
  assert.equal(
    await other.getByRole("link", { name: /Open guided replay/ }).count(),
    0,
  );
  assert.equal((await other.request.get(staff + path)).status(), 403);
  assert.equal((await other.request.get(staff + savedPath)).status(), 403);
  assert.equal(
    await other.getByRole("button", { name: "Saved walkthrough" }).count(),
    0,
  );
  const post = {
    data: {},
    headers: {
      Origin: staff,
      "X-Request-ID": "study-ui",
      "Idempotency-Key": "study-ui",
    },
  };
  assert.equal(
    (await other.request.post(staff + path + "/check", post)).status(),
    403,
  );
  await other.close();

  const page = await login("admin");
  const dashboard = page.getByRole("region", { name: "Study Room sources" });
  const diagnostics = dashboard.getByRole("region", {
    name: "Publisher diagnostics",
  });
  const tour = dashboard.getByRole("region", { name: "Recovery walkthrough" });
  const first = page.waitForResponse(staff + path);
  await nav(page).click();
  const response = await first;
  assert.equal(response.status(), 200);
  assert.match(response.headers()["cache-control"], /no-store/);
  assert.equal((await response.json()).state, "ready");
  await dashboard.getByText("Test trusted fallbacks").waitFor();
  await testGuidedReplay(page);
  await testWalkthrough(page);
  assert.equal(
    (
      await page.request.post(staff + path + "/check", {
        ...post,
        data: { url: "https://example.org" },
      })
    ).status(),
    422,
  );
  // No public network in CI. Only the browser drill uses a synthetic reply.
  // The real retry, cache, and validation sequence runs in study-sources.mjs.
  const at = new Date().toISOString();
  const scenario = (source) => ({
    symbol: true,
    number: true,
    complete: true,
    followUpMs: 7,
    lookup: {
      started: at,
      retrieved: at,
      elapsed: 1488,
      accepted: source,
      cacheHits: 1,
      attempts: [
        "PubChem",
        "PubChem",
        "PubChem",
        "CIAAW",
        ...(source === "NIST" ? ["NIST"] : []),
      ].map((name, i) => ({
        source: name,
        status: name === source ? 200 : 503,
        validated: name === source,
        at: [0, 250, 750, 755, 800][i],
      })),
    },
  });
  const sample = {
    state: "ready",
    recent: [],
    drills: {
      single: scenario("CIAAW"),
      double: scenario("NIST"),
      recovery: {
        outage: {
          ...scenario("NIST").lookup,
          cacheHits: 0,
          accepted: null,
          retrieved: null,
          attempts: scenario("NIST").lookup.attempts.map((a) => ({
            ...a,
            status: 503,
            validated: false,
          })),
        },
        retry: null,
        withheld: true,
        complete: false,
      },
    },
    cooldown: 30000,
    serverTime: at,
  };
  // The dashboard keeps polling while the saved runs play. Only a POST
  // starts the simulated check, just like the real monitor.
  let checkStarted = false;
  const show = (route) =>
    route.fulfill({
      json: mockApiReply(
        route,
        checkStarted ? sample : { ...sample, drills: null, cooldown: 0 },
      ),
    });
  await page.route("**" + path, show);
  await page.route("**" + path + "/check", (route) => {
    assert.equal(route.request().method(), "POST");
    assert.deepEqual(route.request().postDataJSON(), {});
    checkStarted = true;
    return show(route);
  });
  await tour.getByText("Recorded example").waitFor();
  await testSavedRuns(page, tour);
  const refresh = page.waitForResponse(staff + path);
  await dashboard.getByRole("button", { name: "Refresh now" }).click();
  assert.equal((await (await refresh).json()).drills, null);
  await tour.getByRole("button", { name: "Run all three checks" }).click();
  const recovery = dashboard.getByRole("region", {
    name: "Three-source recovery",
  });
  await recovery.getByText(/Waiting to recheck/).waitFor();
  assert.equal(await recovery.getByText("Simulated · 503").count(), 5);
  assert.equal(await recovery.getByRole("link").count(), 0);
  assert.equal(
    await recovery.getByText(copper[0].answer, { exact: true }).count(),
    0,
  );
  await recovery.getByText(/पुष्टि नहीं हो सकी/).waitFor();
  await tour.getByText(/पुष्टि नहीं हो सकी/).waitFor();
  assert.equal(await tour.getByRole("link").count(), 0);
  sample.drills.recovery.retry = scenario("CIAAW");
  sample.drills.recovery.retry.followUpMs = null;
  sample.drills.recovery.complete = true;
  await recovery.getByText("Recovery verified").waitFor();
  await recovery.getByText("Time not recorded").waitFor();
  assert.equal(await recovery.getByText("Live · 503").count(), 3);
  await diagnostics
    .getByText(copper[1].answer, { exact: true })
    .first()
    .waitFor();
  for (const text of [
    "PubChem · Retry 1",
    "PubChem · Retry 2",
    copper[0].answer,
    copper[1].answer,
    "Verified from cache · No new publisher request",
  ])
    assert.equal(
      await diagnostics.getByText(text, { exact: true }).count(),
      text.startsWith("PubChem") ? 4 : 3,
    );
  assert.equal(await diagnostics.getByText("Simulated · 503").count(), 12);
  assert.equal(await diagnostics.getByText("Live · 200").count(), 3);
  assert.deepEqual(
    await diagnostics
      .getByRole("link")
      .evaluateAll((links) => links.map((a) => a.hostname)),
    ["ciaaw.org", "ciaaw.org", "physics.nist.gov"],
  );
  await dashboard.getByRole("button", { name: "Pause updates" }).click();
  await dashboard.getByText(/Updates paused/).waitFor();
  await tour.getByText(copper[1].answer, { exact: true }).waitFor();
  await tour.getByRole("button", { name: "Replay this run" }).click();
  assert.equal(await tour.getByText("Simulated · 503").count(), 5);
  await tour.getByRole("button", { name: /Follow-up/ }).click();
  await tour.getByText(copper[1].answer, { exact: true }).waitFor();
  assert.equal(
    await tour.getByRole("link").getAttribute("href"),
    "https://ciaaw.org/atomic-weights.htm",
  );
  sample.drills.recovery.retry = {
    lookup: sample.drills.recovery.outage,
    symbol: false,
    number: false,
    followUpMs: null,
    complete: true,
  };
  await dashboard.getByRole("button", { name: "Refresh now" }).click();
  await recovery.getByText("Still unavailable").waitFor();
  await tour.getByText("Replay · last check").waitFor();
  await tour.getByRole("button", { name: "Recorded example" }).click();
  await tour.getByRole("button", { name: /Next/ }).click();
  await tour.getByText(/पुष्टि नहीं हो सकी/).waitFor();
  assert.equal(await recovery.getByRole("link").count(), 0);
  assert.equal(
    await recovery.getByText(copper[1].answer, { exact: true }).count(),
    0,
  );
  await page.setViewportSize({ width: 360, height: 800 });
  assert.ok(
    await dashboard.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
  );
  // A malformed refresh must retire the last report and leave a working retry.
  await page.route("**" + path, route => route.fulfill({
    json: mockApiReply(route, { ...sample, recent: [null] }),
  }), { times: 1 });
  await dashboard.getByRole("button", { name: "Refresh now" }).click();
  await dashboard.getByText(/Could not refresh the report/).waitFor();
  assert.equal(await diagnostics.count(), 0);
  await dashboard.getByRole("button", { name: "Refresh now" }).click();
  await recovery.getByText("Still unavailable").waitFor();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Staff ID").waitFor();
  assert.equal(await dashboard.count(), 0);
  console.log(
    "PASS staff-only source monitoring, three outages, live recheck, persistent failure, Hindi answers, pause and sign-out",
  );
} finally {
  await browser.close();
}
