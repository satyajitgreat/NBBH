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
  for (const warehouse of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultTimeout(20000);
    const id = randomUUID(),
      document = randomUUID(),
      number = warehouse ? "REQ-159" : "REQ-158";
    const userId = warehouse ? "sender" : "reviewer";
    const time = new Date(Date.now() + 86400000).toISOString();
    const row = {
      id,
      number,
      version: warehouse ? 2 : 1,
      skuId: "QA-BOOK",
      kind: warehouse ? "TRANSFER" : "PURCHASE",
      quantity: 4,
      destination: "shop",
      expectedAt: time,
      neededBy: time,
      draft: "19",
      revision: 7,
      maker: "maker",
      state: warehouse ? "APPROVED" : "SUBMITTED",
      received: 0,
      actor: warehouse ? "reviewer" : "maker",
      ...(!warehouse ? { publisher: "QA-PRESS", unitCostPaise: 8000 } : {}),
    };
    let reads = 0,
      confirmations = 0,
      skip = false;
    const commands = [],
      errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("dialog", async (dialog) => {
      confirmations++;
      await dialog.accept();
    });
    await page.route("**/api/v1/**", (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname.split("/api/v1/")[1];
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
        if (path === "requisitions/" + id + "/review") {
          Object.assign(row, { version: 2, state: "APPROVED", actor: userId });
          return ok({ id, version: 2 });
        }
        if (path === "requisitions/" + id + "/convert") {
          Object.assign(row, { version: 3, state: "CONVERTED", document });
          skip = true;
          return ok({ id, version: 3, document, reference: number });
        }
        return fail();
      }
      if (path === "me")
        return ok({
          userId,
          role: warehouse ? "WAREHOUSE" : "ADMIN",
          locations: [warehouse ? "warehouse" : "shop"],
          deviceId: "QA",
          permissions: [],
        });
      if (path === "shortages") return ok({ items: [] });
      if (path === "requisitions") {
        if (++reads === 2 || skip) {
          skip = false;
          return fail();
        }
        return ok({
          items: warehouse && row.state === "CONVERTED" ? [] : [row],
        });
      }
      return fail();
    });
    await page.goto("http://127.0.0.1:4101");
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("Restock").click();
    const refresh = button("Refresh requisitions");
    const retry = button("Retry requisition action");
    const convert = button(
      warehouse
        ? "Dispatch approved transfer"
        : "Create approved purchase order",
    );
    const approve = button("Approve requisition");
    const reason = page.getByLabel("Decision reason");
    const title = page.getByRole("heading", { name: new RegExp(number) });
    const group = page.getByRole("group", {
      name: warehouse ? "Approved warehouse dispatches" : "Requisitions",
      exact: true,
    });
    await refresh.click();
    await title.waitFor();
    if (!warehouse) {
      await reason.fill("Checked approved rate");
      await button("Requisition Excel").waitFor();
    }
    await refresh.click();
    await group.getByRole("alert").first().waitFor();
    assert.equal(
      await title.isVisible(),
      false,
      "Old requests must disappear after a failed read",
    );
    assert.equal(await approve.isVisible(), false);
    assert.equal(await convert.isVisible(), false);
    assert.equal(await button("Requisition Excel").isVisible(), false);
    await refresh.click();
    await title.waitFor();
    if (!warehouse) {
      assert.equal(await reason.inputValue(), "Checked approved rate");
      await approve.click();
      await retry.waitFor();
      assert.ok(await refresh.isDisabled());
      await retry.click();
      await convert.waitFor();
      assert.equal(
        await reason.inputValue(),
        "",
        "Approval notes must not carry over to cancellation",
      );
      assert.deepEqual(commands[0], commands[1]);
      assert.ok(commands[0].key);
      assert.equal(commands[0].version, "1");
      assert.deepEqual(commands[0].body, {
        decision: "APPROVED",
        reason: "Checked approved rate",
      });
    } else {
      assert.equal(await button("Requisition PDF").count(), 0);
      assert.equal(await reason.count(), 0);
      assert.equal(await page.getByText(/QA-PRESS/).count(), 0);
    }
    await convert.click();
    await retry.waitFor();
    assert.ok(await refresh.isDisabled());
    await retry.click();
    await page.getByText(/Requisition action saved/).waitFor();
    assert.equal(await retry.count(), 0);
    assert.equal(await convert.isVisible(), false);
    assert.equal(confirmations, 1);
    assert.equal(commands.length, warehouse ? 2 : 4);
    assert.deepEqual(commands.at(-1), commands.at(-2));
    assert.ok(commands.at(-1).key);
    assert.equal(commands.at(-1).version, "2");
    assert.equal(commands.at(-1).path, "requisitions/" + id + "/convert");
    assert.deepEqual(commands.at(-1).body, { confirmed: true });
    if (!warehouse) assert.notEqual(commands.at(-1).key, commands[0].key);
    const saved = page.getByRole("status").filter({ hasText: document });
    await saved.waitFor();
    assert.ok((await saved.innerText()).includes(number));
    await refresh.click();
    if (warehouse) await page.getByText("No requests.").waitFor();
    else await page.getByText(/QA-BOOK · AWAITING RECEIPT/).waitFor();
    await saved.waitFor();
    assert.equal(commands.length, warehouse ? 2 : 4);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log(
    "PASS bounded requisition refresh, approval and purchase or warehouse conversion recover using one confirmation and the original command",
  );
} finally {
  await browser.close();
}
