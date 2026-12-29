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
  page.setDefaultTimeout(16000);
  const school = "RV",
    day = "2026-12-22";
  const expected = { location: school, start: day, end: day };
  const requests = [],
    writes = [];
  await page.route("**/api/v1/**", (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (req.method() !== "GET") writes.push(url.pathname);
    if (url.pathname === "/api/v1/me")
      return route.fulfill({
        json: mockApiReply(route, {
          userId: "admin",
          role: "ADMIN",
          deviceId: "QA",
          locations: ["A"],
          permissions: [],
        }),
      });
    if (url.pathname === "/api/v1/reports/school-register") {
      requests.push(Object.fromEntries(url.searchParams));
      if (requests.length === 3) return route.abort();
      if (requests.length === 5) return;
      return route.fulfill({
        json: mockApiReply(route, {
          schools: ["A", school],
          days: [
            {
              school,
              day,
              sunday: false,
              classes: [],
              byClass: [{ label: "LKG", full: 1, partial: 0 }],
              full: 1,
              partial: 0,
              loose: 0,
              cash: requests.length < 4 ? 40000 : 60000,
              card: 0,
              refunds: 0,
              cancellations: 20000,
            },
          ],
        }),
      });
    }
    // The parent's finance summary is independent of the register.
    return route.fulfill({
      status: 503,
      json: mockApiReply(route, { code: "SUMMARY_UNAVAILABLE" }),
    });
  });
  await page.goto("http://127.0.0.1:4101");
  await page.getByRole("button", { name: "Finance", exact: true }).click();
  const summary = page.getByText("School register", { exact: true });
  await summary.click();
  const panel = page.locator("details").filter({ has: summary }).last();
  const load = panel.getByRole("button", { name: "Load school register" });
  const download = panel.getByRole("link", {
    name: "Download school register",
  });
  const filter = panel.getByLabel("School event");
  const start = panel.getByLabel("From date (IST)");
  const end = panel.getByLabel("Through date (IST)");
  const totals = panel.locator("tfoot");
  await download.waitFor();
  await filter.selectOption(school);
  assert.equal(await download.count(), 0);
  await start.fill(day);
  await end.fill(day);
  await load.click();
  await download.waitFor();
  assert.deepEqual(requests[1], expected);
  assert.match(await totals.innerText(), /₹200\.00$/);
  await load.click();
  await panel.getByRole("alert").waitFor();
  assert.equal(
    await download.count(),
    0,
    "A failed reload must remove the previous workbook link",
  );
  assert.equal(await totals.count(), 0);
  assert.equal(await filter.inputValue(), school);
  assert.equal(await start.inputValue(), day);
  assert.equal(await end.inputValue(), day);
  await load.click();
  await download.waitFor();
  assert.match(await totals.innerText(), /₹400\.00$/);
  assert.deepEqual(
    Object.fromEntries(
      new URL(await download.getAttribute("href"), page.url()).searchParams,
    ),
    expected,
  );
  const table = panel.getByRole("region", { name: "Daily school activity" });
  await table.focus();
  assert.ok(await table.evaluate((el) => document.activeElement === el));
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await load.click();
  await panel.getByRole("alert").waitFor({ timeout: 30000 });
  assert.equal(await download.count(), 0);
  assert.ok(await load.isEnabled());
  await load.click();
  await download.waitFor();
  assert.deepEqual(requests.slice(1), Array(5).fill(expected));
  assert.deepEqual(writes, []);
  console.log(
    "PASS phone register filters, lost response, bounded retry, keyboard access, refund totals and current export",
  );
} finally {
  await browser.close();
}
