import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { call } from "../packages/api-client/index.ts";
import {
  selectionTotals,
  initialExclusions,
} from "../apps/customer/selection.ts";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
const users = JSON.parse(readFileSync(".local/test/users.json"));
const { token } = await call("login", {
  base,
  body: { userId: "admin", password: users.admin },
});
const read = (op) => call(op, { token, base });
const suffix = randomUUID().slice(0, 7).toUpperCase();
const grade = "G" + suffix,
  school = "S" + suffix;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const button = (p, name) => p.getByRole("button", { name, exact: true });
const currency = (n) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(n / 100);
async function open(userId) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(20000);
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill(userId);
  await page.getByLabel("Password").fill(users[userId]);
  await button(page, "Sign in").click();
  await button(page, "Booklists").click();
  return page;
}
async function interrupt(page, path, trigger, retryLabel) {
  const pattern = "**/api/v1/admin/" + path;
  const calls = [];
  await page.route(pattern, async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const response = await route.fetch();
    calls.push({
      key: request.headers()["idempotency-key"],
      body: request.postDataJSON(),
      version: request.headers()["if-match"],
      status: response.status(),
      id: (await response.json()).id,
    });
    if (calls.length === 1) return route.abort();
    await route.fulfill({ response });
  });
  await Promise.all([
    page.waitForEvent("requestfailed", {
      predicate: (r) => r.method() === "POST",
    }),
    trigger.click(),
  ]);
  assert.equal(calls[0].status, 200);
  assert.ok(calls[0].key && calls[0].id);
  const retry = button(page, retryLabel);
  assert.equal(
    await page
      .locator("form[data-intent], form[data-signature], form[data-key]")
      .count(),
    0,
    "Keep booklist details, school agreement terms and command keys off form attributes",
  );
  await retry.waitFor();
  assert.ok(await trigger.isDisabled());
  await Promise.all([page.waitForResponse(pattern), retry.click()]);
  assert.deepEqual(calls, [calls[0], calls[0]]);
  await page.unroute(pattern);
  return calls[0].id;
}
try {
  const maker = await open("admin");
  await button(maker, "New booklist").click();
  await maker.getByLabel("School event").selectOption("B");
  await maker.getByLabel("Academic year").fill("2026-27");
  await maker.getByLabel("Class name").fill(grade);
  await maker.getByText("Paste spreadsheet rows", { exact: true }).click();
  await maker
    .getByLabel("Spreadsheet rows")
    .fill("BK3\t2\tSchool edition\tno\nBK4\t3\tExtra workbook\tyes");
  maker.once("dialog", (d) => d.accept());
  await button(maker, "Use pasted rows").click();
  await maker.getByLabel("SKU 2").waitFor();
  await maker.getByLabel("Proposal reason").fill("Checked the school list");
  const recipeId = await interrupt(
    maker,
    "curriculum",
    button(maker, "Submit booklist"),
    "Retry booklist action",
  );
  await maker.getByText(/Booklist submitted/).waitFor();
  const list = (await read("curriculum")).proposals.find(
    (p) => p.id === recipeId,
  ).detail;
  const excluded = initialExclusions(list);
  assert.deepEqual(excluded, ["BK4"]);
  const required = selectionTotals(list.items, excluded);
  const all = selectionTotals(list.items, []);
  assert.deepEqual([required.copies, required.skipped, all.copies], [2, 3, 5]);
  const checker = await open("controller");
  const proposal = checker.locator("section").filter({ hasText: grade });
  await proposal
    .getByText("Base set " + currency(required.total), { exact: true })
    .waitFor();
  await proposal
    .getByText("Optional items " + currency(required.skippedPaise), {
      exact: true,
    })
    .waitFor();
  await proposal
    .getByText("With all optional items " + currency(all.total), {
      exact: true,
    })
    .waitFor();
  await proposal.getByRole("combobox").selectOption("yes");
  await proposal
    .getByLabel("Review reason")
    .fill("Confirmed optional titles and copies");
  checker.once("dialog", (d) => d.accept());
  await interrupt(
    checker,
    "curriculum/*/decision",
    button(proposal, "Confirm booklist decision"),
    "Retry booklist action",
  );
  await checker.getByText("Booklist published.").waitFor();
  const catalogue = await read("curriculum");
  assert.equal(catalogue.recipes.filter((r) => r.id === recipeId).length, 1);
  const guest = async (op, body, row = {}) =>
    call(op, {
      base,
      token: owner,
      body,
      id: row.id,
      version: row.version,
    });
  const { token: owner } = await call("guestSession", { base });
  const draft = await guest("draft", { eventId: "B" });
  const quote = await guest("estimate", { recipeId, exclude: excluded }, draft);
  assert.equal(quote.totalPaise, required.total);
  await guest("withdraw", { reason: "Completed synthetic price check" }, quote);
  console.log(
    "PASS two required and three optional copies agree with the family estimate after two interrupted actions",
  );

  await button(maker, "School setup").click();
  await button(maker, "Add school").click();
  await maker.getByLabel("School name").fill("Test school " + suffix);
  await maker.getByLabel("Permanent school code").fill(school);
  await maker.getByLabel("Commission on books").fill("15");
  await maker.getByLabel("Expense per order").fill("25.50");
  await maker
    .getByLabel("Agreement reference or reason")
    .fill("Checked test terms");
  const termsCheck = maker.getByLabel(/I checked the campus/);
  await termsCheck.check();
  await maker.getByLabel("Commission on books").fill("12");
  assert.equal(await termsCheck.isChecked(), false);
  await maker.getByLabel("Commission on books").fill("15");
  await termsCheck.check();
  maker.once("dialog", (d) => d.accept());
  const id = await interrupt(
    maker,
    "school-setup",
    button(maker, "Submit for independent review"),
    "Retry school setup action",
  );
  await maker.getByText(/Sent to the review queue/).waitFor();
  const proposals = (await read("schoolSetup")).requests.filter(
    (p) => p.code === school,
  );
  assert.equal(proposals.length, 1);
  assert.deepEqual(
    [proposals[0].id, proposals[0].commissionBps, proposals[0].expensePaise],
    [id, 1500, 2550],
  );
  await button(checker, "School setup").click();
  const schoolForm = checker.locator("form").filter({ hasText: school });
  await schoolForm.getByLabel("Decision").selectOption("approve");
  await schoolForm.getByLabel("Review note").fill("Verified school terms");
  const decisionCheck = schoolForm.getByLabel(/I checked this proposal/);
  await decisionCheck.check();
  await schoolForm.getByLabel("Decision").selectOption("decline");
  assert.equal(await decisionCheck.isChecked(), false);
  await schoolForm.getByLabel("Decision").selectOption("approve");
  await decisionCheck.check();
  let approvals = 0;
  checker.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/decision")) approvals++;
  });
  await checker.route("**/api/v1/admin/school-setup", (r) => r.abort(), {
    times: 1,
  });
  checker.once("dialog", (d) => d.accept());
  await button(schoolForm, "Record decision").click();
  await checker.getByText(/School setup action saved.*Refresh/).waitFor();
  assert.ok(await button(schoolForm, "Record decision").isDisabled());
  await button(checker, "Refresh").click();
  await schoolForm.waitFor({ state: "detached" });
  assert.equal(approvals, 1);
  const schools = (await read("schoolSetup")).schools.filter(
    (s) => s.id === school,
  );
  assert.equal(schools.length, 1);
  assert.equal(schools[0].active, false);
  console.log(
    "PASS one school at 15% with ₹25.50 expense, one independent approval and intake paused after read failure",
  );
} finally {
  for (const page of browser.contexts().flatMap((ctx) => ctx.pages()))
    await page.unrouteAll({ behavior: "wait" });
  await browser.close();
}
