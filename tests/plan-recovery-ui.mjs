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
  for (const admin of [true, false]) {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultTimeout(20000);
    const button = (name) => page.getByRole("button", { name, exact: true });
    const commands = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const id = "101",
      receipt = randomUUID();
    const arrival = "2097-01-11T11:30";
    const detail = {
      id,
      locationId: "shop",
      skuId: "TERMBOOK",
      target: 8,
      minimum: 0,
      pack: 1,
      version: 3,
      pending: false,
      neededBy: "2097-01-18T06:00:00.000Z",
      inbound: 0,
      sources: [],
      changes: [],
    };
    let revision = 6,
      purchase = 8,
      reads = 0,
      skip = false,
      finishing = false;
    await page.route("**/api/v1/**", (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname.split("/api/v1/")[1];
      const ok = (json) => route.fulfill({ json: mockApiReply(route, json) });
      const fail = () =>
        route.fulfill({ status: 503, json: mockApiReply(route, { code: "UNAVAILABLE" }) });
      if (req.method() === "POST") {
        commands.push({
          path,
          body: req.postDataJSON(),
          version: req.headers()["if-match"],
          key: req.headers()["idempotency-key"],
        });
        if (commands.length % 2) return route.abort();
        if (path === "shortages/101/plan") {
          Object.assign(detail, { target: 12, version: 4 });
          revision = 8;
          purchase = 12;
          skip = true;
          finishing = true;
          return ok({ id, version: 4 });
        }
        if (path === "shortages/101/submit")
          return ok({ id: receipt, version: 1 });
        return fail();
      }
      if (path === "me")
        return ok({
          userId: "QA",
          role: admin ? "ADMIN" : "MANAGER",
          locations: ["shop"],
          deviceId: "QA",
          permissions: [],
        });
      if (path === "shortages")
        return ok({
          items: [
            { id, locationId: "shop", skuId: "TERMBOOK", revision, purchase },
          ],
        });
      if (path === "shortages/101/plan") {
        if (++reads === 2 || skip) {
          skip = false;
          return fail();
        }
        // A worker updates the shortage after we read the detail but
        // before the corresponding overview request reaches the server.
        const pending = finishing;
        finishing = false;
        return ok({
          ...detail,
          pending,
          history: [
            {
              revision: pending ? revision - 1 : revision,
              updated: new Date().toISOString(),
              transfer: 0,
              purchase: pending ? 6 : purchase,
              need: purchase,
              timely: 0,
              uncertain: 0,
            },
          ],
        });
      }
      return fail();
    });
    await page.goto("http://127.0.0.1:4101");
    await button("Restock").click();
    await button("View supply plan").click();
    const heading = page.getByRole("heading", {
      name: /TERMBOOK · shop · plan/,
    });
    const refresh = button("Refresh supply plan");
    const save = button("Save draft settings");
    const submit = button("Submit requisition");
    const retry = button("Retry supply plan action");
    const target = page.getByLabel("Free stock target");
    const reason = page.getByLabel("Request reason");
    await heading.waitFor();
    if (!admin) {
      assert.equal(await save.count(), 0);
      assert.equal(await submit.count(), 0);
      assert.deepEqual(commands, []);
      await page.close();
      continue;
    }
    await reason.fill("Reserve before term");
    await refresh.click();
    const area = page.locator("fieldset").filter({ has: refresh }).last();
    await area.getByRole("alert").first().waitFor();
    assert.equal(
      await heading.isVisible(),
      false,
      "Hide the stale plan after failed detail refresh",
    );
    assert.equal(await submit.isVisible(), false);
    await refresh.click();
    await heading.waitFor();
    assert.equal(await reason.inputValue(), "Reserve before term");
    revision = 7;
    purchase = 6;
    await button("Refresh").click();
    await page.getByText(/Draft changed/).waitFor();
    assert.equal(await submit.isVisible(), false);
    await refresh.click();
    await heading.waitFor();
    assert.equal(await reason.inputValue(), "");
    await target.fill("12");
    await page.getByLabel("Planning reason").fill("Updated school quantities");
    await save.click();
    await retry.waitFor();
    assert.ok(await refresh.isDisabled());
    assert.equal(await submit.isVisible(), false);
    await retry.click();
    await page.getByText(/Supply plan action saved/).waitFor();
    assert.equal(await save.isVisible(), false);
    await refresh.click();
    await page.getByText(/TERMBOOK · shop · plan 4/).waitFor();
    await page.getByText(/Request supply · draft 8/).waitFor();
    assert.equal(reads, 7, "One additional detail read after recalculation");
    assert.equal(await target.inputValue(), "12");
    assert.equal(commands.length, 2);
    assert.ok(commands[0].key);
    assert.deepEqual(commands[0], commands[1]);
    assert.equal(commands[0].version, "3");
    assert.equal(commands[0].body.target, 12);
    await page.getByLabel("Supply source").selectOption("PURCHASE");
    await page.getByLabel("Expected arrival (IST)").fill(arrival);
    await reason.fill("New order for term");
    await submit.click();
    await retry.waitFor();
    assert.equal(await save.isVisible(), false);
    assert.ok(await refresh.isDisabled());
    await retry.click();
    await page.getByText(/Request submitted/).waitFor();
    await page.getByText(new RegExp(receipt)).waitFor();
    await refresh.click();
    await heading.waitFor();
    assert.equal(await submit.isVisible(), false);
    assert.equal(commands.length, 4);
    assert.deepEqual(commands[2], commands[3]);
    assert.ok(commands[2].key);
    assert.notEqual(commands[0].key, commands[2].key);
    assert.equal(commands[2].version, "8");
    assert.deepEqual(commands[2].body, {
      kind: "PURCHASE",
      quantity: 12,
      planVersion: 4,
      expectedAt: "2097-01-11T06:00:00.000Z",
      reason: "New order for term",
    });
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log(
    "PASS plan refresh, separate draft revision and policy version, stable submissions, IST and manager read-only checks",
  );
} finally {
  await browser.close();
}
