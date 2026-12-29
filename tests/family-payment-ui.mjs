import { mockApiReply } from "./mock-api-reply.mjs";
import { chromium } from "playwright-core";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(18000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const me = {
    role: "CASHIER",
    userId: "school",
    locations: ["A"],
    deviceId: "QA",
    activeShiftId: randomUUID(),
    permissions: [],
  };
  const id = randomUUID(),
    receiptId = randomUUID(),
    caseId = randomUUID();
  const recipient = "f1a2b3c4d5e6";
  const base = {
    id,
    state: "APPROVED",
    eventId: "A",
    version: 6,
    classLabel: "5",
    cashDue: true,
    totalPaise: 70000,
    action: "CASH",
    remainingSeconds: 800,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 800000).toISOString(),
    items: [{ quantity: 1, title: "Maths", skuId: "M", pricePaise: 70000 }],
  };
  const paid = {
    ...base,
    cashDue: false,
    state: "FUNDED",
    receiptId,
    version: 7,
    changePaise: 30000,
  };
  const authorized = {
    ...paid,
    version: 10,
    refundCodeReady: true,
    exception: {
      state: "AUTHORIZED",
      reason: "Uncollected set",
      id: caseId,
      amountPaise: 70000,
    },
  };
  const refunded = {
    ...paid,
    version: 11,
    state: "REFUNDED",
    refundHistory: [{ id: caseId, amountPaise: 70000 }],
  };
  const nextOrder = { ...base, id: randomUUID() };
  const writes = [],
    checks = [];
  let historyReads = 0,
    held = false,
    failRead = false;
  await page.route("**/api/v1/**", (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.split("/api/v1/")[1];
    if (path === "me") return route.fulfill({ json: mockApiReply(route, me) });
    if (path === "events/A/orders") {
      if (failRead) return route.abort();
      const items = held
        ? [{ ...nextOrder, action: "WAIT", accessHold: true }]
        : writes.length === 0
          ? [base]
          : writes.length === 1
            ? [authorized]
            : [nextOrder];
      return route.fulfill({
        json: mockApiReply(route, {
          items,
          ready: items.length,
          matched: items.length,
          grades: ["5"],
          nextCursor: null,
          serverTime: new Date().toISOString(),
        }),
      });
    }
    if (req.method() === "POST") {
      writes.push({
        path,
        version: req.headers()["if-match"],
        key: req.headers()["idempotency-key"],
        body: req.postDataJSON(),
      });
      return route.abort();
    }
    if (path.startsWith("commands/")) {
      checks.push(path.slice("commands/".length));
      if (checks.length === 1)
        return route.fulfill({ json: mockApiReply(route, { state: "NOT_SEEN" }) });
      return route.fulfill({
        json: mockApiReply(route, {
          state: "SUCCEEDED",
          result:
            checks.length === 2
              ? { ...paid, id: randomUUID() }
              : writes.length === 1
                ? paid
                : refunded,
        }),
      });
    }
    if (path === "orders/cash-history/" + id) {
      historyReads++;
      return route.fulfill({
        json: mockApiReply(route, {
          orderId: id,
          receiptId,
          location: "A",
          state: "REFUNDED",
          cashier: me.userId,
          amountPaise: 70000,
          tenderPaise: 100000,
          changePaise: 30000,
          refundedPaise: 70000,
          cases: [
            {
              id: historyReads === 1 ? randomUUID() : caseId,
              state: "POSTED",
              amountPaise: 70000,
              recipientChecked: true,
              reference: "SLIP-58",
              paid: new Date().toISOString(),
              cashier: me.userId,
            },
          ],
        }),
      });
    }
    return route.fulfill({ json: mockApiReply(route, { items: [] }) });
  });
  await page.goto("http://127.0.0.1:4101");
  await button("Orders").click();
  const cash = button("Confirm cash"),
    check = button("Check family payment status");
  const finish = button("Finish payment check");
  await cash.waitFor();
  await page.locator('input[name="paid"]').fill("1000");
  await cash.click();
  await check.waitFor({ timeout: 8000 });
  assert.equal(writes.length, 1);
  assert.ok(writes[0].key);
  assert.equal(writes[0].path, "orders/" + id + "/cash");
  assert.deepEqual(writes[0].body, { amountPaise: 100000 });
  assert.equal(writes[0].version, "6");
  assert.equal(await cash.count(), 0);
  await button("Close shift").click();
  assert.equal(await button("Submit count and close").count(), 0);
  await button("Orders").click();
  await check.click();
  await page.getByText(/No payment record yet/).waitFor();
  assert.equal(await cash.count(), 0);
  await check.click();
  await page.getByText(/Cannot match this payment/).waitFor();
  assert.equal(await finish.count(), 0);
  await check.click();
  await page.getByText(/Change ₹300.00/).waitFor();
  assert.equal(
    await page
      .getByRole("link", { name: "Print verified cash receipt" })
      .getAttribute("href"),
    "/api/v1/orders/cash-receipt/" + id,
  );
  assert.deepEqual(checks, Array(3).fill(writes[0].key));
  await finish.click();
  const proof = page.getByLabel("Guest refund code");
  const reference = page.getByLabel("Disbursement reference");
  const verified = page.getByLabel("Receipt and recipient verified");
  await proof.fill(recipient);
  await reference.fill("SLIP-57");
  await verified.check();
  await reference.fill("SLIP-58");
  assert.equal(await verified.isChecked(), false);
  await verified.check();
  await proof.fill("0123456789ab");
  assert.equal(await verified.isChecked(), false);
  await proof.fill(recipient);
  await verified.check();
  await button("Record cash refund ₹700.00").click();
  await check.waitFor();
  assert.equal(writes.length, 2);
  assert.equal(writes[1].path, "orders/" + id + "/refund-payment");
  assert.equal(writes[1].version, "10");
  assert.notEqual(writes[1].key, writes[0].key);
  assert.equal(writes[1].body.recipientCode, recipient);
  assert.equal(writes[1].body.reference, "SLIP-58");
  assert.equal(await proof.count(), 0);
  await check.click();
  await page.getByText(/Cannot match this refund/).waitFor();
  assert.equal(await finish.count(), 0);
  await check.click();
  await page.getByText(/Refund recorded.*₹700.00.*SLIP-58/).waitFor();
  assert.deepEqual(checks.slice(-2), [writes[1].key, writes[1].key]);
  assert.equal(historyReads, 2);
  assert.equal(writes.length, 2);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const storage = await page.evaluate(() =>
    JSON.stringify([localStorage, sessionStorage]),
  );
  for (const secret of [recipient, writes[0].key, writes[1].key, "SLIP-58"])
    assert.equal(storage.includes(secret), false);
  held = true;
  await finish.click();
  await page.getByText(/Pickup paused for guest access verification/).waitFor();
  assert.equal(await cash.count(), 0);
  held = false;
  await button("Refresh queue").click();
  await cash.waitFor();
  failRead = true;
  await button("Refresh queue").click();
  await page.getByText(/Last update failed/).waitFor();
  assert.equal(await cash.count(), 0);
  assert.equal(writes.length, 2);
  console.log(
    "PASS dropped family cash and refund responses, exact status checks, retained receipt change and no extra payment",
  );
} finally {
  await browser.close();
}
