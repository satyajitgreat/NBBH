import { checkExplicitDecision } from "./explicit-decision.mjs";
import { chromium } from "playwright-core";
import fs from "node:fs";
import assert from "node:assert/strict";
if (process.env.APP_ENV !== "test") throw Error("isolated test only");
const users = JSON.parse(fs.readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
async function sign(id) {
  const p = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  p.setDefaultTimeout(18000);
  await p.goto("http://127.0.0.1:4101");
  await p.getByLabel("Staff ID").fill(id);
  await p.getByLabel("Password").fill(users[id]);
  await click(p, "Sign in");
  await p.getByText("Sign out").waitFor();
  return p;
}

try {
  const a = await sign("admin"),
    c = await sign("controller");
  await click(a, "Economics");
  const fill = (p, label, value) =>
    p.getByLabel(label, { exact: true }).fill(value);
  for (const [key, v] of Object.entries({
    "Bill reference": "CART101",
    Payee: "Goods courier",
    "Evidence ID": "DOC101",
    "Bill rupees": "75.25",
    "Bill reason": "Checked courier invoice",
  }))
    await fill(a, key, v);
  let originalKey;
  await a.route("**/costs/bills", async route => {
    originalKey = route.request().headers()["idempotency-key"];
    assert.ok((await route.fetch()).ok());
    await route.abort();
  }, { times:1 });
  await click(a, "Submit bill");
  await a.getByRole("alert").waitFor();
  const retry = a.waitForRequest(r => r.url().endsWith("/costs/bills"));
  await click(a, "Submit bill");
  assert.ok(originalKey);
  assert.equal((await retry).headers()["idempotency-key"], originalKey);
  await a.getByText("Awaiting independent review").waitFor();
  assert.equal(
    await a.getByRole("button", { name: "Approve CART101" }).count(),
    0,
  );
  await click(c, "Economics");
  await fill(c, "Decision on CART101", "Checked delivery record");
  await checkExplicitDecision(c.getByLabel("Decision on CART101"));
  await click(c, "Approve CART101");
  await c.getByText("controller · Checked delivery record").waitFor();
  await c.getByText(/CART101 .*POSTED/).waitFor();
  await click(a, "Refresh");
  await a
    .locator("option")
    .filter({ hasText: "Goods courier" })
    .waitFor({ state: "attached" });
  await a.getByLabel("Expense source").selectOption({ index: 1 });
  await fill(a, "Plan reference", "SCHOOL101");
  await fill(a, "Assignment reason", "Delivery for school A");
  await a.getByLabel("Category").selectOption("DELIVERY");
  await click(a, "Add destination");
  await a
    .getByRole("combobox", { name: "Destination", exact: true })
    .selectOption("A");
  await fill(a, "Share rupees", "70.00");
  await click(a, "Submit assignment");
  await a.getByText(/SCHOOL101 .*PENDING/).waitFor();
  await a.getByLabel("Expense source").selectOption({ index: 1 });
  await fill(a, "Plan reference", "OLD-DRAFT");
  await click(c, "Refresh");
  await fill(c, "Decision on SCHOOL101", "Delivery receipt checked");
  await click(c, "Approve SCHOOL101");
  await c.getByText(/SCHOOL101 .*ACTIVE/).waitFor();
  await click(a, "Refresh");
  await a.getByText(/Expense source changed/).waitFor();
  assert.equal(await a.getByLabel("Plan reference").count(), 0);
  await a.getByLabel("Expense source").selectOption({ index: 1 });
  assert.equal(await a.getByLabel("Plan reference").inputValue(), "");
  console.log("PASS bill retry and stale assignment invalidation");
  await c.getByText(/School A .*Contribution .*70.00/).waitFor();
  await c
    .getByText(/Unassigned expenses/)
    .filter({ hasText: "5.25" })
    .waitFor();
  console.log(
    "PASS independent expense and assignment review updates provisional school contribution and unallocated balance",
  );
} catch (e) {
  for (const ctx of browser.contexts())
    console.log((await ctx.pages()[0].locator("body").innerText()).slice(-850));
  throw e;
} finally {
  await browser.close();
}
