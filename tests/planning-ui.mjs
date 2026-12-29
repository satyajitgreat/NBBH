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
  p.setDefaultTimeout(10000);
  await p.goto("http://127.0.0.1:4101");
  await p.getByLabel("Staff ID").fill(id);
  await p.getByLabel("Password").fill(users[id]);
  await click(p, "Sign in");
  await p.getByText("Sign out").waitFor();
  return p;
}
try {
  const p = await sign("admin");
  await click(p, "Restock");
  await p.getByText("Estimate pupil demand").click();
  await p.getByLabel("Previous pupils").fill("100");
  await p.getByLabel("Retention %").fill("90");
  await p.getByLabel("New pupils").fill("11");
  const shares = p.getByLabel("Group percentages");
  await shares.fill("50,49");
  await click(p, "Calculate forecast");
  await p.getByText(/adding to 100/).waitFor();
  await shares.fill("50,50");
  await click(p, "Calculate forecast");
  await p.getByText("101 pupils expected").waitFor();
  await p.getByText("Group 1 · 51 pupils").waitFor();
  await p.getByText("Group 2 · 50 pupils").waitFor();
  console.log("PASS browser pupil forecast, invalid mix and rounding");
  const row = p
    .locator("div.box.stack")
    .filter({ has: p.getByText("BK10", { exact: true }) })
    .last();
  await click(row, "View supply plan");
  await row.getByLabel("Free stock target").fill("23");
  await row.getByLabel("Purchase pack size").fill("6");
  const future = (days) =>
    new Date(Date.now() + days * 86400000 + 19800000)
      .toISOString()
      .slice(0, 16);
  await row.getByLabel(/Needed by/).fill(future(4));
  await row.getByLabel("Planning reason").fill("Term opening forecast");
  await click(row, "Save draft settings");
  await row.getByText(/BK10 · shop · plan 2/).waitFor();
  await row.getByText("Recent changes and draft revisions").click();
  await row.getByText(/Term opening forecast/).waitFor();
  console.log("PASS browser restock target and planning history");
  for (
    let i = 0;
    i < 15 && !(await row.getByLabel("Supply source").count());
    i++
  ) {
    await p.waitForTimeout(250);
    await click(row, "Refresh supply plan");
  }
  await row.getByLabel("Supply source").selectOption("PURCHASE");
  await row.getByLabel("Expected arrival (IST)").fill(future(1));
  await row.getByLabel("Request reason").fill("Prepare for term");
  await click(row, "Submit requisition");
  await row.getByText(/Request submitted/).waitFor();
  const reviewer = await sign("controller");
  reviewer.on("dialog", (dialog) => dialog.accept());
  await click(reviewer, "Restock");
  await click(reviewer, "Refresh requisitions");
  await reviewer
    .getByLabel("Decision reason")
    .fill("Verified supplier and quantity");
  await reviewer.getByLabel("Decision reason").press("Enter");
  await click(reviewer, "Approve requisition");
  await click(reviewer, "Create approved purchase order");
  await reviewer.getByText(/BK10 · AWAITING RECEIPT/).waitFor();
  console.log(
    "PASS browser independent requisition approval and conversion to purchase",
  );
  await click(p, "Trade");
  await p.getByText("Record delivered order").click();
  for (const [label, value] of [
    ["Debtor ID", "School-A"],
    ["Invoice reference", "MULTI913"],
    ["Delivery evidence ID", "PROOF913"],
    ["Collection authority ID or NONE", "NONE"],
    ["Due date", "2030-01-01"],
  ])
    await p.getByLabel(label, { exact: true }).fill(value);
  await click(p, "Add credit title");
  for (const [n, sku] of ["BK2", "BK3"].entries()) {
    const line = p.getByRole("group", {
      name: "Title " + (n + 1),
      exact: true,
    });
    await line.getByLabel("SKU").fill(sku);
    await line.getByLabel("Units").fill("2");
    await line.getByLabel(/Sale per unit/).fill("100");
    await line.getByLabel(/Cost per unit/).fill("70");
  }
  await click(p, "Submit for review");
  await p.getByText(/School-A · MULTI913/).waitFor();
  await click(reviewer, "Trade");
  const doc = reviewer
    .locator("div.box.stack")
    .filter({ hasText: "MULTI913" })
    .last();
  await doc.getByText(/School-A · MULTI913/).waitFor();
  assert.equal(await doc.locator("span.line").count(), 2);
  await click(doc, "Approve delivery and post");
  await doc.getByText(/Outstanding.*400/).waitFor();
  await reviewer.getByLabel("Credit account").selectOption("School-A");
  await reviewer.getByText(/Posted debt.*Overdue/).waitFor();
  console.log(
    "PASS browser two-title routed credit invoice and independent posting",
  );
} finally {
  await browser.close();
}
