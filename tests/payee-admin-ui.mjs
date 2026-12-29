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
  page.setDefaultTimeout(15000);
  const button = (name, root = page) =>
    root.getByRole("button", { name, exact: true });
  const item = (reference, maker, fields = {}) => ({
    id: randomUUID(),
    reference,
    loc: "A",
    maker,
    label: "Bookshop",
    reason: "Synthetic change",
    address: "school@test",
    previous: null,
    active: false,
    ...fields,
  });
  const active = item("OLD", "controller", {
    active: true,
    reviewer: "admin",
    approved: true,
  });
  const own = item("OWN", "admin", { previous: active.id });
  const next = item("NEXT", "controller", { previous: active.id });
  const stale = item("OUTDATED", "controller");
  const incident = {
    id: randomUUID(),
    loc: "A",
    cashier: "desk",
    device: "test",
    checked: new Date().toISOString(),
  };
  const items = [own, active, next, stale],
    writes = [],
    result = new Map();
  let failRead = false,
    renew = false,
    verified = false,
    reads = 0;
  await page.route("**/api/v1/sessions/verify", (route) => {
    verified = true;
    return route.fulfill({ json: mockApiReply(route, { verified: true }) });
  });
  await page.route("**/api/v1/admin/payees**", (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.split("admin/payees")[1];
    if (req.method() === "GET") {
      reads++;
      if (failRead) {
        failRead = false;
        return route.abort();
      }
      return route.fulfill({ json: mockApiReply(route, { items, incidents: [incident] }) });
    }
    const body = req.postDataJSON(),
      key = req.headers()["idempotency-key"];
    writes.push({ key, body, path });
    if (renew && !verified)
      return route.fulfill({
        status: 403,
        json: mockApiReply(route, { code: "FRESH_MFA_REQUIRED" }),
      });
    if (result.has(key)) return route.fulfill({ json: mockApiReply(route, result.get(key)) });
    let id;
    if (path === "/proposals") {
      const created = item(body.reference, "admin", {
        previous: body.previous,
        address: body.address,
      });
      items.unshift(created);
      id = created.id;
    } else if (path === "/" + next.id + "/decision") {
      next.reviewer = "admin";
      next.active = true;
      next.approved = body.approve;
      next.decision = body.reason;
      active.active = false;
      id = next.id;
    } else if (path === "/" + incident.id + "/investigate") {
      Object.assign(incident, { reviewer: "admin", ...body });
      id = incident.id;
    } else
      return route.fulfill({ status: 422, json: mockApiReply(route, { code: "UNEXPECTED_WRITE" }) });
    result.set(key, { id, version: path === "/proposals" ? 1 : 2 });
    return route.abort();
  });
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill("admin");
  await page.getByLabel("Password").fill(users.admin);
  await button("Sign in").click();
  await button("Administration").click();
  await page.getByText("UPI signs and investigations", { exact: true }).click();
  const refresh = button("Refresh payees"),
    retry = button("Retry merchant sign action"),
    propose = button("Propose merchant address"),
    close = button("Close incident and require new checks");
  await refresh.click();
  await page.getByLabel("Sign location").fill("A");
  await page.getByLabel("Merchant name").fill("Second shop");
  await page.getByLabel("Merchant UPI address").fill("another@test");
  await page.getByLabel("Bank confirmation reference").fill("SIGN-NEW");
  await page
    .getByLabel("Change reason", { exact: true })
    .fill("Checked documents");
  await propose.click();
  await retry.waitFor({ timeout: 5500 });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].body.previous, active.id);
  assert.ok(await close.isDisabled());
  assert.ok(await refresh.isDisabled());
  renew = true;
  await retry.click();
  await page
    .getByLabel("Fresh code for merchant sign verification")
    .fill("123456");
  await button("Verify and retry merchant sign").click();
  await propose.waitFor();
  await page
    .getByText(/SIGN-NEW/)
    .first()
    .waitFor();
  assert.ok(verified);
  assert.equal(writes.length, 3);
  assert.deepEqual(writes[1], writes[0]);
  assert.deepEqual(writes[2], writes[0]);
  const proposal = (reference) =>
    page
      .locator("section.box")
      .filter({ has: page.getByText(new RegExp(" · " + reference + " · ")) })
      .last();
  assert.equal(await button("Approve merchant", proposal("OWN")).count(), 0);
  assert.ok(
    await button("Approve merchant", proposal("OUTDATED")).isDisabled(),
  );
  assert.ok(await button("Decline merchant", proposal("OUTDATED")).isEnabled());
  page.on("dialog", (d) => d.accept("Independent check"));
  await button("Approve merchant", proposal("NEXT")).click();
  await retry.waitFor();
  failRead = true;
  await retry.click();
  await page.getByText(/Merchant sign action saved/).waitFor();
  assert.equal(writes.length, 5);
  assert.deepEqual(writes[3], writes[4]);
  assert.equal(writes[4].body.approve, true);
  assert.notEqual(writes[3].key, writes[0].key);
  assert.ok(await close.isDisabled());
  const before = reads;
  await refresh.click();
  await proposal("NEXT")
    .getByText(/Active · admin/)
    .waitFor();
  assert.equal(reads, before + 1);
  assert.equal(writes.length, 5);
  await page.getByLabel("Investigation record").fill("INC-42");
  await page
    .getByLabel("How was the sign corrected?")
    .fill("Printed sign replaced");
  await close.click();
  await retry.waitFor();
  assert.ok(await propose.isDisabled());
  await retry.click();
  await page.getByText(/Investigated by admin · INC-42/).waitFor();
  assert.equal(writes.length, 7);
  assert.deepEqual(writes[5], writes[6]);
  assert.equal(new Set(writes.map((x) => x.key)).size, 3);
  failRead = true;
  await refresh.click();
  await page.getByText(/Refresh payees before acting/).waitFor();
  assert.ok(await propose.isDisabled());
  await refresh.click();
  await page
    .getByText(/Refresh payees before acting/)
    .waitFor({ state: "hidden" });
  assert.equal(writes.length, 7);
  const storage = await page.evaluate(() =>
    JSON.stringify([localStorage, sessionStorage]),
  );
  assert.ok(
    !storage.includes("another@test") &&
      !storage.includes("INC-42") &&
      !storage.includes(writes[0].key),
  );
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  console.log(
    "PASS 390px admin sign proposal, independent approval, session renewal, investigation and read recovery",
  );
} finally {
  await browser.close();
}
