import { mockApiReply } from "./mock-api-reply.mjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(25000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const text = (name) => page.getByText(name, { exact: true });
  const refresh = button("Refresh");
  const downloads = page.getByRole("link", {
    name: "Download Excel",
    exact: true,
  });
  const errors = [],
    writes = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const delayed = Promise.withResolvers();
  let finance = 0,
    audit = 0,
    restock = 0,
    totals = 0,
    allocations = 0;
  await page.route("**/api/v1/**", (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.split("/api/v1/")[1];
    if (req.method() !== "GET") writes.push(path);
    const ok = (json) => route.fulfill({ json: mockApiReply(route, json) });
    const fail = () =>
      route.fulfill({ status: 503, json: mockApiReply(route, { code: "SUMMARY_UNAVAILABLE" }) });
    switch (path) {
      case "me":
        return ok({
          role: "ADMIN",
          userId: "admin",
          locations: ["A"],
          permissions: [],
          deviceId: "QA",
        });
      case "reports/shift-control": {
        finance++;
        if (finance === 2) return delayed.resolve(route);
        return ok({
          salesPaise: finance === 1 ? 67100 : 86500,
          cashPaise: 0,
          cardPaise: 0,
          costPaise: 0,
          reservedPickupPaise: 0,
          bank: {
            statementPaise: 0,
            bankPaise: 0,
            invalid: 0,
            openPayments: 0,
            openDebits: 0,
            matched: 0,
          },
          supplier: { payablePaise: 0, creditPaise: 0, advancePaise: 0 },
          items: [],
          counts: [],
          serverTime: new Date().toISOString(),
        });
      }
      case "audit":
        if (++audit === 2) return;
        return ok({ items: [{ action: "CHECK-" + audit }] });
      case "shortages":
        if (++restock === 2) return fail();
        return ok({ items: [{ id: "R1", sku: "DRAFT-" + restock }] });
      case "admin/school-results":
        return ok({
          items: [
            {
              loc: "RV",
              contribution: ++totals * 10000,
              margin: 10,
              sales: 100000,
              cost: 0,
              grossPaise: 100000,
              commission: 0,
              feesPaise: 0,
              estimatedPaise: 0,
              actualPaise: 0,
              overheadPaise: 0,
              afterOverheadPaise: 0,
              afterOverheadMargin: 0,
            },
          ],
        });
      case "costs/attribution":
        if (++allocations === 2) return fail();
        return ok({
          watermark: allocations,
          unallocatedPaise: 0,
          schools: ["RV"],
          estimates: [],
          sources: [],
          plans: [],
          bills: [],
          credits: [],
          purchases: [],
        });
      case "reports/sale-costs":
        return ok({ gaps: [], lines: [], purchases: [], requests: [] });
      case "reports/school-directory":
        return ok({ events: [], schools: [], links: [] });
      default:
        return fail();
    }
  });
  await page.goto("http://127.0.0.1:4101");
  await button("Finance").click();
  const old = text("₹671.00");
  await old.waitFor();
  await downloads.waitFor();
  await refresh.click();
  const held = await delayed.promise;
  assert.equal(
    await old.isVisible(),
    false,
    "Hide the old sales total as soon as a refresh starts",
  );
  assert.equal(await downloads.isVisible(), false);
  await held.abort();
  const warning = page.getByText(/Report unavailable/);
  await warning.waitFor();
  assert.equal(await old.isVisible(), false);
  assert.equal(await downloads.isVisible(), false);
  await text("School register").waitFor();
  await refresh.click();
  await text("₹865.00").waitFor();
  await downloads.waitFor();
  assert.equal(await warning.isVisible(), false);
  await button("Restock").click();
  await text("DRAFT-1").waitFor();
  await button("View supply plan").waitFor();
  await refresh.click();
  await warning.waitFor();
  assert.equal(await text("DRAFT-1").isVisible(), false);
  assert.equal(await button("View supply plan").isVisible(), false);
  await refresh.click();
  await text("DRAFT-3").waitFor();
  await button("Economics").click();
  const results = page.getByText(/School RV · Contribution/);
  await results.waitFor();
  assert.match(await results.innerText(), /₹100\.00/);
  await refresh.click();
  await warning.waitFor();
  assert.equal(await results.isVisible(), false);
  await refresh.click();
  await page.getByText(/School RV · Contribution ₹300\.00/).waitFor();
  await page.getByText(/Journal through #3/).waitFor();
  await button("Audit").click();
  await text("CHECK-1").waitFor();
  await refresh.click();
  await warning.waitFor();
  assert.equal(await text("CHECK-1").isVisible(), false);
  await refresh.click();
  await text("CHECK-3").waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(writes, []);
  console.log(
    "PASS report refresh hides stale totals, exports and plan actions, pairs Economics reads and recovers after a stalled Audit read",
  );
} finally {
  await browser.close();
}
