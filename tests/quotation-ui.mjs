import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const url =
  process.env.NBBH_QUOTE_IPV6 === "1"
    ? "http://localhost:4101"
    : "http://127.0.0.1:4101";
async function staff(user) {
  const page = await browser.newPage({
    viewport: { width: 1336, height: 950 },
  });
  page.setDefaultTimeout(25000);
  await page.goto(url);
  await page.getByLabel("Staff ID").fill(user);
  await page.getByLabel("Password").fill(users[user]);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText("Sign out", { exact: true }).waitFor();
  return page;
}
const simulator = (p) =>
  p.getByRole("button", { name: "Quotation simulator", exact: true });
try {
  const manager = await staff("manager");
  assert.equal(await simulator(manager).count(), 0);
  await manager.close();
  const p = await staff("admin");
  const byLabel = (name) =>
    /^(Booklist|Commission applies|Quotation source)/.test(name)
      ? p.getByRole("combobox", { name, exact: true })
      : p.getByLabel(name, { exact: true });
  const hero = p.locator(".qsProfit");
  const checkProfit = async (amount) =>
    hero.getByText(amount, { exact: true }).waitFor();
  const fits = async () =>
    assert(
      await p
        .locator(".qs")
        .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    );
  const writes = [];
  p.on("request", (r) => {
    if (r.method() !== "GET" && !r.url().endsWith("/quotation-simulator"))
      writes.push(r.url());
  });
  await simulator(p).click();
  await byLabel("Booklist 1").selectOption("A-5-Hindi");
  await checkProfit("₹18,000.00");
  await fits();
  await p
    .getByRole("button", { name: "+ Add another class", exact: true })
    .click();
  await byLabel("Booklist 2").selectOption("A-6-Hindi-French");
  await byLabel("Expected sets").last().fill("15");
  await checkProfit("₹21,300.00");
  await p.getByText("Profit calculation · 115 sets", { exact: true }).waitFor();
  await byLabel("Commission applies to").selectOption("all");
  await checkProfit("₹19,000.00");
  await byLabel("Proposed rate (%)").fill("40");
  await hero.getByText("Loss", { exact: true }).waitFor();
  await byLabel("Proposed rate (%)").fill("101");
  await p.getByText("Rates cannot exceed 100%.", { exact: true }).waitFor();
  assert.equal(await hero.count(), 0);
  await byLabel("Quotation source").selectOption("");
  await byLabel("Commission applies to").selectOption("books");
  for (const [label, value] of [
    ["Proposed rate (%)", "10"],
    ["Price per set (₹)", "1200"],
    ["Cost per set (₹)", "890"],
    ["Books in price (₹)", "800"],
    ["Packing, transport & other costs per set (₹)", "20"],
    ["Total fixed costs & overhead (₹)", "2000"],
  ])
    await byLabel(label).fill(value);
  await checkProfit("₹19,000.00");
  await p.getByText("Gross profit", { exact: true }).first().waitFor();
  await p.setViewportSize({ width: 375, height: 810 });
  await p.getByRole("link", { name: "View profit ↓" }).click();
  await fits();
  await p
    .getByRole("button", { name: "Try the target limit · 18.75%" })
    .click();
  await checkProfit("₹12,000.00");
  assert.equal(await byLabel("Proposed rate (%)").inputValue(), "18.75");
  assert.deepEqual(writes, []);
  console.log(
    "PASS admin-only quotations, two classes, commission basis, loss, target margin and phone layout",
  );
} finally {
  await browser.close();
}
