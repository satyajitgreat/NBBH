import { mockApiReply } from "./mock-api-reply.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";
import { call } from "../packages/api-client/index.ts";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
async function login(userId) {
  const { token } = await call(userId ? "login" : "guestSession", {
    base,
    body: userId ? { userId, password: users[userId] } : {},
  });
  return (op, body = {}, row = {}, query) =>
    call(op, { base, token, body, id: row.id, version: row.version, query });
}
const [family, reviewer, school, packer, admin] = await Promise.all(
  [null, "reviewer", "school", "packer", "admin"].map(login),
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const page = await browser.newPage();
page.setDefaultTimeout(25000);
const url = "http://127.0.0.1:4101";
const button = (name) => page.getByRole("button", { name, exact: true });
const click = (name) => button(name).click();
const code = page.getByLabel("Scan or enter customer code");
const scan = async (proof) => {
  await code.fill(proof.toUpperCase());
  await click("Check pickup");
};
async function interrupt(path, action, id, state) {
  const writes = [];
  let result;
  await page.route(path, async (route) => {
    writes.push(route.request().headers()["idempotency-key"]);
    const response = await route.fetch();
    if (response.ok()) result = await response.json();
    await route.abort();
  });
  await Promise.all([
    page.waitForEvent("requestfailed", {
      predicate: (r) => r.url().endsWith(path.split("*").at(-1)),
    }),
    click(action),
  ]);
  assert.equal(result?.id, id);
  assert.equal(result.state, state);
  await page
    .locator('[role="alert"]')
    .filter({ hasText: /\S/ })
    .first()
    .waitFor();
  const check = "Check handover status";
  assert.equal(
    await button(check).count(),
    1,
    "No recovery after committed " + action,
  );
  assert.equal(await button(action).count(), 0);
  assert.equal(await code.count(), 0);
  assert.ok(writes[0]);
  assert.equal(
    (await school("command", {}, { id: writes[0] })).state,
    "NOT_SEEN",
  );
  const status = "**/api/v1/commands/" + writes[0];
  // A failed lookup must not unlock the form or submit another release.
  await page.route(status, (route) => route.abort(), { times: 1 });
  await Promise.all([
    page.waitForEvent("requestfailed", {
      predicate: (r) => r.url().endsWith(writes[0]),
    }),
    click(check),
  ]);
  await click("Orders");
  await click("Hand over");
  // A successful response for a different order cannot unlock release.
  await page.route(
    status,
    (route) =>
      route.fulfill({
        json: mockApiReply(route, {
          state: "SUCCEEDED",
          result: { id: randomUUID(), state, invoiceNumber: "OTHER" },
        }),
      }),
    { times: 1 },
  );
  await click(check);
  await page.getByText(/Cannot match this handover/).waitFor();
  assert.equal(await button("Finish status check").count(), 0);
  assert.equal(await code.count(), 0);
  const [response] = await Promise.all([
    page.waitForResponse(status),
    click(check),
  ]);
  assert.equal(response.request().method(), "GET");
  const saved = await response.json();
  assert.equal(saved.state, "SUCCEEDED");
  assert.equal(saved.result.id, result.id);
  assert.equal(saved.result.state, state);
  assert.ok(!("proof" in saved.result) && !("secret" in saved.result));
  await page
    .getByRole("status")
    .filter({ hasText: result.invoiceNumber })
    .first()
    .waitFor();
  assert.equal(writes.length, 1);
  assert.equal(await page.getByTestId("next-code").count(), 0);
  await page.unroute(path);
  return result;
}
try {
  await page.goto(url);
  await page.getByLabel("Staff ID").fill("packer");
  await page.getByLabel("Password").fill(users.packer);
  await click("Sign in");
  await click("Hand over");
  await code.waitFor();
  const draft = await family("draft", { eventId: "A" });
  const quote = await family(
    "estimate",
    { recipeId: "A-6-Hindi-French", exclude: [] },
    draft,
  );
  const order = await family("submit", { quoteId: quote.quoteId }, quote);
  const approved = await reviewer(
    "approve",
    {},
    await reviewer("claim", {}, order),
  );
  const tender = await family("tender", {}, approved);
  const { deviceId } = await school("me");
  const shift = await school("openShift", {
    deviceId,
    locationId: "A",
    openingCashPaise: 0,
  });
  const paid = await school("cash", { amountPaise: 150000 }, tender);
  const packed = await packer(
    "pack",
    { books: true, notebooks: true, stationery: true },
    paid,
  );
  // The family rotates the code while staff have the old ticket open.
  const invalidated = await family("proof", {}, packed);
  await scan(invalidated.proof);
  await page.locator('input[name="sku"][value="BK2"]').check();
  const first = await family("proof", {}, invalidated);
  const [rejected] = await Promise.all([
    page.waitForResponse("**/api/v1/fulfilments/*/handover"),
    click("Verify and release"),
  ]);
  assert.equal(rejected.status(), 412);
  await page
    .locator('fieldset [role="alert"]')
    .filter({ hasText: /\S/ })
    .first()
    .waitFor();
  assert.equal(await button("Check handover status").count(), 0);
  assert.equal(await button("Verify and release").count(), 0);
  assert.equal(await code.inputValue(), "");
  await scan(first.proof);
  await page.locator('input[name="sku"][value="BK2"]').check();
  const partial = await interrupt(
    "**/api/v1/fulfilments/*/handover",
    "Verify and release",
    order.id,
    "PART_RELEASED",
  );
  await page.getByText(/Ask the family for a new code/).waitFor();
  await click("Finish status check");
  await assert.rejects(packer("inspectFamilyPickup", { proof: first.proof }), {
    status: 404,
  });
  const second = await family("proof", {}, partial);
  await click("Orders");
  const card = page
    .locator(".box")
    .filter({ has: page.locator('input[name="proof"]') })
    .filter({ hasText: order.id })
    .last();
  await card.locator('input[name="proof"]').fill(second.proof);
  for (const item of await card.locator('input[name="sku"]').all())
    await item.check();
  await interrupt(
    "**/api/v1/fulfilments/*/handover",
    "Verify and release",
    order.id,
    "CLOSED",
  );
  await page.getByText(/All items collected/).waitFor();
  await click("Finish status check");
  await assert.rejects(packer("inspectFamilyPickup", { proof: second.proof }), {
    status: 404,
  });
  const report = () =>
    admin("familyReport", {}, { id: "A" }, { order: order.id });
  const final = await report();
  assert.equal(final.history.filter((e) => e.op === "handover").length, 2);
  assert.equal(final.receipt.change, 30000);
  assert.equal(final.ledger.advances, 0);
  assert.equal(final.ledger.sales, 120000);
  assert.ok(final.items.every((i) => i.held === 0 && i.out === i.quantity));

  const saleIntentId = randomUUID();
  const sale = await school("quote", {
    saleIntentId,
    cartRevision: 1,
    shiftId: shift.shiftId,
    fulfilmentMode: "SEPARATE",
    groups: [
      {
        groupId: "G1",
        items: [{ skuId: "BK6", quantity: 2, disposition: "HAND_OVER" }],
      },
    ],
  });
  assert.equal(sale.totalPaise, 20000);
  const reserved = await school(
    "checkout",
    {
      saleIntentId,
      shiftId: shift.shiftId,
      quoteId: sale.quoteId,
      reservationConfirmed: true,
      tenders: [{ kind: "CASH", amountPaise: 50000 }],
    },
    sale,
  );
  const confirm = () => page.getByLabel(/I checked the customer code/).check();
  await scan(reserved.proof);
  await page.getByLabel(/Release BK6/).fill("1");
  await confirm();
  const issued = await interrupt(
    "**/api/v1/sales/pickups/*/issue",
    "Confirm handover",
    reserved.invoiceId,
    "PART_RELEASED",
  );
  assert.equal(issued.remainingPaise, 10000);
  await page.getByText(/original cashier can replace a lost code/i).waitFor();
  await click("Finish status check");
  const pending = (await school("myPickups")).items.find(
    (i) => i.id === reserved.invoiceId,
  );
  assert.equal(pending.remainingPaise, 10000);
  const replaced = await school(
    "replacePickup",
    { reason: "Checked receipt after interruption" },
    pending,
  );
  await assert.rejects(packer("inspectPickup", { proof: issued.proof }), {
    status: 404,
  });
  await scan(replaced.proof);
  await confirm();
  // A request lost before arrival has no command record. Verify the same
  // code again and explicitly confirm the remaining copy.
  const issue = "**/api/v1/sales/pickups/*/issue";
  await page.route(issue, (route) => route.abort(), { times: 1 });
  await Promise.all([
    page.waitForEvent("requestfailed", {
      predicate: (r) => r.url().endsWith("/issue"),
    }),
    click("Confirm handover"),
  ]);
  const [unseen] = await Promise.all([
    page.waitForResponse("**/api/v1/commands/*"),
    click("Check handover status"),
  ]);
  assert.equal((await unseen.json()).state, "NOT_SEEN");
  assert.equal(await button("Confirm handover").count(), 0);
  await click("Return to code check");
  assert.equal(await code.inputValue(), "");
  await scan(replaced.proof);
  await confirm();
  await click("Confirm handover");
  await page.getByText("Handover recorded", { exact: true }).waitFor();
  const previous = await packer("inspectPickup", { proof: replaced.proof });
  assert.equal(previous.state, "ISSUED");
  assert.equal(previous.alreadyIssued, true);
  assert.equal(
    (await school("myPickups")).items.some((i) => i.id === reserved.invoiceId),
    false,
  );
  await school(
    "closeShift",
    {
      countPaise: 140000,
      pieces: [{ valuePaise: 20000, quantity: 7 }],
    },
    shift,
  );
  const count = (await admin("cashDesk")).counts.find((c) => c.id === shift.id);
  assert.equal(count.expected, 140000);
  assert.equal(count.latest, 140000);
  await admin(
    "signShift",
    {
      verified: true,
      proof: "PICKUP20",
      variancePaise: 0,
      reason: "Verified both receipts and cash after interrupted pickups",
    },
    count,
  );
  assert.equal((await report()).result, "Reconciled");
  console.log(
    "PASS lost family, queue and counter releases recover by read only with no proof replay",
  );
} finally {
  await page.unrouteAll({ behavior: "wait" });
  await browser.close();
}
