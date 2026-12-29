import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { chromium } from "playwright-core";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
const db = new pg.Client(target().config);
await db.connect();
const count = async () => (await db.query(
  "select count(*)::int n from school_quotation_copies",
)).rows[0].n;

// Create two pages using only the disposable school's published data.
async function fixtures() {
  const active = (await db.query(
    "select count(*)::int n from published_recipes where event='A'",
  )).rows[0].n;
  for (let i = active; i < 10; i++) {
    await db.query(
      "insert into recipes(id,event,detail) select $1,event,detail || jsonb_build_object('recipeId',$1::text) from recipes where id='A-5-Hindi'",
      ["verify-" + randomUUID()],
    );
  }
  const initial = await count();
  if (initial >= 10) return;
  const { token } = await call("login", { base, body: { userId: "admin", password: users.admin } });
  try {
    for (let i = initial; i < 10; i++) {
      const terms = {
        source: {
          kind: "lists", school: "A",
          lines: [{ recipeId: "A-5-Hindi", sets: 10 + i, includeOptional: true }],
        },
        basis: "books", commissionBps: 1000, compareBps: 1500,
        targetBps: 1000, perSetPaise: 0, fixedPaise: 0, capPaise: null, discountBps: 0,
      };
      const r = await call("simulateQuotation", { base, token, body: terms });
      const expected = {
        previewDigest: r.previewDigest,
        salesPaise: r.salesPaise, eligiblePaise: r.eligiblePaise, grossPaise: r.grossPaise,
        netPaise: r.proposed.netPaise, commissionPaise: r.proposed.commissionPaise,
        prices: r.lines.map((l) => l.pricePaise),
      };
      await call("saveSchoolQuotation", { base, token, body: { terms, expected } });
    }
  } finally {
    await call("logout", { base, token, body: {} });
  }
}

let browser;
try {
  await fixtures();
  const before = await count();
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  page.setDefaultTimeout(25000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const history = "**/api/v1/admin/school-quotations";
  const lists = "**/api/v1/admin/bookshop/lists?*";
  const problems = [];
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill("admin");
  await page.getByLabel("Password").fill(users.admin);
  await button("Sign in").click();
  await page.route(history, (route) => route.abort(), { times: 1 });
  await page.route(lists, (route) => route.abort(), { times: 1 });
  await button("Quotation simulator").click();
  await button("Retry history").click();
  await button(/View saved/).waitFor();
  const sets = page.getByLabel("Expected sets", { exact: true });
  const list = page.getByRole("combobox", { name: "Booklist 1", exact: true });
  const rate = page.getByLabel("Proposed rate (%)", { exact: true });
  await button("Retry lists").click();
  await sets.fill("115");
  await rate.fill("15");
  const selected = await list.inputValue();
  const pages = [];
  await page.route(lists, async (route) => {
    const n = new URL(route.request().url()).searchParams.get("page");
    pages.push(n);
    if (pages.length === 1) return route.abort();
    return route.continue();
  });
  await button("Load more lists").click();
  await page.getByText(/Cannot load this school's lists/).waitFor();
  const [loaded] = await Promise.all([
    page.waitForResponse(lists),
    button(/Load more lists|Retry lists/).click(),
  ]);
  await loaded.finished();
  await page.getByText("Reading published lists…").waitFor({ state: "hidden" });
  if (pages.join(",") !== "2,2") problems.push("Requested pages " + pages.join(","));
  if (await page.getByText(/Cannot load this school's lists/).isVisible())
    problems.push("The successful retry left an error on screen");
  const labels = await list.locator("option").allTextContents();
  if (labels.length < 10) problems.push("Booklists missing after a failed page");
  if (new Set(labels).size !== labels.length) problems.push("Ambiguous class options");
  assert.equal(await list.inputValue(), selected);
  assert.equal(await sets.inputValue(), "115");
  assert.equal(await rate.inputValue(), "15");

  const saves = [];
  await page.route(history + "/save", async (route) => {
    const response = await route.fetch();
    assert.ok(response.ok());
    saves.push({
      key: route.request().headers()["idempotency-key"],
      id: (await response.json()).id,
    });
    if (saves.length === 1) return route.abort();
    await route.fulfill({ response });
  });
  await button("Save quotation").click();
  await page.getByText(/Save could not be confirmed/).waitFor();
  assert.equal(saves.length, 1);
  await sets.fill("114");
  await page.getByText("Profit calculation · 114 sets", { exact: true }).waitFor();
  assert.equal(await button("Save quotation").isVisible(), true);
  assert.equal(await button("Retry save").count(), 0);
  await sets.fill("115");
  await page.getByText("Profit calculation · 115 sets", { exact: true }).waitFor();
  assert.equal(await button("Retry save").isVisible(), true);
  assert.equal(await page.getByText(/Save could not be confirmed/).isVisible(), true);
  await button("Retry save").click();
  await button("Back to simulator").waitFor();
  assert.equal(saves.length, 2);
  if (!saves[0].key || saves[0].key !== saves[1].key || saves[0].id !== saves[1].id)
    problems.push("A recreated draft lost the pending command");
  if (await count() !== before + 1) problems.push("One save created two copies");

  await page.reload();
  await button("Quotation simulator").click();
  await button(/View saved/).click();
  const references = page.locator(".offerRecord .offerRef");
  const first = await references.allTextContents();
  assert.equal(first.length, 10);
  const older = button("Load older quotations");
  await page.route(history + "?before=*", (route) => route.abort(), { times: 1 });
  await older.click();
  await page.getByText(/Try loading older quotations again/).waitFor();
  assert.deepEqual(await references.allTextContents(), first);
  await older.click();
  await references.nth(10).waitFor();
  const complete = await references.allTextContents();
  assert.deepEqual(complete.slice(0, 10), first);
  assert.equal(new Set(complete).size, complete.length);
  assert.equal(await page.getByText(/Could not load saved quotations/).count(), 0);
  assert.doesNotMatch(await page.locator(".qs").innerText(), /gross profit|net profit|cost per set|margin/i);
  assert.equal(await page.locator(".qs").evaluate((e) => e.scrollWidth <= e.clientWidth + 1), true);
  assert.deepEqual(problems, []);
  console.log("PASS interrupted quotation save, resumed booklist page and older archive records");
} finally {
  await browser?.close();
  await db.end();
}
