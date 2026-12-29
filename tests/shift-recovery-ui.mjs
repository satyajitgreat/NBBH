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
  page.setDefaultTimeout(16000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const earlier = randomUUID(),
    next = randomUUID(),
    after = randomUUID();
  const me = {
    role: "CASHIER",
    userId: "qa-till",
    locations: ["shop"],
    deviceId: "QA",
    activeShiftId: earlier,
    permissions: [],
  };
  const writes = [];
  await page.route("**/api/v1/**", (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.split("/api/v1/")[1];
    if (path === "me") return route.fulfill({ json: mockApiReply(route, me) });
    if (req.method() === "POST") {
      writes.push({
        path,
        body: req.postDataJSON(),
        version: req.headers()["if-match"],
        key: req.headers()["idempotency-key"],
      });
      if (writes.length % 2 === 1) return route.abort();
      if (path === "shifts/" + next + "/close") {
        me.activeShiftId = null;
        return route.fulfill({ json: mockApiReply(route, { state: "COUNTED", version: 2 }) });
      }
      if (path === "shifts") {
        me.activeShiftId = after;
        return route.fulfill({
          json: mockApiReply(route, { id: after, shiftId: after, activeShiftId: after, version: 1 }),
        });
      }
      return route.fulfill({ status: 409, json: mockApiReply(route, { code: "UNEXPECTED_WRITE" }) });
    }
    if (path === "products" || path.includes("carts"))
      return route.fulfill({ json: mockApiReply(route, { items: [] }) });
    return route.fulfill({
      status: 503,
      json: mockApiReply(route, { code: "NO_SECONDARY_REPORT" }),
    });
  });
  await page.goto("http://127.0.0.1:4101");
  const search = page.getByLabel("Find a product");
  await search.fill("PREVIOUS-SHIFT");
  await button("Close shift").click();
  const notes = page.getByLabel(/₹100\.00 pieces/);
  await notes.fill("7");
  me.activeShiftId = next;
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await page.getByText("Shift · " + next).waitFor();
  await button("Close shift").click();
  assert.equal(
    await notes.inputValue(),
    "",
    "A prior drawer count cannot follow the operator into the next shift",
  );
  await button("Checkout").click();
  assert.equal(await search.inputValue(), "");
  await button("Close shift").click();
  await notes.fill("3");
  const close = button("Submit count and close");
  const retry = button("Retry shift action");
  await close.click();
  await retry.waitFor();
  assert.ok(await close.isDisabled());
  assert.ok(await notes.isDisabled());
  await retry.click();
  await page.getByText(/Blind count submitted/).waitFor();
  assert.ok(writes[0].key);
  assert.equal(writes[0].path, "shifts/" + next + "/close");
  assert.equal(writes[0].version, "1");
  assert.deepEqual(writes[0].body, {
    countPaise: 30000,
    pieces: [{ valuePaise: 10000, quantity: 3 }],
  });
  assert.deepEqual(writes[0], writes[1]);
  const opening = page.getByLabel("Opening cash");
  await opening.fill("500");
  await button("Open shift").click();
  await retry.waitFor();
  assert.ok(await opening.isDisabled());
  assert.ok(await button("Open shift").isDisabled());
  await retry.click();
  await page.getByText("Shift · " + after).waitFor();
  assert.equal(writes.length, 4);
  assert.equal(writes[2].body.openingCashPaise, 50000);
  assert.ok(writes[2].key);
  assert.notEqual(writes[0].key, writes[2].key);
  assert.deepEqual(writes[2], writes[3]);
  await button("Close shift").click();
  assert.equal(await notes.inputValue(), "");
  const stored = await page.evaluate(() =>
    JSON.stringify([localStorage, sessionStorage]),
  );
  for (const write of writes) assert.equal(stored.includes(write.key), false);
  console.log(
    "PASS different shift clears prior count and search, interrupted close and open each reuse their own command",
  );
} finally {
  await browser.close();
}
