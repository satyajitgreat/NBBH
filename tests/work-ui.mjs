import { interrupt } from "./interrupted-post.mjs";
import { chromium } from "playwright-core";
import fs from "node:fs";
import Excel from "exceljs";
import assert from "node:assert/strict";
if (process.env.APP_ENV !== "test") throw Error("isolated test only");
const users = JSON.parse(fs.readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
const recover = (page, path, label, desk) =>
  interrupt(
    page,
    path,
    page.getByRole("button", { name: label, exact: true }),
    "Retry " + desk + " action",
  );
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

import { verifyPacked } from "./openings.mjs";
import { call } from "../packages/api-client/index.ts";
const base = "http://127.0.0.1:4100";
const api = async (userId, op, body, row = {}) => {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return call(op, { base, token, body, id: row.id, version: row.version });
};
const date = (n) => new Date(Date.now() + n * 86400000);
const local = (n) =>
  new Date(date(n).getTime() + 19800000).toISOString().slice(0, 16);
try {
  const po = await api("admin", "purchase", {
    reference: "UI914",
    destination: "shop",
    skuId: "BK20",
    publisher: "P21",
    quantity: 12,
    expectedAt: date(5).toISOString(),
  });
  await api("controller", "signPurchase", {}, po);
  const a = await sign("admin"),
    c = await sign("controller"),
    b = await sign("bags");
  c.on("dialog", (d) =>
    d.accept(d.type() === "prompt" ? "Hold customer order" : undefined),
  );
  b.on("dialog", (d) => d.accept());
  await click(a, "Stock control");
  await a.getByText("Change supplier commitment").click();
  await a.getByLabel(/Revised total for BK20/).fill("9");
  await a.getByLabel("Supplier amendment reference").fill("AMEND-UI");
  await a.getByLabel("Amendment reason").fill("Supplier confirmed nine copies");
  await recover(a, "procurement/*/amend", "Submit amendment", "stock");
  await a.getByText("Amendment awaiting independent review.").waitFor();
  await click(c, "Stock control");
  await c.getByText(/Supplier adjustments.*1 awaiting/).click();
  const group = c.locator("article").filter({ hasText: "AMEND-UI" });
  await group.getByText(/12 → 9/).waitFor();
  const review = group
    .locator("form")
    .filter({ hasText: "Approve adjustment" });
  await review.getByLabel("Reason").fill("Checked evidence");
  await click(review, "Approve adjustment");
  await c.getByText(/AMENDMENT.*POSTED/).waitFor();
  console.log(
    "PASS browser supplier quantity amendment and independent review",
  );
  await click(b, "Packing bench");
  await b.getByText("Packing requests", { exact: true }).click();
  await b.getByLabel("School recipe").selectOption("A-5-Hindi");
  await b.getByLabel("Target including ready bags").fill("2");
  await click(b, "Add recipe");
  await b.getByLabel("School recipe").last().selectOption("A-5-Bengali");
  await b.getByLabel("Target including ready bags").last().fill("1");
  await b.getByLabel("Batch request reference").fill("BATCH-UI");
  await b.getByLabel("Pack before (IST)").fill(local(2));
  await b.getByLabel("Batch justification").fill("School opening");
  await recover(b, "packing-requests", "Request packing", "packing");
  await b.getByText(/BATCH-UI.*SUBMITTED/).waitFor();
  await c.getByText("Packing requests", { exact: true }).click();
  await click(c, "Refresh packing requests");
  await c.getByLabel("Review note").fill("Checked assembly");
  await c.getByLabel("Review note").press("Enter");
  await recover(c, "packing-requests/*/review", "Approve packing", "stock");
  await c.getByText(/BATCH-UI.*APPROVED/).waitFor();
  await click(b, "Refresh packing requests");
  await recover(b, "packing-requests/*/seal", "Seal approved batch", "packing");
  await b.getByText(/BATCH-UI.*PACKED/).waitFor();
  const [slip] = await Promise.all([
    b.waitForEvent("download"),
    b.getByRole("link", { name: "Download packing slip" }).click(),
  ]);
  assert.match(slip.suggestedFilename(), /^PACK-\d+\.xlsx$/);
  assert.equal(await b.locator(".bag-label").count(), 3);
  const [batch] = (await api("bags", "packingRequests")).items;
  await verifyPacked(
    (op, body, row) => api("admin", op, body, row),
    ...batch.bags.map((x) => x.id),
  );
  console.log(
    "PASS browser request packing, approve independently, seal and display three labels for two recipes",
  );
  await click(a, "Trade");
  await a.getByText("Record delivered order").click();
  await a.getByLabel("Prepare quotation before delivery").check();
  for (const [label, value] of [
    ["Debtor ID", "School-A"],
    ["Quotation reference", "Q-UI"],
    ["Commercial terms", "Delivered to school"],
    ["Quote valid until (IST)", local(2)],
    ["Collection authority ID or NONE", "NONE"],
    ["Due date", local(20).slice(0, 10)],
    ["SKU", "BK2"],
    ["Units", "2"],
  ])
    await a.getByLabel(label, { exact: true }).fill(value);
  await a.getByLabel(/Sale per unit/).fill("120");
  await a.getByLabel(/Cost per unit/).fill("80");
  await click(a, "Submit credit quotation");
  await a.getByText("Credit quotations", { exact: true }).click();
  await a.getByText(/Q-UI.*SUBMITTED/).waitFor();
  await click(c, "Trade");
  await c.getByText("Credit quotations", { exact: true }).click();
  await c.getByLabel("Review note").fill("Terms checked");
  await recover(
    c,
    "credit-quotes/*/review",
    "Approve quotation",
    "credit quotation",
  );
  const [quote] = await Promise.all([
    c.waitForEvent("download"),
    c.getByRole("link", { name: "Download customer quotation" }).click(),
  ]);
  assert.match(quote.suggestedFilename(), /^QUOTE-\d+\.xlsx$/);
  const workbook = new Excel.Workbook();
  await workbook.xlsx.readFile(await quote.path());
  assert.equal(workbook.worksheets.length, 1);
  const [customer] = workbook.worksheets;
  assert.equal(customer.state, "visible");
  const cells = customer.getSheetValues().filter(Boolean);
  assert.deepEqual(cells.find((row) => row[1] === "BK2").slice(1, 5), [
    "BK2",
    2,
    120,
    240,
  ]);
  assert.equal(cells.find((row) => row[1] === "Total INR")[2], 240);
  assert.ok(cells.flat().includes("Delivered to school"));
  assert.ok(
    !cells.flat().some((value) => [80, 160, 8000, 16000].includes(value)),
  );
  assert.doesNotMatch(
    JSON.stringify(cells),
    /cost|profit|margin|terms checked|NONE/i,
  );
  console.log(
    "PASS downloaded customer quotation includes the sales total and omits unit cost and internal review notes",
  );
  await c.getByLabel("Customer PO reference").fill("BUY-UI");
  await c.getByLabel("Acceptance evidence").fill("Customer signed");
  await recover(
    c,
    "credit-quotes/*/accept",
    "Record customer PO",
    "credit quotation",
  );
  await recover(
    c,
    "credit-quotes/*/reserve",
    "Reserve order",
    "credit quotation",
  );
  await c.getByText(/Q-UI.*RESERVED/).waitFor();
  await c.getByLabel(/Deliver BK2/).fill("1");
  await c.getByLabel("Delivered invoice reference").fill("DEL-UI");
  await c.getByLabel("Delivery proof reference").fill("POD-UI");
  await recover(
    c,
    "credit-quotes/*/delivery",
    "Prepare delivery for independent posting",
    "credit quotation",
  );
  await c.getByText(/Q-UI.*PARTIAL/).waitFor();
  await c.getByLabel(/Deliver BK2 · 1 remaining/).waitFor();
  const [dc] = await Promise.all([
    c.waitForEvent("download"),
    c.getByRole("link", { name: "Download challan DEL-UI" }).click(),
  ]);
  assert.match(dc.suggestedFilename(), /^DC-\d+-\d+\.xlsx$/);
  await c.getByText(/School-A · DEL-UI/).waitFor();
  await c.getByText("Awaiting independent approval").waitFor();
  console.log(
    "PASS browser quotation through credit reservation, partial delivery and challan",
  );
  const reason = "Customer stock checked";
  const draft = await api("admin", "quoteCredit", {
    reference: "WHO-UI",
    debtor: "Bookseller-A",
    channel: "WHOLESALE",
    authority: "NONE",
    reason,
    expires: date(2).toISOString(),
    dueDate: date(20).toISOString().slice(0, 10),
    lines: [
      { skuId: "BK1", quantity: 3, unitPaise: 17000000, costPaise: 7000 },
      { skuId: "BK5", quantity: 1, unitPaise: 10000, costPaise: 7000 },
    ],
  });
  const signed = await api(
    "controller",
    "quoteDecision",
    { approve: true, reason },
    draft,
  );
  await api(
    "admin",
    "acceptCreditQuote",
    { customerOrder: "PO-WHO-UI", reason },
    signed,
  );
  await click(a, "Refresh credit quotations");
  const order = (page) => page.locator("article").filter({ hasText: "WHO-UI" });
  const maker = order(a),
    reviewer = order(c);
  await maker.getByText("Request credit exception", { exact: true }).click();
  await maker.getByLabel("Exception expiry (IST)").fill(local(1));
  await maker.getByLabel("Exception justification").fill(reason);
  await maker.getByLabel(/Additional credit limit/).fill("10100.000");
  await click(maker, "Submit exception");
  await a.getByText("Enter rupees with up to two decimal places.").waitFor();
  await maker.getByLabel(/Additional credit limit/).fill("10100");
  await recover(
    a,
    "credit-quotes/*/exceptions",
    "Submit exception",
    "credit quotation",
  );
  await maker.getByText(/WHO-UI.*CREDIT_REVIEW/).waitFor();
  await click(c, "Refresh credit quotations");
  await reviewer
    .getByLabel("Exception decision reason")
    .fill("Verified authorised order");
  await reviewer.getByLabel("Exception decision reason").press("Enter");
  await click(reviewer, "Approve credit exception");
  await reviewer.getByText(/WHO-UI.*CREDIT_APPROVED/).waitFor();
  await click(a, "Refresh credit quotations");
  await maker.getByText("Reserve selected copies", { exact: true }).click();
  await maker.getByLabel("Reserve BK1").fill("1");
  await maker.getByLabel("Allocation reason").fill(reason);
  await click(maker, "Hold selected copies");
  await maker.getByText(/WHO-UI.*RESERVED/).waitFor();
  await maker.getByLabel("Delivered invoice reference").fill("CARTON-UI");
  await maker.getByLabel("Delivery proof reference").fill("POD-CARTON");
  await click(maker, "Add carton");
  await maker.getByLabel("Carton ID 1").fill("BOX-UI");
  await maker.getByLabel("Carton 1 · BK1").fill("1");
  await maker.getByLabel("Carton 1 · BK5").fill("1");
  await click(maker, "Prepare delivery for independent posting");
  await maker.getByText(/WHO-UI.*PARTIAL/).waitFor();
  await maker.getByText(/Carton BOX-UI/).waitFor();
  console.log(
    "PASS browser wholesale exception, independent approval, short allocation and mixed carton",
  );
} finally {
  await browser.close();
}
