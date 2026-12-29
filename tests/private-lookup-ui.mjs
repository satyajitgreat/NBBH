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
  page.setDefaultTimeout(15000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const me = {
    role: "CASHIER",
    userId: "school",
    locations: ["A"],
    deviceId: "QA",
    activeShiftId: randomUUID(),
    permissions: [],
  };
  const orderId = randomUUID(),
    receiptId = randomUUID(),
    invoiceId = randomUUID();
  const then = new Date().toISOString();
  const invoice = {
    invoiceId,
    receiptId,
    totalPaise: 40000,
    invoiceNumber: "00198",
    paymentStatus: "PAID",
    fulfilmentStatus: "SEE_ORDER",
    pendingPaise: 20000,
    refundPaise: 0,
    postedAt: then,
  };
  const delayed = Promise.withResolvers();
  const writes = [];
  await page.route("**/api/v1/**", (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.split("/api/v1/")[1];
    if (req.method() !== "GET") writes.push(path);
    if (path === "me") return route.fulfill({ json: mockApiReply(route, me) });
    if (path === "invoices/" + invoiceId) return delayed.resolve(route);
    if (path === "inventory/availability")
      return route.fulfill({
        json: mockApiReply(route, { available: 3, committed: 1, usable: 4, asOf: then }),
      });
    if (path === "sales/intents/" + orderId + "/recovery")
      return route.fulfill({ json: mockApiReply(route, invoice) });
    if (path === "orders/cash-history/" + receiptId)
      return route.fulfill({
        json: mockApiReply(route, {
          location: "A",
          state: "FUNDED",
          at: then,
          orderId,
          receiptId,
          cashier: me.userId,
          amountPaise: 40000,
          tenderPaise: 70000,
          changePaise: 30000,
          refundedPaise: 0,
          cases: [],
        }),
      });
    if (path === "events/A/orders")
      return route.fulfill({
        json: mockApiReply(route, { items: [], ready: 0, matched: 0, grades: [], nextCursor: null }),
      });
    return route.fulfill({ json: mockApiReply(route, { items: [] }) });
  });
  await page.goto("http://127.0.0.1:4101");
  const product = page.getByLabel("Find a product");
  await product.fill("UNFINISHED");
  const open = page.getByText("Check stock or find a receipt", { exact: true });
  const field = page.getByLabel("Lookup reference");
  const type = page
    .getByLabel("Search by", { exact: false })
    .filter({ has: page.locator("option[value=invoice]") });
  const reprint = page.getByRole("link", {
    name: "Reprint receipt",
    exact: true,
  });
  await open.click();
  await type.selectOption("invoice");
  await field.fill(invoiceId);
  await button("Look up").click();
  const waiting = await delayed.promise;
  await open.click();
  await field.waitFor({ state: "hidden" });
  await waiting.fulfill({ json: mockApiReply(waiting, invoice) }).catch(() => {});
  await open.click();
  await field.waitFor();
  assert.equal(
    await field.inputValue(),
    "",
    "Closing the receipt panel must clear the previous reference",
  );
  assert.equal(await reprint.count(), 0);
  await type.selectOption("stock");
  await field.fill("SKU-01");
  await button("Look up").click();
  await page.getByText(/3 free · 1 reserved · 4 usable/).waitFor();
  await type.selectOption("intent");
  await field.fill(orderId);
  await button("Look up").click();
  await page.getByText(/Pending ₹200.00 · Refunded ₹0.00/).waitFor();
  assert.equal(
    await reprint.getAttribute("href"),
    "/api/v1/receipts/" + receiptId + "/pdf",
  );
  await button("Orders").click();
  const history = page.getByText("Guest cash history", { exact: true });
  const guest = page.getByLabel("Guest order or receipt ID");
  await history.click();
  await guest.fill(receiptId);
  await button("Check guest cash").click();
  await page.getByText(/Change ₹300.00/).waitFor();
  await history.click();
  await guest.waitFor({ state: "hidden" });
  await history.click();
  await guest.waitFor();
  assert.equal(await guest.inputValue(), "");
  assert.equal(await page.getByText(/Change ₹300.00/).count(), 0);
  await button("Checkout").click();
  assert.equal(await product.inputValue(), "UNFINISHED");
  assert.equal(await reprint.count(), 0);
  await open.click();
  await field.waitFor();
  assert.equal(await field.inputValue(), "");
  assert.equal(await type.inputValue(), "stock");
  assert.deepEqual(writes, []);
  console.log(
    "PASS private receipt and guest lookups drop old fields and late replies without clearing checkout",
  );
} finally {
  await browser.close();
}
