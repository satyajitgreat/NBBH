import { mockApiReply } from "./mock-api-reply.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(16000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill("admin");
  await page.getByLabel("Password").fill(users.admin);
  await button("Sign in").click();
  await button("Trade").waitFor();
  const party = "SCHOOL-TEST";
  const invoices = Array.from({ length: 121 }, (_, i) => ({
    id: randomUUID(),
    debtor: party,
    reference: "A-" + String(i + 1).padStart(3, "0"),
    channel: "SCHOOL",
    version: 1,
    confirmed_by: "controller",
    stock_from: "A",
    outstanding: "15000",
    lines: [{ skuId: "BK1", quantity: 1, unitPaise: 15000 }],
  }));
  const eligible = invoices.map((bill, index) => ({
    invoiceId: bill.id,
    skuId: index === 120 ? "LAST-READER" : "BK1",
    units: 1,
    netPaise: 15000,
    deadline: null,
    policy: null,
    expired: false,
    allowException: false,
  }));
  const actionQueries = [], returnRequests = [];
  const receipt = {
    id: randomUUID(),
    number: 1,
    debtor: party,
    reference: "BANK-QA",
    version: 2,
    state: "POSTED",
    kind: "RECEIPT",
    proof: "PROOF-QA",
    maker: "controller",
    created: new Date().toISOString(),
    allocations: [],
    lines: [],
    amountPaise: 500,
    principalPaise: 500,
    remainingPaise: 0,
  };
  const writes = [],
    errors = [];
  let verified = false,
    broken = false;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      op = url.pathname.split("/api/v1/")[1];
    const ok = (json) => route.fulfill({ json: mockApiReply(route, json) });
    if (req.method() === "GET") {
      if (op === "trade")
        return ok({
          items: [],
          pending: [],
          accounts: [],
          hasMore: false,
          pendingMore: false,
        });
      if (op === "customer-actions") {
        const selected = url.searchParams.get("party");
        actionQueries.push(selected);
        return ok({ items: [], eligible: selected === party ? eligible : [] });
      }
      if (op === "customer-settlements") {
        if (broken)
          return route.fulfill({ status: 503, json: mockApiReply(route, { code: "TEST_FAILURE" }) });
        return ok({
          parties: [party],
          invoices: url.searchParams.get("party") === party ? invoices : [],
          items: [receipt],
        });
      }
      return route.continue();
    }
    if (op === "trade/" + invoices[120].id + "/returns") {
      returnRequests.push(req.postDataJSON());
      eligible[120].expired = true;
      return route.fulfill({
        status: 409,
        json: mockApiReply(route, { code: "RETURN_WINDOW_CLOSED" }),
      });
    }
    if (op === "sessions/verify") {
      verified = true;
      return ok({ verified: true });
    }
    if (op !== "customer-settlements/receipts") {
      errors.push(op);
      return route.abort();
    }
    writes.push({
      body: req.postDataJSON(),
      key: req.headers()["idempotency-key"],
    });
    if (writes.length === 1) return route.abort();
    if (!verified)
      return route.fulfill({
        status: 403,
        json: mockApiReply(route, { code: "FRESH_MFA_REQUIRED" }),
      });
    broken = true;
    return ok({ id: randomUUID(), version: 1 });
  });
  await button("Trade").click();
  await page
    .getByText("Customer receipts and credit notes", { exact: true })
    .click();
  const account = page.getByLabel("Settlement account");
  await account.selectOption(party);
  const first = page.getByLabel(/Apply to A-001/),
    last = page.getByLabel(/Apply to A-121/);
  const submit = button("Submit for settlement review"),
    refresh = button("Refresh customer balances");
  await first.waitFor();
  const returnDesk = page.getByText("Returns, refunds and reversals", { exact: true });
  await returnDesk.click();
  const originalBill = page.getByLabel("Original transaction");
  const findReturn = page.getByLabel("Find return invoice or SKU");
  assert.equal(await originalBill.locator("option").count(), 21);
  await button("Next return page").click();
  await originalBill.selectOption(invoices[20].id);
  await page.getByLabel("Received BK1").fill("1");
  await button("Previous return page").click();
  assert.equal(await originalBill.inputValue(), invoices[20].id);
  assert.equal(await originalBill.locator("option").count(), 22);
  await findReturn.fill("No such invoice");
  await page.getByText("No matching invoices.", { exact: true }).waitFor();
  await page.getByText("Still editing A-021.", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Received BK1").inputValue(), "1");
  await findReturn.fill("a-121");
  assert.equal(await originalBill.locator("option").count(), 3);
  await findReturn.fill("last-reader");
  await originalBill.selectOption(invoices[120].id);
  const received = page.getByLabel("Received LAST-READER");
  assert.equal(await received.inputValue(), "0");
  await received.fill("1");
  await findReturn.fill("a-001");
  eligible[120].netPaise = 14500;
  await refresh.click();
  await page.getByText(/recount the copies/).waitFor();
  assert.ok(await button("Submit customer action").isDisabled());
  assert.equal(await received.inputValue(), "1");
  await button("Review updated transaction").click();
  assert.equal(await received.inputValue(), "0");
  await page.getByText("1 matching invoice.", { exact: true }).waitFor();
  await received.fill("1");
  await page.getByLabel("Action reference", { exact: true }).fill("RET-121");
  await page.getByLabel("Supporting evidence ID").fill("SCHOOL-PROOF");
  await page.getByLabel("Action reason").fill("Returned copies");
  await button("Submit customer action").click();
  await page.getByText(/recount the copies/).waitFor();
  assert.ok(await button("Submit customer action").isDisabled());
  assert.equal(returnRequests.length, 1);
  assert.deepEqual(returnRequests[0].lines, [
    { skuId: "LAST-READER", quantity: 1, damaged: 0 },
  ]);
  await account.selectOption("");
  await page.getByText(/Select a settlement account to submit/).waitFor({ state: "attached" });
  await account.selectOption(party);
  await first.waitFor();
  await returnDesk.click();
  assert.equal(await originalBill.inputValue(), "");
  assert.equal(await findReturn.inputValue(), "");
  assert.ok(actionQueries.includes("") && actionQueries.includes(party));
  assert.ok(actionQueries.every((value) => value === "" || value === party));
  assert.equal(writes.length, 0);
  await returnDesk.click();
  console.log("PASS scoped return lookup, original pinned across pages, hidden changes blocked, account switch cleared draft");
  await first.fill("50");
  await page.getByLabel("Amount received (INR)").fill("300");
  await page.getByLabel("Bank transaction reference").fill("QA-BANK-001");
  await page.getByLabel("Settlement evidence ID").fill("QA-PROOF");
  await page.getByLabel("Internal settlement reason").fill("QA receipt");
  assert.equal(
    await page.getByLabel(/Apply to A-/).count(),
    20,
    "Bound the number of invoice inputs",
  );
  await button("Next allocation page").click();
  await page.getByLabel(/Apply to A-021/).fill("10");
  await button("Previous allocation page").click();
  assert.equal(await first.inputValue(), "50");
  const query = page.getByLabel("Find allocation invoice");
  await query.fill("a-121");
  await last.fill("151");
  await query.fill("001");
  assert.ok(await submit.isDisabled());
  await page.getByText(/Check allocation for A-121/).waitFor();
  await query.fill("121");
  await last.fill("100");
  await page.getByText(/Applying.*160.00.*Remaining.*140.00/).waitFor();
  await button("Show entered allocations").click();
  assert.equal(await page.getByLabel(/Apply to A-/).count(), 3);
  assert.equal(await last.inputValue(), "100");
  await button("Show all invoices").click();
  invoices[20].version++;
  invoices[20].outstanding = "200";
  await refresh.click();
  await page.getByText(/Invoice balances changed/).waitFor();
  assert.ok(await submit.isDisabled());
  await button("Clear changed allocations").click();
  await page.getByText(/Applying.*150.00.*Remaining.*150.00/).waitFor();
  assert.equal(
    await page.getByLabel("Settlement evidence ID").inputValue(),
    "QA-PROOF",
  );
  assert.equal(writes.length, 0);
  await submit.click();
  const retry = button("Retry settlement action");
  await retry.waitFor();
  assert.equal(writes.length, 1);
  assert.ok(await refresh.isDisabled());
  const [original] = writes;
  assert.ok(original.key);
  assert.deepEqual(original.body.allocations, [
    { invoiceId: invoices[0].id, amountPaise: 5000 },
    { invoiceId: invoices[120].id, amountPaise: 10000 },
  ]);
  assert.equal(original.body.amountPaise, 30000);
  await retry.click();
  await page
    .getByLabel("Fresh code for settlement verification")
    .fill("123456");
  await button("Verify and retry settlement").click();
  await page.getByText(/Settlement action saved/).waitFor();
  assert.deepEqual(writes, [original, original, original]);
  assert.equal(
    await page.locator('a[href*="/customer-settlements/"]').count(),
    0,
  );
  assert.ok(await submit.isDisabled());
  broken = false;
  await refresh.click();
  await page.locator('a[href*="/customer-settlements/"]').first().waitFor();
  assert.equal(writes.length, 3);
  // The API accepts at most 100 splits. No hidden line may silently drop
  // from the draft just because a different page or search is visible.
  await page.getByLabel("Amount received (INR)").fill("101");
  await page.getByLabel("Bank transaction reference").fill("QA-BANK-002");
  await page.getByLabel("Settlement evidence ID").fill("QA-PROOF-2");
  await page.getByLabel("Internal settlement reason").fill("QA maximum splits");
  for (let n = 1; n <= 101; n++) {
    if (n > 1 && n % 20 === 1) await button("Next allocation page").click();
    await page
      .getByLabel(new RegExp("Apply to A-" + String(n).padStart(3, "0")))
      .fill("1");
  }
  await query.fill("A-001");
  await page.getByText(/Allocate up to 100 lines/).waitFor();
  assert.ok(await submit.isDisabled());
  await first.fill("");
  await page.getByText(/Applying.*100.00.*Remaining.*1.00/).waitFor();
  assert.ok(await submit.isEnabled());
  assert.equal(writes.length, 3);
  assert.deepEqual(errors, []);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  console.log(
    "PASS 390 px, 121 invoices, full split totals, invalid and stale hidden amounts, unchanged evidence, verification, same key and read-only recovery",
  );
} finally {
  await browser.close();
}
