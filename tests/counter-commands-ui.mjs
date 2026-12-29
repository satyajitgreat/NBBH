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
const button = (page, name) => page.getByRole("button", { name, exact: true });
const invoiceId = randomUUID(),
  receiptId = randomUUID(),
  id = randomUUID();
const pending = {
  id,
  invoice: invoiceId,
  receipt: receiptId,
  sku: "BK1",
  qty: 1,
  uid: "cashier",
  reason: "Wrong edition",
  amount: "19000",
  version: 1,
  originalCardPaise: 0,
  expires: new Date(Date.now() + 300000).toISOString(),
  payment_shift: randomUUID(),
  refund_shift: randomUUID(),
};
async function open(role, view, body, path, success) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(16000);
  const me = {
    userId: role.toLowerCase(),
    role,
    locations: ["A"],
    deviceId: "QA",
    activeShiftId: randomUUID(),
    permissions: [],
  };
  const attempts = [];
  const caseRow =
    success.state === "AUTHORIZED"
      ? {
          ...pending,
          originalCardPaise: 19000,
          late: true,
          policy: "DEMO",
          deadline: "2026-01-01",
          replacement: "BK2",
          replacementPaise: 9000,
          differencePaise: -10000,
        }
      : pending;
  let reloadFailed = false;
  page.on("dialog", (d) =>
    d.accept(
      d.type() === "prompt"
        ? d.message().includes("exception reference")
          ? "CHECK-EXCEPTION"
          : "Checked in person"
        : "",
    ),
  );
  await page.route("**/api/v1/**", (route) => {
    const req = route.request();
    const target = new URL(req.url()).pathname.split("/api/v1/")[1];
    if (target === "me") return route.fulfill({ json: mockApiReply(route, me) });
    if (target === "approvals" && attempts.length === 2 && !reloadFailed) {
      reloadFailed = true;
      return route.abort();
    }
    if (target === "approvals")
      return route.fulfill({
        json: mockApiReply(route, { items: attempts.length ? [] : [caseRow] }),
      });
    if (target === "returns/eligibility") {
      assert.deepEqual(req.postDataJSON(), { invoiceId, receiptId });
      return route.fulfill({
        json: mockApiReply(route, {
          invoiceId,
          postedAt: new Date().toISOString(),
          originalCashier: true,
          window: null,
          originalCardPaise: 0,
          items: [
            {
              skuId: "BK1",
              issued: 2,
              returned: 0,
              pending: false,
              remainingPaise: 38000,
            },
          ],
        }),
      });
    }
    if (req.method() === "POST") {
      attempts.push({
        path: target,
        key: req.headers()["idempotency-key"],
        body: req.postDataJSON(),
        version: req.headers()["if-match"],
      });
      if (attempts.length === 1) return route.abort();
      return route.fulfill({ json: mockApiReply(route, success) });
    }
    // Only approvals are under test. Keep the initial finance dashboard
    // unloaded instead of returning an invalid report to its renderer.
    if (role === "ADMIN")
      return route.fulfill({
        status: 503,
        json: mockApiReply(route, { code: "TEST_REPORT_UNAVAILABLE" }),
      });
    return route.fulfill({ json: mockApiReply(route, { items: [] }) });
  });
  await page.goto("http://127.0.0.1:4101");
  await button(page, view).click();
  if (view === "Approvals") {
    const approve = button(
      page,
      success.state === "DECLINED"
        ? "Decline return"
        : success.state === "AUTHORIZED"
          ? "Authorize exchange"
          : "Approve return",
    );
    await approve.click();
    const retry = button(page, "Retry approval action");
    await retry.waitFor();
    assert.ok(await approve.isDisabled());
    await retry.click();
    await page.getByText(/Approval action saved/).waitFor();
    assert.ok(await approve.isDisabled());
    await button(page, "Refresh").click();
    await approve.waitFor({ state: "detached" });
    assert.equal(attempts[0].version, "1");
  } else {
    const input = (name) => page.locator('input[name="' + name + '"]');
    for (const [key, value] of Object.entries(body))
      await input(key).fill(String(value));
    if (view === "Return") {
      await input("skuId").fill("");
      await input("quantity").fill("2");
      await button(page, "Check receipt and eligible items").click();
      await button(page, "Select BK1").click();
      assert.equal(await input("quantity").inputValue(), "1");
      assert.equal(await input("skuId").inputValue(), "BK1");
      await input("receiptId").fill(randomUUID());
      assert.equal(await button(page, "Select BK1").count(), 0);
      await input("receiptId").fill(receiptId);
    }
    const submit = button(
      page,
      view === "Return" ? "Request approval" : "Confirm " + view.toLowerCase(),
    );
    await Promise.all([
      page.waitForEvent("requestfailed", {
        predicate: (r) => r.method() === "POST",
      }),
      submit.click(),
    ]);
    await page.locator("p.error[role=alert]").first().waitFor();
    assert.ok(
      await submit.isDisabled(),
      "An unconfirmed " + view + " must not offer a fresh command",
    );
    const retry = button(page, "Retry " + view.toLowerCase() + " action");
    await retry.waitFor();
    for (const key of Object.keys(body))
      assert.ok(await input(key).isDisabled());
    await retry.click();
    await page.getByText("Recorded", { exact: true }).waitFor();
    for (const key of Object.keys(body))
      assert.equal(await input(key).inputValue(), "");
  }
  assert.equal(attempts[0].path, path);
  assert.deepEqual(attempts[0].body, body);
  assert.ok(attempts[0].key);
  assert.deepEqual(attempts, [attempts[0], attempts[0]]);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  console.log(
    "PASS stable " + view + " command after an interrupted confirmation",
  );
  await page.close();
}
try {
  await open(
    "CASHIER",
    "Return",
    {
      invoiceId,
      receiptId,
      skuId: "BK1",
      quantity: 1,
      reason: "Wrong edition",
    },
    "returns",
    { id, version: 1, refundPaise: 19000 },
  );
  await open(
    "WAREHOUSE",
    "Receive",
    { skuId: "BK1", quantity: 2, reference: "DOCK-01" },
    "receipts-of-goods",
    { skuId: "BK1", quantity: 2, reference: "DOCK-01" },
  );
  await open(
    "WAREHOUSE",
    "Seal",
    { recipeId: "A-5", bagId: "SCHOOL-01" },
    "bags",
    { recipeId: "A-5", bagId: "SCHOOL-01" },
  );
  await open("ADMIN", "Approvals", {}, "approvals/" + id + "/confirm", {
    id,
    state: "REFUNDED",
  });
  await open(
    "ADMIN",
    "Approvals",
    { reason: "Checked in person" },
    "approvals/" + id + "/decline",
    { id, state: "DECLINED" },
  );
  await open(
    "ADMIN",
    "Approvals",
    {
      waiver: "Checked in person",
      cardException: {
        reference: "CHECK-EXCEPTION",
        reason: "Checked in person",
        noCardRefund: true,
      },
    },
    "approvals/" + id + "/confirm",
    { id, state: "AUTHORIZED" },
  );
} finally {
  await browser.close();
}
