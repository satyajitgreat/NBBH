import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { mockApiReply } from "./mock-api-reply.mjs";
import { copper } from "../packages/contracts/studySources.ts";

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
  const other = await login("manager");
  assert.equal(await nav(other).count(), 0);
  assert.equal((await other.request.get(staff + path)).status(), 403);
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
  const first = page.waitForResponse(staff + path);
  await nav(page).click();
  const response = await first;
  assert.equal(response.status(), 200);
  assert.match(response.headers()["cache-control"], /no-store/);
  assert.equal((await response.json()).state, "ready");
  await dashboard.getByText("Test trusted fallbacks").waitFor();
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
    drills: { single: scenario("CIAAW"), double: scenario("NIST") },
    cooldown: 30000,
    serverTime: at,
  };
  const show = (route) => route.fulfill({ json: mockApiReply(route, sample) });
  await page.route("**" + path, show);
  await page.route("**" + path + "/check", (route) => {
    assert.equal(route.request().method(), "POST");
    assert.deepEqual(route.request().postDataJSON(), {});
    return show(route);
  });
  await dashboard.getByRole("button", { name: "Run both checks" }).click();
  await dashboard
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
    assert.equal(await dashboard.getByText(text, { exact: true }).count(), 2);
  assert.equal(await dashboard.getByText("Simulated · 503").count(), 7);
  assert.equal(await dashboard.getByText("Live · 200").count(), 2);
  assert.deepEqual(
    await dashboard
      .getByRole("link")
      .evaluateAll((links) => links.map((a) => a.hostname)),
    ["ciaaw.org", "physics.nist.gov"],
  );
  await dashboard.getByRole("button", { name: "Pause updates" }).click();
  await dashboard.getByText(/Updates paused/).waitFor();
  await page.setViewportSize({ width: 360, height: 800 });
  assert.ok(
    await dashboard.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
  );
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Staff ID").waitFor();
  assert.equal(await dashboard.count(), 0);
  console.log(
    "PASS staff-only source monitoring, two outage scenarios, Hindi answers, pause and sign-out",
  );
} finally {
  await browser.close();
}
