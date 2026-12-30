import { mockApiReply } from "./mock-api-reply.mjs";
import { checkExplicitSubmit } from "./explicit-decision.mjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  for (const kind of [
    "withdrawal",
    "collection",
    "collectionMoved",
    "shop",
    "shopMoved",
    "closedMoved",
    "closed",
    "shopHold",
    "collectionHold",
  ]) {
    const held = kind.endsWith("Hold");
    const closed = kind.startsWith("closed");
    const page = await browser.newPage({
      viewport: { width: 360, height: 780 },
    });
    page.setDefaultTimeout(16000);
    const id = randomUUID(),
      secret = randomUUID().replaceAll("-", "");
    const order = {
      id,
      eventId: "A",
      version: 3,
      state: kind === "withdrawal" ? "SUBMITTED" : held ? "PART_RELEASED" : closed ? "CLOSED" : "FUNDED",
      ...(held
        ? {
            invoiceId: randomUUID(),
            invoiceNumber: "BILL-QA",
            lastReleaseAt: new Date().toISOString(),
          }
        : {}),
      quoteId: randomUUID(),
      recipeId: "SET-5",
      recipeVersion: 1,
      classLabel: "5",
      cashDue: false,
      packed: true,
      totalPaise: 20000,
      receiptId: "TEST-RECEIPT-462",
      changePaise: 30000,
      items: [
        {
          skuId: "BK1",
          title: "Private class reader",
          pricePaise: 20000,
          quantity: 1,
          released: closed,
        },
      ],
      createdAt: new Date().toISOString(),
    };
    const errors = [],
      writes = [];
    const proof = "fed21900ba";
    let state = "ready";
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/v1/**", (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname.split("/api/v1/")[1];
      const ok = (json) => route.fulfill({ json: mockApiReply(route, json) });
      const fail = (status, code) => route.fulfill({ status, json: mockApiReply(route, { code }) });
      if (req.method() === "POST") writes.push(path);
      if (path === "public/events")
        return ok({ items: [{ id: "A", name: "Practice School" }] });
      if (path === "public/events/A/catalogue") return ok({ items: [] });
      if (path === "guest/orders") return ok({ items: [] });
      if (path === "guest/orders/" + id + "/withdraw") return fail(403, "FORBIDDEN");
      if (path === "guest/restore") return ok({ ...order, secret });
      if (path === "guest/orders/" + id + "/restore-secret")
        return fail(403, "FORBIDDEN");
      if (path === "guest/orders/" + id + "/proof") {
        if (kind.endsWith("Moved")) return fail(403, "FORBIDDEN");
        order.version++;
        return ok({ ...order, proof });
      }
      if (path === "guest/updates") {
        if (state === "expired") return fail(401, "UNAUTHORIZED");
        if (state === "offline") return fail(503, "TEMPORARY");
        return ok({ items: [], resetRequired: true });
      }
      if (path === "guest/orders/" + id) {
        if (state === "moved") return fail(403, "FORBIDDEN");
        if (state === "expired") return fail(401, "UNAUTHORIZED");
        if (state === "offline") return fail(503, "TEMPORARY");
        return ok(order);
      }
      return fail(404, "NOT_FOUND");
    });
    await page.goto("http://127.0.0.1:4102");
    const home = page.url();
    if (kind.startsWith("collection")) {
      await page.goto(new URL("/collection", home).href);
      await page
        .getByText("Recover an existing order", { exact: true })
        .click();
      await page.getByLabel("Order reference").fill(id);
      await page
        .getByLabel("Private restore secret")
        .fill(randomUUID().replaceAll("-", ""));
      await page
        .getByRole("button", { name: "Recover order", exact: true })
        .click();
      await page
        .getByText("Save your private restore secret", { exact: true })
        .click();
      await page.getByText(secret, { exact: true }).waitFor();
    } else {
      await page.evaluate((id) => {
        sessionStorage.setItem("nbbh:order", id);
        sessionStorage.setItem("nbbh:familyOrders", JSON.stringify([id]));
      }, id);
      await page.reload();
    }
    if (kind === "withdrawal") {
      await page.getByRole("button", { name: "Withdraw", exact: true }).click();
      const reason = page.getByLabel("Reason for withdrawing");
      await reason.fill("Changing school");
      await checkExplicitSubmit(reason);
      assert.deepEqual(writes, []);
      await page.getByRole("button", { name: "Confirm withdrawal", exact: true }).press("Enter");
      await page.getByText(/This order is no longer available here/).waitFor();
      assert.deepEqual(writes, ["guest/orders/" + id + "/withdraw"]);
      assert.equal(await page.evaluate(() => sessionStorage.getItem("nbbh:order")), null);
      assert.deepEqual(errors, []);
      await page.close();
      continue;
    }
    const receipt = page.locator('a[href*="/' + id + '/receipt"]');
    await receipt.waitFor();
    if (kind === "closedMoved") {
      await page.getByText("Need a new restore secret?", { exact: true }).click();
      await page.getByRole("button", { name: "Replace restore secret" }).click();
      await page.getByText(/This order is no longer available here/).waitFor();
    } else if (!closed) {
      await page
        .getByRole("button", { name: "Generate pickup code", exact: true })
        .click();
      if (kind.endsWith("Moved")) {
        // The update feed still shows the old order. The denied write alone
        // must retire the receipt, restore secret and saved reference.
        await page.getByText(/This order is no longer available here/).waitFor();
      } else await page.getByText(new RegExp(proof)).waitFor();
    }
    if (held) {
      const bill = page.locator('a[href*="/' + id + '/bill"]');
      await bill.waitFor();
      order.version++;
      order.accessHold = true;
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await page.getByText(/Pickup paused for access verification/).waitFor();
      assert.equal(await receipt.count(), 0);
      assert.equal(await bill.count(), 0);
      assert.equal(
        await page
          .getByText(
            /Need a new restore secret|Replace restore secret|Print collection summary/,
          )
          .count(),
        0,
      );
      const text = await page.locator("body").textContent();
      for (const value of [proof, secret, order.receiptId, order.invoiceNumber])
        assert.ok(!text.includes(value));
      order.version++;
      delete order.accessHold;
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await receipt.waitFor();
      await bill.waitFor();
      assert.equal(await page.getByText(new RegExp(proof)).count(), 0);
      assert.equal(await page.getByText(secret, { exact: true }).count(), 0);
      assert.deepEqual(errors, []);
      assert.deepEqual(
        writes,
        kind === "collectionHold"
          ? ["guest/restore", "guest/orders/" + id + "/proof"]
          : ["guest/orders/" + id + "/proof"],
      );
      await page.close();
      continue;
    }
    if (kind === "shop") {
      state = "offline";
      await page
        .getByText(/Status unknown/)
        .first()
        .waitFor();
      assert.equal(
        await page.evaluate(() => sessionStorage.getItem("nbbh:order")),
        id,
      );
      state = "ready";
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await page
        .getByText(/Status unknown/)
        .first()
        .waitFor({ state: "hidden" });
    }
    if (!kind.endsWith("Moved")) {
      state = kind === "collection" ? "expired" : "moved";
      await page.evaluate(() =>
        document.dispatchEvent(new Event("visibilitychange")),
      );
    }
    await receipt.waitFor({ state: "detached", timeout: 9000 });
    const privateState = await page.evaluate(() => ({
      text: document.body.textContent,
      reference: sessionStorage.getItem("nbbh:order"),
      family: sessionStorage.getItem("nbbh:familyOrders"),
      links: Array.from(document.links, (a) => a.href),
    }));
    for (const value of [
      id,
      secret,
      proof,
      order.receiptId,
      "Private class reader",
    ]) {
      assert.ok(
        !JSON.stringify(privateState).includes(value),
        "Cleared " + kind + " private data",
      );
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(
      writes,
      kind.startsWith("collection")
        ? ["guest/restore", "guest/orders/" + id + "/proof"]
        : kind === "closedMoved"
          ? ["guest/orders/" + id + "/restore-secret"]
        : kind === "shop" || kind === "shopMoved"
          ? ["guest/orders/" + id + "/proof"]
          : [],
    );
    await page.close();
  }
  console.log(
    "PASS 360px assisted access holds on both screens, family session expiry, transferred order, completed receipt recheck and temporary network failure",
  );
} finally {
  await browser.close();
}
