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
const party = "School-A";
const bill = (reference) => ({
  id: randomUUID(),
  reference,
  version: 2,
  debtor: party,
  channel: "SCHOOL",
  outstanding: "15000",
  confirmed_by: "controller",
  quantity: 1,
  authority: "NONE",
  proof: "PROOF",
  invoice: "15000",
  cost: "5100",
  custody: "0",
  remitted: "0",
  offset_amount: "0",
  due_date: "2030-02-01",
  overdue_days: 0,
  lines: [{ skuId: "BK1", quantity: 1, unitPaise: 15000, costPaise: 5100 }],
});
const outside = bill("PAST-65");
const current = bill("NEWEST");
const pending = (reference) => ({
  id: randomUUID(),
  kind: "BANK",
  amount: "500",
  creator: "admin",
  reference,
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(18000);
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const heading = (ref) =>
    page.getByRole("heading", { name: party + " · " + ref, exact: true });
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill("admin");
  await page.getByLabel("Password").fill(users.admin);
  await btn("Sign in").click();
  await btn("Trade").waitFor();
  const statuses = await page.evaluate(async () => {
    const read = async (path) =>
      (
        await fetch("/api/v1/" + path, {
          headers: { "X-Request-ID": crypto.randomUUID() },
          cache: "no-store",
        })
      ).status;
    return Promise.all(
      [
        "trade?page=0",
        "customer-settlements?party=A&party=B",
        "trade?scope=overdue&page=2",
        "customer-settlements?party=School-A",
      ].map(read),
    );
  });
  assert.deepEqual(statuses, [422, 422, 200, 200]);
  let fail = false;
  const reads = [],
    writes = [];
  await page.route(
    /\/api\/v1\/(trade|customer-settlements)(\?.*)?$/,
    (route) => {
      if (route.request().method() !== "GET") {
        writes.push(route.request().url());
        return route.abort();
      }
      const url = new URL(route.request().url()),
        params = Object.fromEntries(url.searchParams);
      if (url.pathname.endsWith("/customer-settlements")) {
        return route.fulfill({
          json: mockApiReply(route, {
            parties: [party],
            items: [],
            invoices: params.party === party ? [outside, current] : [],
          }),
        });
      }
      reads.push(params);
      if (fail)
        return route.fulfill({
          status: 503,
          json: mockApiReply(route, { code: "TEST_FAILURE", message: "Trade read unavailable" }),
        });
      return route.fulfill({
        json: mockApiReply(route, {
          accounts: [
            { debtor: party, postedPaise: "975000", overduePaise: "540000" },
          ],
          items: params.q
            ? [bill("MATCH")]
            : params.page === "2"
              ? [bill("OLDER")]
              : [current],
          pending: [
            pending(params.pendingPage === "2" ? "RECEIPT-32" : "RECEIPT-1"),
          ],
          hasMore: params.page === "1" && !params.q,
          pendingMore: params.pendingPage === "1",
        }),
      });
    },
  );
  await btn("Trade").click();
  await heading("NEWEST").waitFor();
  await page
    .getByRole("combobox", { name: "Credit account", exact: true })
    .selectOption(party);
  const totals = page.getByText(/Posted debt.*9,750.*Overdue.*5,400/);
  await totals.waitFor();
  await btn("Next trade invoices").click();
  await heading("OLDER").waitFor();
  await totals.waitFor();
  await btn("Next pending collections").click();
  await page.getByText("RECEIPT-32", { exact: true }).waitFor();
  await heading("OLDER").waitFor();
  assert.equal(reads.at(-1).page, "2");
  await page.getByLabel("Search trade invoices").fill("Reader%_");
  await page
    .getByRole("combobox", { name: "Invoice status", exact: true })
    .selectOption("overdue");
  assert.equal(await heading("OLDER").count(), 0);
  await btn("Find invoices").click();
  await heading("MATCH").waitFor();
  assert.deepEqual(reads.at(-1), {
    account: party,
    q: "Reader%_",
    scope: "overdue",
    page: "1",
    pendingPage: "2",
  });
  await totals.waitFor();
  await page
    .getByText("Customer receipts and credit notes", { exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Settlement account", exact: true })
    .selectOption(party);
  const line = page.getByLabel(/Apply to PAST-65/);
  await line.fill("50");
  await page.getByLabel("Amount received (INR)").fill("50");
  fail = true;
  await btn("Clear invoice filters").click();
  await page.getByText(/Refresh Trade to reload/).waitFor();
  assert.equal(await heading("MATCH").count(), 0);
  assert.equal(await page.getByText("RECEIPT-32", { exact: true }).count(), 0);
  fail = false;
  await btn("Find invoices").click();
  await heading("NEWEST").waitFor();
  await totals.waitFor();
  assert.equal(await line.inputValue(), "50");
  assert.deepEqual(writes, []);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  console.log(
    "PASS 390px Trade full balances, separate collection and invoice pages, off-page allocation, stale refresh and draft preservation",
  );
} finally {
  await browser.close();
}
