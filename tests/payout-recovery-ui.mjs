import { mockApiReply } from "./mock-api-reply.mjs";
import { chromium } from "playwright-core";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const users = JSON.parse(readFileSync(".local/test/users.json"));
const button = (p, name) => p.getByRole("button", { name, exact: true });
const row = (sku, proposer) => ({
  id: randomUUID(),
  loc: "A",
  uid: "cashier",
  invoice: randomUUID(),
  receipt: randomUUID(),
  refundPaise: 19000,
  sku,
  qty: 1,
  state: "POSTED",
  originalCardPaise: 0,
  ...(proposer
    ? {
        attestationId: randomUUID(),
        attestationApproved: null,
        proposer,
        proposedProof: "SIGNED-" + sku,
        attestationReason: "Signed handover",
      }
    : {}),
});
const own = row("MY-REVIEW", "admin"),
  peer = row("PEER", "controller"),
  newRow = row("NEW");
const items = [own, peer, newRow];
const attempts = [];
let failed = false,
  decisions = 0,
  renewals = 0;
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(13000);
  page.on("dialog", (d) => d.accept());
  await page.route("**/api/v1/returns/**", (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (req.method() === "GET") {
      if (failed) {
        failed = false;
        return route.abort();
      }
      return route.fulfill({ json: mockApiReply(route, { items }) });
    }
    attempts.push({
      path,
      key: req.headers()["idempotency-key"],
      version: req.headers()["if-match"],
      body: req.postDataJSON(),
    });
    if (path.endsWith("/" + peer.attestationId + "/decision")) {
      decisions++;
      if (decisions === 1) {
        Object.assign(peer, {
          state: "CONFIRMED",
          reference: peer.proposedProof,
          attestationApproved: true,
          attestedBy: "admin",
          recorded: new Date().toISOString(),
        });
        return route.abort();
      }
      if (decisions === 2)
        return route.fulfill({
          status: 403,
          json: mockApiReply(route, { code: "FRESH_MFA_REQUIRED" }),
        });
      failed = true;
      return route.fulfill({ json: mockApiReply(route, { id: peer.attestationId, version: 2 }) });
    }
    if (path.endsWith("/" + newRow.id + "/attest")) {
      Object.assign(newRow, {
        attestationId: randomUUID(),
        attestationApproved: null,
        proposer: "admin",
        proposedProof: "SIGNED-NEW",
      });
      return route.fulfill({ json: mockApiReply(route, { id: newRow.attestationId, version: 1 }) });
    }
    return route.fulfill({ status: 409, json: mockApiReply(route, { code: "UNEXPECTED_PAYOUT" }) });
  });
  await page.route("**/api/v1/sessions/verify", (route) => {
    renewals++;
    return route.fulfill({ json: mockApiReply(route, { verified: true }) });
  });
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill("admin");
  await page.getByLabel("Password").fill(users.admin);
  await button(page, "Sign in").click();
  await button(page, "Approvals").click();
  await page.getByText("Return payments and vouchers", { exact: true }).click();
  const refresh = button(page, "Refresh return payments");
  await refresh.click();
  const card = (x) =>
    page
      .locator("section.box")
      .filter({ hasText: "Request " + x.id })
      .last();
  await card(own).waitFor();
  assert.equal(
    await button(card(own), "Approve payout proof").count(),
    0,
    "The evidence proposer cannot approve payment proof",
  );
  assert.equal(await button(card(own), "Reject payout proof").count(), 0);
  await card(newRow).getByText("Original cashier unavailable").click();
  const proof = card(newRow).getByLabel("Signed payout reference");
  const verified = card(newRow).getByLabel(/I verified the customer/);
  await proof.fill("OTHER");
  await card(newRow)
    .getByLabel("Reason for alternate verification")
    .fill("Signed record");
  await verified.check();
  await proof.fill("SIGNED-NEW");
  assert.equal(
    await verified.isChecked(),
    false,
    "A changed reference requires fresh verification",
  );
  await verified.check();
  await card(peer).getByLabel("Independent payout evidence").fill("RECEIPT-1");
  await card(peer)
    .getByLabel("Verification findings")
    .fill("Drawer and signed slip agree");
  const approve = button(card(peer), "Approve payout proof");
  await approve.click();
  const retry = button(page, "Retry payout action");
  await retry.waitFor();
  assert.ok(await refresh.isDisabled());
  assert.ok(await approve.isDisabled());
  assert.ok(await proof.isDisabled());
  await retry.click();
  const otp = page.getByLabel("Fresh code for payout verification");
  await otp.fill("123456");
  await button(page, "Verify and retry payout").click();
  await page.getByText(/Payout action saved/).waitFor();
  assert.equal(renewals, 1);
  assert.equal(await retry.count(), 0);
  assert.ok(await approve.isDisabled());
  await refresh.click();
  await card(peer)
    .getByText(/Paid · SIGNED-PEER/)
    .waitFor();
  assert.equal(attempts.length, 3);
  assert.ok(attempts[0].key);
  assert.equal(attempts[0].version, "1");
  assert.deepEqual(attempts, [attempts[0], attempts[0], attempts[0]]);
  assert.ok(!JSON.stringify(attempts).includes("123456"));
  assert.equal(await proof.inputValue(), "SIGNED-NEW");
  assert.ok(await verified.isChecked());
  await button(card(newRow), "Submit payout proof for review").click();
  await card(newRow)
    .getByText(/Under independent review/)
    .waitFor();
  assert.equal(await button(card(newRow), "Approve payout proof").count(), 0);
  assert.equal(attempts.length, 4);
  assert.notEqual(attempts[3].key, attempts[0].key);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  console.log(
    "PASS mobile payout roles, separate evidence drafts, verification and interrupted decision recovery",
  );
  const till = await browser.newPage({ viewport: { width: 390, height: 844 } });
  till.setDefaultTimeout(15000);
  const unpaid = row("COUNTER");
  const withdrawn = { ...row("UNISSUED"), state: "AUTHORIZED" };
  const cashier = {
    role: "CASHIER",
    userId: "cashier",
    locations: ["A"],
    activeShiftId: randomUUID(),
    deviceId: "QA",
    permissions: [],
  };
  const writes = [];
  let exactReads = 0;
  const replacementReceipt = randomUUID();
  const replacement = {
    ...row("OLDER"),
    state: "EXCHANGED",
    replacement: "BK2",
    replacementInvoice: randomUUID(),
    differencePaise: 10000,
  };
  await till.route("**/api/v1/**", (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (path.endsWith("/me")) return route.fulfill({ json: mockApiReply(route, cashier) });
    if (path.endsWith("/returns/lookup/" + replacementReceipt)) {
      if (++exactReads === 1) return route.abort();
      return route.fulfill({ json: mockApiReply(route, { items: [replacement] }) });
    }
    if (path.endsWith("/returns/history"))
      return route.fulfill({ json: mockApiReply(route, { items: [unpaid, withdrawn] }) });
    if (req.method() === "POST") {
      writes.push({
        path,
        key: req.headers()["idempotency-key"],
        version: req.headers()["if-match"],
        body: req.postDataJSON(),
      });
      if (path.endsWith("/" + unpaid.id + "/paid")) {
        Object.assign(unpaid, {
          state: "CONFIRMED",
          reference: "CASH-PROOF",
          recorded: new Date().toISOString(),
        });
      } else if (path.endsWith("/" + withdrawn.id + "/withdraw")) {
        withdrawn.state = "WITHDRAWN";
      } else
        return route.fulfill({
          status: 409,
          json: mockApiReply(route, { code: "UNEXPECTED_WRITE" }),
        });
      if (writes.length % 2 === 1) return route.abort();
      return route.fulfill({
        json: mockApiReply(route, {
          id: path.includes("/paid") ? unpaid.id : withdrawn.id,
          version: 2,
        }),
      });
    }
    return route.fulfill({ json: mockApiReply(route, { items: [] }) });
  });
  till.on("dialog", (dialog) => {
    if (dialog.type() === "prompt")
      return dialog.accept(
        dialog.message().includes("withdrawing")
          ? "No books issued"
          : "CASH-PROOF",
      );
    return dialog.accept();
  });
  await till.goto("http://127.0.0.1:4101");
  await button(till, "Return").click();
  await till.getByText("Return payments and vouchers", { exact: true }).click();
  await button(till, "Refresh return payments").click();
  const lookup = till.getByLabel(/Exact invoice, receipt/);
  const find = button(till, "Find historical return");
  const payout = button(till, "Record completed payout");
  await payout.waitFor();
  await lookup.fill(replacementReceipt);
  assert.equal(
    await payout.count(),
    0,
    "Editing a different receipt must hide the previous payout",
  );
  assert.equal(await button(till, "Withdraw request").count(), 0);
  await find.click();
  await till.getByText(/Return records unavailable/).waitFor();
  assert.equal(await payout.count(), 0);
  assert.equal(await lookup.inputValue(), replacementReceipt);
  await lookup.fill("");
  assert.equal(
    await payout.count(),
    0,
    "Removing a failed search cannot reactivate stale payments",
  );
  await lookup.fill(replacementReceipt);
  await find.click();
  await till.getByText(/1 matching record/).waitFor();
  const filter = till.getByLabel("Filter matching rows");
  await filter.fill(replacement.replacementInvoice);
  await till
    .getByText("Replacement " + replacement.replacementInvoice, {
      exact: false,
    })
    .waitFor();
  await lookup.fill(unpaid.receipt);
  assert.equal(
    await till.getByRole("link", { name: "Print return voucher" }).count(),
    0,
  );
  await button(till, "Refresh return payments").click();
  await payout.waitFor();
  assert.equal(await lookup.inputValue(), "");
  assert.equal(writes.length, 0);
  assert.equal(exactReads, 2);
  for (const [label, done] of [
    ["Record completed payout", /Paid · CASH-PROOF/],
    ["Withdraw request", /WITHDRAWN/],
  ]) {
    const submit = button(till, label);
    await submit.click();
    const again = button(till, "Retry payout action");
    await again.waitFor();
    assert.ok(await submit.isDisabled());
    await again.click();
    await till.getByText(done).waitFor();
    assert.ok(writes.at(-1).key);
    assert.deepEqual(writes.at(-1), writes.at(-2));
  }
  assert.equal(writes.length, 4);
  assert.equal(writes[0].body.reference, "CASH-PROOF");
  assert.equal(writes[0].body.amountPaise, 19000);
  assert.equal(writes[2].body.noHandover, true);
  assert.equal(writes[2].version, "2");
  assert.notEqual(writes[0].key, writes[2].key);
  assert.equal(await button(till, "Approve payout proof").count(), 0);
  assert.equal(
    await till.getByRole("link", { name: "Print return voucher" }).count(),
    1,
  );
  console.log(
    "PASS interrupted cashier proof and withdrawal use separate, stable commands",
  );
} finally {
  await browser.close();
}
