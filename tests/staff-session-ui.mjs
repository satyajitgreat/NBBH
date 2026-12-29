import { mockApiReply } from "./mock-api-reply.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const url = "http://127.0.0.1:4101";
const me = "**/api/v1/me";
const button = (p, name) => p.getByRole("button", { name, exact: true });
const visibleAgain = (page) =>
  page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
const settled = (page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
async function login(page, id) {
  await page.getByLabel("Staff ID").fill(id);
  await page.getByLabel("Password").fill(users[id]);
  const [info] = await Promise.all([
    page.waitForResponse(me),
    button(page, "Sign in").click(),
  ]);
  await button(page, "Sign out").waitFor();
  assert.equal(info.status(), 200);
  return info.json();
}

try {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  await page.goto(url);
  const problems = [];
  const details = await login(page, "admin");
  await button(page, "Quotation simulator").click();
  // A change of responsibility may keep the same staff ID. Simulate only
  // a reduction in permissions in the next session check.
  await page.route(me, (route) => route.fulfill({
    json: mockApiReply(route, { ...details, role: "MANAGER", permissions: [] }),
  }));
  const [restricted] = await Promise.all([page.waitForResponse(me), visibleAgain(page)]);
  await restricted.finished();
  await settled(page);
  if (await button(page, "Quotation simulator").isVisible() || await page.locator(".qs").isVisible())
    problems.push("Previous admin desk remains visible after role change");
  await page.unroute(me);
  await page.reload();
  await button(page, "Quotation simulator").waitFor();

  // A check started by the previous operator fails after the next person
  // signs in. This response must never change the new operator's session.
  const blocked = Promise.withResolvers();
  await page.route(me, (route) => blocked.resolve(route), { times: 1 });
  await Promise.all([page.waitForRequest(me), visibleAgain(page)]);
  const prior = await blocked.promise;
  await button(page, "Sign out").click();
  await login(page, "manager");
  await page.getByText(/manager · MANAGER/).waitFor();
  await prior.abort();
  await prior.request().response();
  await settled(page);
  if (!(await page.getByText(/manager · MANAGER/).isVisible()))
    problems.push("A late session check signed out the next operator");
  assert.equal(await button(page, "Quotation simulator").count(), 0);
  assert.deepEqual(problems, []);
  console.log("PASS staff scope refresh and late request after account change");

  const other = await context.newPage();
  other.setDefaultTimeout(25000);
  await other.goto(url);
  await other.getByText(/manager · MANAGER/).waitFor();
  await button(page, "Sign out").click();
  await Promise.all([page, other].map((p) => p.getByLabel("Staff ID").waitFor()));
  await login(other, "admin");
  await button(page, "Quotation simulator").click();
  await page.locator(".qs").waitFor();
  await button(other, "Sign out").click();
  await Promise.all([page, other].map((p) => p.getByLabel("Staff ID").waitFor()));
  for (const p of [page, other]) {
    assert.equal(await button(p, "Quotation simulator").count(), 0);
    assert.equal(await p.locator(".qs").count(), 0);
  }
  console.log("PASS two staff tabs discard the previous desk on sign-out");
} finally {
  await browser.close();
}
