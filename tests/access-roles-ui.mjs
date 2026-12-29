import { mockApiReply } from "./mock-api-reply.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const recovery = (id, proposer, pieces) => ({
    id,
    locationId: "A",
    userId: "offline" + id,
    skuId: "BK6",
    remaining: 2,
    quantity: 2,
    shiftId: id,
    nextSequence: 1,
    state: "QUARANTINED",
    expiresAt: "2026-01-01T00:00:00Z",
    recovery: {
      id,
      proposer,
      evidence: {
        reason: "Synthetic evidence",
        cashPaise: 2000,
        deviceSecured: true,
        entries: [],
        counts: [2],
        pieces,
      },
    },
  });
  const counted = [{ valuePaise: 2000, quantity: 1 }];
  const writes = [];
  await page.route("**/api/v1/admin/staff**", (route) => {
    if (route.request().method() !== "GET") {
      writes.push("staff");
      return route.abort();
    }
    const { searchParams: q } = new URL(route.request().url());
    const page = Number(q.get("page") ?? "1");
    const scope = q.get("scope") ?? "all";
    const term = q.get("q") ?? "";
    if (term === "network") return route.abort();
    const admin = {
      id: "one",
      userId: "admin",
      locationId: "A",
      role: "ADMIN",
      status: "USED",
      paired: true,
    };
    const other = {
      id: "two",
      userId: "distributor",
      locationId: "B",
      role: "WAREHOUSE",
      status: "USED",
      paired: true,
    };
    const bounced = {
      ...other,
      id: "three",
      userId: "packing",
      status: "BOUNCED",
      paired: false,
    };
    const disabled = {
      ...other,
      id: "four",
      userId: "retired",
      status: "DISABLED",
    };
    const items = [
      [admin, "active"],
      [other, "active"],
      [bounced, "pending"],
      [disabled, "closed"],
    ]
      .filter(
        ([row, stage]) =>
          (scope === "all" || scope === stage) && row.userId.includes(term),
      )
      .map(([row]) => row);
    return route.fulfill({
      json: mockApiReply(route, {
        items: items.slice(page - 1, page),
        page,
        hasMore: items.length > page,
      }),
    });
  });
  let offlineReads = 0;
  await page.route("**/api/v1/admin/offline**", (route) => {
    offlineReads++;
    if (route.request().method() !== "GET") {
      writes.push("offline");
      return route.abort();
    }
    return route.fulfill({
      json: mockApiReply(route, {
        conflicts: [],
        items: [
          recovery("maker", "admin", counted),
          recovery("legacy", "other"),
          recovery("review", "other", counted),
          {...recovery("pending", "admin", counted), recovery:null},
        ],
      }),
    });
  });
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill("admin");
  await page.getByLabel("Password").fill(users.admin);
  await button(page, "Sign in").click();
  await button(page, "Staff access").click();
  const card = (id) =>
    page.locator("div.box").filter({
      has: page.locator("strong").filter({ hasText: "offline" + id }),
    });
  await card("maker").waitFor();
  const pending = card("pending");
  const verified = pending.getByLabel(/All receipts, cash, seals/);
  await verified.check();
  await pending.getByLabel(/Phone physically secured/).check();
  assert.equal(await verified.isChecked(), false);
  await verified.check();
  await pending.getByLabel(/remaining after all sales/).fill("1");
  assert.equal(await verified.isChecked(), false);
  await verified.check();
  await pending.getByLabel(/Private recovery records/).fill("[]");
  assert.equal(await verified.isChecked(), false);
  await verified.check();
  await pending.getByLabel(/pieces$/).first().fill("1");
  assert.equal(await verified.isChecked(), false);
  console.log("PASS changes to lost-device evidence and counts require renewed verification");
  const decision = "Approve recovery and close drawer",
    decline = "Decline and retain quarantine";
  assert.equal(
    await button(card("maker"), decision).count(),
    0,
    "The proposer cannot approve their own recovery",
  );
  assert.equal(await button(card("maker"), decline).count(), 0);
  assert.equal(
    await button(page, "Revoke access").count(),
    0,
    "No self-revocation",
  );
  assert.equal(
    await button(card("legacy"), decision).count(),
    0,
    "Old records without a cash count require a new proposal",
  );
  assert.ok(await button(card("legacy"), decline).isEnabled());
  assert.ok(await button(card("review"), decision).isEnabled());
  const priorReads = offlineReads;
  const search = page.getByLabel("Find staff", { exact: true });
  const apply = button(page, "Search staff");
  const next = button(page, "Next staff");
  const previous = button(page, "Previous staff");
  const revoke = button(page, "Revoke access");
  const filter = page.getByRole("combobox", {
    name: "Access status",
    exact: true,
  });
  const status = page
    .getByRole("search", { name: "Staff directory" })
    .getByRole("status");
  await page.getByLabel("Find offline conflict").fill("drawer draft");
  await next.click();
  await page.getByText("distributor · WAREHOUSE · B").waitFor();
  assert.match(await status.innerText(), /Page 2/);
  assert.ok(await revoke.isEnabled());
  await search.fill("network");
  assert.ok(await revoke.isDisabled());
  assert.ok(await previous.isDisabled());
  await apply.click();
  await page.locator("p.error[role=alert]").waitFor();
  assert.match(await status.innerText(), /Page 2/);
  assert.ok(await revoke.isDisabled());
  await search.fill("packing");
  await filter.selectOption("pending");
  await apply.click();
  await page.getByText("packing · WAREHOUSE · B").waitFor();
  assert.match(
    await status.innerText(),
    /Page 1 · pending · Matching “packing”/,
  );
  assert.equal(await next.count(), 0);
  assert.ok(await button(page, "Invalidate and requeue").isEnabled());
  await search.fill("");
  await filter.selectOption("closed");
  await apply.click();
  await page.getByText("retired · WAREHOUSE · B").waitFor();
  assert.equal(await revoke.count(), 0);
  await button(page, "Clear staff filters").click();
  await next.click();
  await previous.click();
  await page.getByText("admin · ADMIN · A").waitFor();
  assert.equal(
    await page.getByLabel("Find offline conflict").inputValue(),
    "drawer draft",
  );
  assert.equal(offlineReads, priorReads);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  console.log(
    "PASS mobile staff directory pagination, status and search, interrupted search and independent offline work",
  );
  assert.deepEqual(writes, []);
  console.log(
    "PASS staff controls distinguish own recovery, legacy cash evidence and independent review",
  );
} finally {
  await browser.close();
}
