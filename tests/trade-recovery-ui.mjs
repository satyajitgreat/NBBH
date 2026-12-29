import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { interrupt } from "./interrupted-post.mjs";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const root = randomUUID().slice(0, 8).toUpperCase();
const tradeRef = "TR-" + root,
  bankRef = "BANK-" + root,
  quoteRef = "QU-" + root;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const button = (page, name) => page.getByRole("button", { name, exact: true });
const recover = (page, path, trigger) =>
  interrupt(page, path, trigger, "Retry trade action");
const invoice = (page) =>
  page
    .locator("div.box.stack")
    .filter({
      has: page.getByRole("heading", {
        name: "School-A · " + tradeRef,
        exact: true,
      }),
    });
async function sign(userId) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(20000);
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill(userId);
  await page.getByLabel("Password").fill(users[userId]);
  await button(page, "Sign in").click();
  await button(page, "Trade").click();
  return page;
}
try {
  const maker = await sign("admin");
  await maker.getByText("Record delivered order", { exact: true }).click();
  const entry = maker
    .locator("details")
    .filter({ hasText: "Record delivered order" })
    .first();
  async function fill() {
    for (const [name, value] of [
      ["Debtor ID", "School-A"],
      ["Collection authority ID or NONE", "NONE"],
      [
        "Due date",
        new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      ],
      ["SKU", "BK2"],
      ["Units", "2"],
    ])
      await entry.getByLabel(name, { exact: true }).fill(value);
    await entry.getByLabel(/Sale per unit/).fill("120.50");
    await entry.getByLabel(/Cost per unit/).fill("80");
  }
  await fill();
  await entry.getByLabel("Invoice reference").fill(tradeRef);
  await entry.getByLabel("Delivery evidence ID").fill("POD-" + root);
  const id = await recover(maker, "trade", button(entry, "Submit for review"));
  await invoice(maker).getByText("Awaiting independent approval").waitFor();
  assert.equal(
    await button(invoice(maker), "Approve delivery and post").count(),
    0,
  );
  const reviewer = await sign("controller");
  reviewer.on("dialog", (dialog) => dialog.accept());
  await recover(
    reviewer,
    "trade/" + id + "/confirm",
    button(invoice(reviewer), "Approve delivery and post"),
  );
  await invoice(reviewer)
    .getByText(/Outstanding.*241\.00/)
    .waitFor();
  await button(maker, "Refresh").click();
  await invoice(maker).getByText("Report settlement", { exact: true }).click();
  const settlement = invoice(maker)
    .locator("form")
    .filter({ hasText: "Request verification" });
  await settlement.getByRole("combobox").selectOption("BANK");
  await settlement.getByLabel(/Amount/).fill("241");
  await settlement.getByLabel("Reference", { exact: true }).fill(bankRef);
  await settlement.getByLabel("Evidence ID").fill("PROOF-" + root);
  const collection = await recover(
    maker,
    "trade/" + id + "/collections",
    button(settlement, "Request verification"),
  );
  await maker.getByText(bankRef, { exact: true }).first().waitFor();
  await button(reviewer, "Refresh").click();
  const item = reviewer
    .locator("div.box")
    .filter({ has: reviewer.getByText(bankRef, { exact: true }) })
    .filter({ has: button(reviewer, "Verify settlement") })
    .last();
  await recover(
    reviewer,
    "collections/" + collection + "/verify",
    button(item, "Verify settlement"),
  );
  await invoice(reviewer)
    .getByText(/Outstanding[^·]*₹0\.00/)
    .waitFor();
  assert.equal(await invoice(reviewer).count(), 1);
  console.log(
    "PASS one trade invoice and independently verified ₹241 settlement after four lost acknowledgements",
  );
  await entry.getByLabel("Prepare quotation before delivery").check();
  await fill();
  await entry.getByLabel("Quotation reference").fill(quoteRef);
  await entry.getByLabel("Commercial terms").fill("For school pickup");
  await entry
    .getByLabel("Quote valid until (IST)")
    .fill(new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 16));
  await recover(
    maker,
    "credit-quotes",
    button(entry, "Submit credit quotation"),
  );
  await maker.getByText("Credit quotations", { exact: true }).click();
  await maker.getByText(new RegExp(quoteRef + ".*SUBMITTED")).waitFor();
  assert.equal(
    await maker.locator("article").filter({ hasText: quoteRef }).count(),
    1,
  );
  console.log("PASS interrupted credit quotation recovered a single draft");
} finally {
  await browser.close();
}
