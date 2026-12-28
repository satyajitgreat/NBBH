// A real staff portal and disposable API. No route interception or test-only authorisation.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { call } from "../packages/api-client/index.ts";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const base = "http://127.0.0.1:4100";
const users = JSON.parse(readFileSync(".local/test/users.json"));
const session =
  (token) =>
  (op, body = {}, row = {}, query) =>
    call(op, { base, token, body, id: row.id, version: row.version, query });
async function login(userId) {
  const { token } = await call(userId ? "login" : "guestSession", {
    base,
    body: userId ? { userId, password: users[userId] } : {},
  });
  return session(token);
}
const button = (root, name) => root.getByRole("button", { name, exact: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
async function openDesk(userId) {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p.setDefaultTimeout(20000);
  p.on("dialog", (dialog) => dialog.accept());
  await p.goto("http://127.0.0.1:4101");
  await p.getByLabel("Staff ID").fill(userId);
  await p.getByLabel("Password").fill(users[userId]);
  await button(p, "Sign in").click();
  await button(p, "Administration").click();
  const toggle = p.getByText("Lost guest access", { exact: true });
  await toggle.click();
  return p.locator("details").filter({ has: toggle }).last();
}

try {
  const [family, reviewer, cashier, packer, admin] = await Promise.all(
    [null, "reviewer", "school", "packer", "admin"].map(login),
  );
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
  const ready = await family("tender", {}, approved);
  assert.equal(ready.totalPaise, 120000);
  const { deviceId } = await cashier("me");
  const shift = await cashier("openShift", {
    deviceId,
    locationId: "A",
    openingCashPaise: 0,
  });
  const paid = await cashier("cash", { amountPaise: 120000 }, ready);
  await cashier(
    "closeShift",
    { countPaise: 120000, pieces: [{ valuePaise: 20000, quantity: 6 }] },
    shift,
  );
  const counted = (await admin("cashDesk")).counts.find(
    (row) => row.id === shift.id,
  );
  await admin(
    "signShift",
    {
      verified: true,
      variancePaise: 0,
      reason: "Checked the original school receipt",
      proof: "ACCESS-RECEIPT-01",
    },
    counted,
  );
  const packed = await packer(
    "pack",
    { books: true, notebooks: true, stationery: true },
    paid,
  );
  const original = await family("proof", {}, packed);

  const desk = await openDesk("admin");
  const hold = desk
    .locator("form")
    .filter({ hasText: "Pause pickup for verification" });
  for (const [name, value] of Object.entries({
    orderId: paid.id,
    receiptId: paid.receiptId,
    eventId: "A",
    amountRupees: "1200.01",
    evidence: "OFFICE-A",
    reason: "Original papers verified",
  }))
    await hold.locator("[name=" + name + "]").fill(value);
  async function requestHold() {
    const [response] = await Promise.all([
      desk
        .page()
        .waitForResponse(
          (r) =>
            r.url().endsWith("/guest-access/hold") &&
            r.request().method() === "POST",
        ),
      button(hold, "Pause pickup for verification").click(),
    ]);
    return response;
  }
  const wrong = await requestHold();
  assert.equal((await wrong.json()).code, "CHECK_PAID_ORDER");
  assert.equal((await family("track", {}, paid)).version, original.version);
  await hold.getByLabel("Receipt total (₹)").fill("1200.00");
  const held = await requestHold();
  assert.equal(held.status(), 200);
  const { id } = await held.json();
  await desk
    .getByText("A different administrator must review your request.")
    .first()
    .waitFor();
  const frozen = await family("track", {}, paid);
  assert.equal(frozen.accessHold, true);
  await assert.rejects(family("proof", {}, frozen), {
    code: "GUEST_ACCESS_HOLD",
  });
  const titles = paid.items.map((item) => item.skuId);
  await assert.rejects(
    packer("handover", { proof: original.proof, skuIds: titles }, frozen),
    { code: "GUEST_ACCESS_HOLD" },
  );

  const review = await openDesk("controller");
  await review.getByLabel("Find recovery by school, order or request").fill(id);
  await review.getByLabel("Recovery status").selectOption("ready");
  await button(review, "Find recovery cases").click();
  const form = review
    .locator("form")
    .filter({ hasText: "Record recovery decision" });
  await form.locator("[name=evidence]").fill("office-a");
  await form.locator("[name=reason]").fill("Independent document check");
  await form.locator("select").selectOption("issue");
  await button(form, "Record recovery decision").click();
  await form
    .getByRole("alert")
    .filter({ hasText: /different evidence/i })
    .waitFor();
  await form.locator("[name=evidence]").fill("OFFICE-B");
  await button(form, "Record recovery decision").click();
  const code = review.locator(".bill code");
  const secret = await code.innerText();
  await button(review, "Hide code").click();
  assert.equal(await code.count(), 0);
  await assert.rejects(family("track", {}, paid));
  const recover = () =>
    call("recover", { base, body: { id: paid.id, secret } });
  const restored = await recover();
  await assert.rejects(recover());
  const current = session(restored.token);
  const next = await current("proof", {}, await current("track", {}, paid));
  assert.ok(next.proof !== original.proof);
  const ticket = await packer("inspectFamilyPickup", { proof: next.proof });
  const done = await packer(
    "handover",
    { proof: next.proof, skuIds: titles },
    ticket,
  );
  assert.equal(done.state, "CLOSED");
  const audit = await login("admin");
  const report = await audit(
    "familyReport",
    {},
    { id: "A" },
    { order: paid.id },
  );
  assert.equal(report.result, "Reconciled");
  assert.equal(report.ledger.sales, 120000);
  assert.equal(report.ledger.advances, 0);
  assert.equal(
    report.history.filter((item) => item.op === "handover").length,
    1,
  );
  assert.ok(!JSON.stringify(report).includes(secret));
  assert.equal(
    (await audit("guestAccessDesk", {}, {}, { q: id })).items[0].status,
    "RECOVERED",
  );
  console.log(
    "PASS two administrators, one-paisa mismatch, frozen release, single-use recovery, one handover and signed reconciliation",
  );
} finally {
  await browser.close();
}
