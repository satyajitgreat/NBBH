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
  const button = (name, root = page) =>
    root.getByRole("button", { name, exact: true });
  const make = (maker) => ({
    id: randomUUID(),
    order_id: randomUUID(),
    status: "ON_HOLD",
    maker,
    event: "A",
    evidence: "FIRST-QA",
    reason: "Family recovery",
    created: new Date().toISOString(),
    reviewer: null,
    approved: null,
    decision: null,
    valid_until: null,
  });
  const own = make("admin"),
    normal = make("controller"),
    late = make("controller"),
    interrupted = make("controller");
  const reads = [],
    older = make("controller");
  const items = [own, normal, late, interrupted],
    writes = [],
    recorded = new Map(),
    secrets = [],
    errors = [];
  let loseRead = false,
    delay,
    seen,
    verify = false,
    expired = false;
  const started = new Promise((r) => {
      seen = r;
    }),
    pause = new Promise((r) => {
      delay = r;
    });
  page.on("pageerror", (e) => errors.push(e.message));
  const confirmations = [];
  page.on("dialog", (d) => {
    confirmations.push(d.message());
    return d.accept();
  });
  await page.route("**/api/v1/sessions/verify", (route) => {
    verify = true;
    return route.fulfill({ json: mockApiReply(route, { verified: true }) });
  });
  await page.route("**/api/v1/admin/guest-access**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.split("admin/guest-access")[1];
    if (req.method() === "GET") {
      const filters = Object.fromEntries(new URL(req.url()).searchParams);
      if (filters.q === "PROBE-QA") return route.continue();
      reads.push(filters);
      if (loseRead) {
        loseRead = false;
        return route.abort();
      }
      if (filters.page === "2")
        return route.fulfill({ json: mockApiReply(route, { items: [older], hasMore: false }) });
      if (filters.q === "A-BOOKS")
        return route.fulfill({ json: mockApiReply(route, { items: [normal], hasMore: false }) });
      return route.fulfill({ json: mockApiReply(route, { items, hasMore: true }) });
    }
    const key = req.headers()["idempotency-key"],
      body = req.postDataJSON();
    writes.push({ path, key, body });
    if (expired && !verify)
      return route.fulfill({
        status: 403,
        json: mockApiReply(route, { code: "FRESH_MFA_REQUIRED" }),
      });
    if (recorded.has(key)) return route.fulfill({ json: mockApiReply(route, recorded.get(key)) });
    if (path === "/hold") {
      const record = { ...make("admin"), order_id: body.orderId };
      items.unshift(record);
      recorded.set(key, { id: record.id, version: 1 });
      return route.abort();
    }
    const row = items.find((x) => path === "/" + x.id + "/review");
    if (!row || row.reviewer || row.maker === "admin")
      return route.fulfill({ status: 412, json: mockApiReply(route, { code: "STALE_VERSION" }) });
    Object.assign(row, {
      reviewer: "admin",
      approved: true,
      status: "ISSUED",
      decision: body.reason,
      valid_until: new Date(Date.now() + 900000).toISOString(),
    });
    const result = { id: row.id, version: 2, validUntil: row.valid_until },
      secret = randomUUID();
    recorded.set(key, result);
    secrets.push(secret);
    if (row === late) {
      seen();
      await pause;
    }
    if (row === interrupted) return route.abort();
    return route.fulfill({ json: mockApiReply(route, { ...result, secret }) });
  });
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill("admin");
  await page.getByLabel("Password").fill(users.admin);
  await button("Sign in").click();
  await button("Administration").click();
  const statuses = await page.evaluate(async () =>
    Promise.all(
      ["page=0", "scope=mine", "scope=open&page=2", "scope=ready"].map(
        async (query) =>
          (
            await fetch("/api/v1/admin/guest-access?q=PROBE-QA&" + query, {
              headers: { "X-Request-ID": crypto.randomUUID() },
              cache: "no-store",
            })
          ).status,
      ),
    ),
  );
  assert.deepEqual(statuses, [422, 422, 200, 200]);
  const toggle = page.getByText("Lost guest access", { exact: true });
  await toggle.click();
  const desk = page.locator("details").filter({ has: toggle }).last();
  const reload = button("Refresh recovery cases", desk);
  const caseRow = (row) =>
    desk.locator("section.box").filter({ hasText: row.order_id });
  const decide = async (row) => {
    const form = caseRow(row).locator("form");
    await form.locator("[name=evidence]").fill("SECONDARY-QA");
    await form.locator("[name=reason]").fill("Checked separately");
    await form.locator("select").selectOption("issue");
    await button("Record recovery decision", form).click();
  };
  await reload.click();
  await caseRow(normal).waitFor();
  await button("Next recovery page", desk).click();
  await caseRow(older).waitFor();
  assert.equal(reads.at(-1).page, "2");
  assert.equal(await caseRow(normal).count(), 0);
  assert.ok(await button("Next recovery page", desk).isDisabled());
  await button("Previous recovery page", desk).click();
  await caseRow(normal).waitFor();
  await desk
    .getByLabel("Find recovery by school, order or request")
    .fill("A-BOOKS");
  await desk.getByLabel("Recovery status").selectOption("ready");
  await button("Find recovery cases", desk).click();
  await caseRow(own).waitFor({ state: "detached" });
  await caseRow(normal).waitFor();
  assert.deepEqual(reads.at(-1), { q: "A-BOOKS", scope: "ready", page: "1" });
  await button("Reset recovery filters", desk).click();
  await caseRow(own).waitFor();
  assert.equal(writes.length, 0);
  const review = caseRow(normal).locator("form");
  const evidence = review.locator("[name=evidence]");
  const note = review.locator("[name=reason]");
  const submitReview = button("Record recovery decision", review);
  await review.locator("select").selectOption("issue");
  await note.fill("Checked separately");
  for (const [value, warning] of [
    ["FILE WITH SPACES", /reference/i],
    ["first-qa", /different evidence/i],
  ]) {
    await evidence.fill(value);
    await submitReview.click();
    assert.match(await review.getByRole("alert").innerText(), warning);
    assert.ok(
      await evidence.evaluate(
        (el) =>
          document.activeElement === el &&
          el.getAttribute("aria-invalid") === "true",
      ),
    );
  }
  await evidence.fill("SECONDARY-QA");
  await note.fill("     ");
  await submitReview.click();
  assert.match(await review.getByRole("alert").innerText(), /reason/i);
  assert.equal(writes.length, 0);
  assert.equal(confirmations.length, 0);
  await decide(normal);
  const ticket = desk.locator(".bill code");
  await ticket.waitFor();
  assert.ok((await ticket.innerText()) === secrets[0]);
  await page.emulateMedia({ media: "print" });
  assert.equal(
    await ticket.isVisible(),
    false,
    "Private access code must not print",
  );
  await page.emulateMedia({ media: "screen" });
  await button("Hide code", desk).click();
  assert.equal(await caseRow(own).locator("form").count(), 0);
  await decide(late);
  await started;
  await toggle.click();
  assert.equal(await desk.evaluate((x) => x.open), false);
  delay();
  await toggle.click();
  await reload.waitFor();
  await page.waitForFunction(
    () =>
      !document
        .querySelector('summary[data-guide="guestAccessDesk"]')
        .parentElement.querySelector("fieldset")
        .matches(":disabled"),
  );
  assert.equal(await ticket.count(), 0);
  await reload.click();
  await caseRow(late)
    .getByText(/ISSUED/)
    .waitFor();
  assert.equal(await ticket.count(), 0);
  assert.equal(writes.length, 2);
  loseRead = true;
  await reload.click();
  await caseRow(interrupted).waitFor({ state: "detached" });
  assert.equal(await desk.getByText("Record recovery decision").count(), 0);
  await reload.click();
  await decide(interrupted);
  const retry = button("Retry family access action", desk);
  await retry.waitFor();
  assert.ok(await reload.isDisabled());
  expired = true;
  await retry.click();
  await desk
    .getByLabel("Fresh code for family access verification")
    .fill("123456");
  await button("Verify and retry family access", desk).click();
  await desk
    .getByText(/A lost code requires another independent review/)
    .first()
    .waitFor();
  assert.equal(await ticket.count(), 0);
  assert.equal(writes.length, 5);
  assert.ok(verify && writes[2].key);
  assert.deepEqual(writes[3], writes[2]);
  assert.deepEqual(writes[4], writes[2]);
  const hold = desk
    .locator("form")
    .filter({ hasText: "Pause pickup for verification" });
  for (const [key, value] of Object.entries({
    orderId: randomUUID(),
    receiptId: randomUUID(),
    eventId: "A",
    amountRupees: "150.25",
    evidence: "PRIMARY-QA",
    reason: "Private code lost",
  }))
    await hold.locator("[name=" + key + "]").fill(value);
  const printed = hold.getByLabel("Receipt total (₹)");
  const pausePickup = button("Pause pickup for verification", hold);
  const beforeHold = confirmations.length;
  assert.equal(await printed.getAttribute("inputmode"), "decimal");
  for (const value of ["0", "1.234", "1e2", "10000000000.01"]) {
    await printed.fill(value);
    await pausePickup.click();
    assert.match(await hold.getByRole("alert").innerText(), /receipt total/i);
    assert.equal(await printed.getAttribute("aria-invalid"), "true");
    assert.ok(await printed.evaluate((el) => document.activeElement === el));
    assert.equal(writes.length, 5);
    assert.equal(confirmations.length, beforeHold);
  }
  await printed.fill("150.25");
  await pausePickup.click();
  await retry.waitFor();
  assert.match(confirmations.at(-1), /₹150\.25/);
  assert.ok(!("amountRupees" in writes[5].body));
  assert.equal(writes.length, 6);
  loseRead = true;
  await retry.click();
  await desk.getByText(/Family access action saved/).waitFor();
  assert.ok(await button("Pause pickup for verification", hold).isDisabled());
  await reload.click();
  await caseRow(items[0]).waitFor();
  assert.equal(writes.length, 7);
  assert.deepEqual(writes[5], writes[6]);
  assert.equal(writes[5].body.amountPaise, 15025);
  assert.equal(await printed.inputValue(), "");
  assert.equal(await hold.locator("[name=evidence]").inputValue(), "");
  const data = await page.evaluate(() =>
    JSON.stringify([localStorage, sessionStorage, document.body.textContent]),
  );
  assert.ok(secrets.every((s) => !data.includes(s)));
  assert.deepEqual(errors, []);
  console.log(
    "PASS administrator review privacy, lost confirmation, reauthentication, stale reads, same-key recovery and 390 px access desk",
  );
} finally {
  await browser.close();
}
