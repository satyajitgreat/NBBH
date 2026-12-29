import { mockApiReply } from "./mock-api-reply.mjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const me = {
    userId: "counter",
    role: "CASHIER",
    locations: ["A"],
    deviceId: "synthetic",
    activeShiftId: randomUUID(),
    permissions: [],
  };
  const row = () => ({
    id: randomUUID(),
    invoice: randomUUID(),
    sku: "BK1",
    replacement: "BK2",
    qty: 1,
    differencePaise: 40000,
    replacementPaise: 50000,
    refundPaise: 10000,
    approved: true,
    version: 2,
    expires: new Date(Date.now() + 240000).toISOString(),
  });
  const rows = [
    row(),
    row(),
    {
      ...row(),
      differencePaise: -40000,
      replacementPaise: 10000,
      refundPaise: 50000,
    },
  ];
  let failRead = false;
  let serverTime;
  const payout = {
    invoiceId: randomUUID(),
    receiptId: randomUUID(),
    payoutReference: "PAYOUT-46",
  };
  const posts = [];
  const issued = {
    invoiceId: randomUUID(),
    receiptId: randomUUID(),
    changePaise: 10000,
    cashReceivedPaise: 50000,
  };
  page.on("dialog", (d) => d.accept());
  await page.route("**/api/v1/**", (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.split("/api/v1/")[1];
    if (path === "me") return route.fulfill({ json: mockApiReply(route, me) });
    if (path === "returns/exchanges" && failRead) {
      failRead = false;
      return route.abort();
    }
    if (path === "returns/exchanges")
      return route.fulfill({ json: mockApiReply(route, { items: rows, serverTime }) });
    if (req.method() === "POST") {
      posts.push({
        path,
        key: req.headers()["idempotency-key"],
        version: req.headers()["if-match"],
        body: req.postDataJSON(),
      });
      const match = rows.find(
        (x) => path === "returns/exchanges/" + x.id + "/complete",
      );
      if (!match)
        return route.fulfill({
          status: 422,
          json: mockApiReply(route, { code: "UNEXPECTED_WRITE" }),
        });
      if (match === rows[1]) {
        // A stock check refused the handover. The operator must recheck the
        // record, even if the first read fails as well.
        failRead = true;
        return route.fulfill({ status: 409, json: mockApiReply(route, { code: "STOCK_CONFLICT" }) });
      }
      const isPayout = match === rows[2];
      const result = isPayout ? payout : issued;
      Object.assign(match, {
        replacementInvoice: result.invoiceId,
        replacementReceipt: result.receiptId,
        changePaise: result.changePaise,
        cashReceivedPaise: result.cashReceivedPaise,
        payoutReference: result.payoutReference,
      });
      if (!isPayout && posts.length === 1) return route.abort();
      if (!isPayout) failRead = true;
      return route.fulfill({ json: mockApiReply(route, result) });
    }
    return route.fulfill({ json: mockApiReply(route, { items: [] }) });
  });
  await page.goto("http://127.0.0.1:4101");
  await button("Return").click();
  await button("Refresh exchanges").click();
  const tender = page.getByLabel(/Exchange cash received in rupees/);
  const payoutInput = page.getByLabel("Exchange payout reference");
  const earlier = page
    .locator("section.box")
    .filter({
      has: page.getByText("Original " + rows[0].invoice, { exact: false }),
    })
    .last();
  const cash = button("Complete exchange");
  const refresh = button("Refresh exchanges");
  assert.equal(
    await page.locator("form").filter({ has: tender }).count(),
    0,
    "Handover must be independent of return intake",
  );
  await tender.first().fill("399.99");
  assert.ok(await cash.first().isDisabled());
  await tender.first().fill("500");
  await tender.nth(1).fill("600");
  await payoutInput.fill("cash/reference");
  assert.ok(await cash.last().isDisabled());
  await payoutInput.fill("PAYOUT-46");
  await page.locator("input[name=invoiceId]").fill(rows[1].invoice);
  await cash.first().click();
  const retry = button("Retry exchange action");
  await retry.waitFor();
  assert.equal(posts.length, 1);
  assert.ok(await cash.first().isDisabled());
  assert.ok(await refresh.isDisabled());
  assert.ok(await payoutInput.isDisabled());
  assert.equal(
    await page
      .getByText(/Do not collect or pay cash or hand over books again/)
      .count(),
    1,
  );
  assert.doesNotMatch(await earlier.innerText(), /Collect ₹|Return ₹/);
  await retry.click();
  await page.getByText(/Exchange action saved/).waitFor();
  assert.ok(posts[0].key);
  assert.equal(posts[0].version, "2");
  assert.deepEqual(posts, [posts[0], posts[0]]);
  assert.deepEqual(posts[0].body, {
    verified: true,
    cashReceivedPaise: 50000,
    differencePaise: 40000,
  });
  assert.equal(await retry.count(), 0);
  assert.match(await earlier.innerText(), /Collected ₹400.00/);
  assert.match(await earlier.innerText(), /Change ₹100.00/);
  assert.ok(await cash.first().isDisabled());
  await refresh.click();
  await page.getByText(/Exchange action saved/).waitFor({ state: "hidden" });
  await page
    .getByRole("link", { name: "Reprint receipt", exact: true })
    .waitFor();
  assert.equal(
    await tender.inputValue(),
    "600",
    "A confirmed exchange must preserve cash counted for another customer",
  );
  assert.equal(await payoutInput.inputValue(), "PAYOUT-46");
  assert.equal(posts.length, 2, "Reloading records must not replay the sale");
  assert.equal(
    await page.locator("input[name=invoiceId]").inputValue(),
    rows[1].invoice,
  );
  await cash.last().click();
  await page.getByText(/Paid back ₹400.00/).waitFor();
  assert.equal(posts.length, 3);
  assert.deepEqual(posts[2].body, {
    verified: true,
    payoutReference: "PAYOUT-46",
    differencePaise: -40000,
  });
  assert.notEqual(posts[2].key, posts[0].key);
  assert.equal(await tender.inputValue(), "600");
  await cash.click();
  await page
    .getByText(/Refresh exchanges and check the original receipt/)
    .waitFor();
  assert.equal(await retry.count(), 0);
  assert.ok(await cash.isDisabled());
  await refresh.click();
  await page
    .getByText(/Refresh exchanges and check the original receipt/)
    .waitFor({ state: "hidden" });
  assert.ok(await cash.isEnabled());
  assert.equal(await tender.inputValue(), "600");
  assert.equal(posts.length, 4);
  // An ordinary refresh failure must not re-enable previous cash instructions.
  failRead = true;
  await refresh.click();
  await page
    .getByText(/Refresh exchanges and check the original receipt/)
    .waitFor({ timeout: 5000 });
  assert.ok(await cash.isDisabled());
  assert.equal(await page.getByText(/Collect ₹400/).count(), 0);
  await refresh.click();
  await page
    .getByText(/Refresh exchanges and check the original receipt/)
    .waitFor({ state: "hidden" });
  assert.equal(await tender.inputValue(), "600");
  assert.ok(await cash.isEnabled());
  // A previously counted amount is not proof of a payout on a revised quote.
  Object.assign(rows[1], {differencePaise:-40000, replacementPaise:10000, refundPaise:50000});
  await refresh.click();
  await payoutInput.waitFor();
  assert.equal(await payoutInput.inputValue(), "");
  assert.ok(await cash.isDisabled());
  await payoutInput.fill("600");
  Object.assign(rows[1], {differencePaise:40000, replacementPaise:50000, refundPaise:10000});
  await refresh.click();
  await tender.waitFor();
  assert.equal(await tender.inputValue(), "");
  assert.ok(await cash.isDisabled());
  await tender.fill("600");
  // Simulate a slow phone clock. The server says only 2 seconds remain.
  serverTime = new Date(Date.parse(rows[1].expires) - 2000).toISOString();
  await refresh.click();
  await page.getByText(/Exchange quote expired/).waitFor({ timeout: 8500 });
  assert.equal(await cash.count(), 0);
  assert.equal(await page.getByText(/Collect ₹400/).count(), 0);
  assert.equal(
    await page
      .getByRole("link", { name: "Reprint receipt", exact: true })
      .count(),
    2,
  );
  assert.equal(posts.length, 4);
  // If a quote expires while the confirmation is open, no new POST is safe.
  rows[1].expires = new Date(Date.parse(serverTime) + 4000).toISOString();
  await refresh.click();
  await cash.waitFor();
  assert.equal(await tender.inputValue(), "");
  await tender.fill("600");
  page.removeAllListeners("dialog");
  page.once("dialog", async (dialog) => {
    await new Promise((resolve) => setTimeout(resolve, 4250));
    await dialog.accept();
  });
  await cash.click({ timeout: 12000 });
  await page.getByText(/Exchange quote expired/).waitFor();
  assert.equal(posts.length, 4);
  rows[1].expires = new Date(Date.parse(serverTime) + 60000).toISOString();
  rows[1].differencePaise = 0;
  await refresh.click();
  await page.getByText(/Inconsistent exchange amounts/).waitFor();
  assert.equal(await cash.count(), 0);
  assert.equal(posts.length, 4);
  const storage = await page.evaluate(() =>
    JSON.stringify([localStorage, sessionStorage]),
  );
  assert.equal(storage.includes("PAYOUT-46"), false);
  assert.equal(storage.includes(posts[0].key), false);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  console.log(
    "PASS exchange drafts, recovery, rejection, replacement receipt and payout proof stay separate",
  );
} finally {
  await browser.close();
}
