import { mockApiReply } from "./mock-api-reply.mjs";
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const response = (ref) => ({
  id: randomUUID(),
  version: 1,
  reference: ref,
  number: "QUOTE-" + ref,
  loc: "shop",
  maker: "admin",
  reason: "School terms",
  state: "SUBMITTED",
  expires: new Date(Date.now() + 86400000).toISOString(),
  credit: null,
  exception: null,
  customerOrder: null,
  invoiceId: null,
  bags: [],
  history: [],
  stockHolds: [],
  deliveries: [],
  reservedPaise: 0,
  detail: {
    debtor: "Test School",
    channel: "SCHOOL",
    authority: "NONE",
    invoice: 40000,
    cost: 20000,
    dueDate: "2032-05-01",
    lines: [{ skuId: "BK5", unitPaise: 10000, costPaise: 5000, quantity: 4 }],
  },
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(18000);
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const article = (ref) =>
    page.locator("article").filter({ hasText: "QUOTE-" + ref + " ·" });
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill("admin");
  await page.getByLabel("Password").fill(users.admin);
  await button(page, "Sign in").click();
  await button(page, "Trade").waitFor();
  const statuses = await page.evaluate(async () => {
    const read = async (path) => {
      const response = await fetch("/api/v1/" + path, {
        headers: { "X-Request-ID": crypto.randomUUID() },
        cache: "no-store",
      });
      return response.status;
    };
    return Promise.all(
      [
        "credit-quotes?before=0",
        "packing-requests?scope=invalid",
        "credit-quotes?q=Reader&scope=open",
        "packing-requests?before=9223372036854775807",
      ].map(read),
    );
  });
  assert.deepEqual(statuses, [422, 422, 200, 200]);
  const writes = [];
  const reads = [];
  const cursor = "9007199254741027";
  let fail = false;
  await page.route("**/api/v1/credit-quotes**", (route) => {
    if (route.request().method() !== "GET") {
      writes.push(route.request().url());
      return route.abort();
    }
    const params = Object.fromEntries(
      new URL(route.request().url()).searchParams,
    );
    reads.push(params);
    if (fail)
      return route.fulfill({
        status: 503,
        json: mockApiReply(route, { code: "QUEUE_TEST", message: "Read interrupted" }),
      });
    if (params.q)
      return route.fulfill({
        json: mockApiReply(route, { items: params.scope === "open" ? [response("MATCH")] : [] }),
      });
    if (params.before)
      return route.fulfill({ json: mockApiReply(route, { items: [response("OLDER")] }) });
    return route.fulfill({
      json: mockApiReply(route, { items: [response("LATEST")], nextBefore: cursor }),
    });
  });
  await button(page, "Trade").click();
  await page.getByText("Credit quotations", { exact: true }).click();
  await article("LATEST").waitFor();
  const form = page.getByRole("search", { name: "Filter credit quotations" });
  const next = button(page, "Next credit quotations");
  const prev = button(page, "Previous credit quotations");
  await next.click();
  await article("OLDER").waitFor();
  assert.equal(reads.at(-1).before, cursor);
  assert.ok(await next.isDisabled());
  await prev.click();
  await article("LATEST").waitFor();
  assert.equal(reads.at(-1).before, undefined);
  await next.click();
  await article("OLDER").waitFor();
  const query = page.getByLabel("Search credit quotations", { exact: true });
  await query.fill("Reader %_");
  await page
    .getByLabel("Active credit quotations only", { exact: true })
    .check();
  assert.equal(await article("OLDER").isVisible(), false);
  await button(form, "Apply filters").click();
  await article("MATCH").waitFor();
  assert.deepEqual(reads.at(-1), { q: "Reader %_", scope: "open" });
  assert.ok(await prev.isDisabled());
  fail = true;
  await button(page, "Refresh credit quotations").click();
  await page.getByText("Read interrupted", { exact: false }).first().waitFor();
  assert.equal(await article("MATCH").count(), 0);
  fail = false;
  await button(page, "Refresh credit quotations").click();
  await article("MATCH").waitFor();
  await button(form, "Clear filters").click();
  await article("LATEST").waitFor();
  assert.equal(await query.inputValue(), "");
  assert.equal(await prev.isDisabled(), true);
  assert.deepEqual(writes, []);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  console.log(
    "PASS 390px work queue long cursor, back, scoped literal search, stale suppression, refresh and filter reset",
  );
} finally {
  await browser.close();
}
