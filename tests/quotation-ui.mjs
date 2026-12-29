import { mockApiReply } from "./mock-api-reply.mjs";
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
  async function chooseBooklist(name, recipeId) {
    const field = byLabel(name);
    await field.waitFor();
    const options = field.locator("option");
    const more = p.getByRole("button", { name: "Load more lists", exact: true });
    // Earlier classes can fill the first page of a published school catalogue.
    while (!(await field.evaluate((select,id) => [...select.options].some(option => option.value === id),recipeId))) {
      assert.ok(await more.isVisible(), "Missing published list " + recipeId);
      const count = await options.count();
      await more.click();
      await options.nth(count).waitFor({ state: "attached" });
    }
    await field.selectOption(recipeId);
  }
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
  await p.route("**/admin/school-quotations", (route) => route.abort(), {
    times: 1,
  });
  await simulator(p).click();
  await p.getByRole("button", { name: "Retry history" }).click();
  await p.getByRole("button", { name: "No saved offers" }).waitFor();
  await chooseBooklist("Booklist 1", "A-5-Hindi");
  await checkProfit("₹18,000.00");
  assert.equal(await p.locator(".qsSchool").innerText(), "School A");
  await fits();
  await p
    .getByRole("button", { name: "+ Add another class", exact: true })
    .click();
  await chooseBooklist("Booklist 2", "A-6-Hindi-French");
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
  await byLabel("School name (optional)").fill("Manual School");
  assert.equal(await p.locator(".qsSchool").innerText(), "Manual School");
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
  assert.equal(
    await p.getByRole("button", { name: "Save quotation" }).count(),
    0,
  );
  await p.setViewportSize({ width: 1336, height: 950 });
  await byLabel("Quotation source").selectOption("A");
  await chooseBooklist("Booklist 1", "A-5-Hindi");
  await p
    .getByRole("button", { name: "+ Add another class", exact: true })
    .click();
  await chooseBooklist("Booklist 2", "A-6-Hindi-French");
  await byLabel("Expected sets").last().fill("15");
  await byLabel("Proposed rate (%)").fill("15");
  await checkProfit("₹12,250.00");
  let committed;
  await p.route(
    "**/admin/school-quotations/save",
    async (route) => {
      const response = await route.fetch();
      assert.ok(response.ok());
      committed = (await response.json()).reference;
      await route.abort();
    },
    { times: 1 },
  );
  await p.getByRole("button", { name: "Save quotation", exact: true }).click();
  await p.getByText(/Save could not be confirmed/).waitFor();
  await byLabel("Proposed rate (%)").fill("16");
  await checkProfit("₹11,300.00");
  const pendingKeys = () =>
    p.evaluate(
      () =>
        Object.keys(sessionStorage).filter((k) =>
          k.startsWith("nbbh:pending-offer:"),
        ).length,
    );
  assert.equal(await pendingKeys(), 1);
  await p.reload();
  await simulator(p).click();
  await byLabel("Booklist 1").selectOption("A-5-Hindi");
  await p
    .getByRole("button", { name: "+ Add another class", exact: true })
    .click();
  await byLabel("Booklist 2").selectOption("A-6-Hindi-French");
  await byLabel("Expected sets").last().fill("15");
  await byLabel("Packing, transport & other costs per set (₹)").fill("20");
  await byLabel("Total fixed costs & overhead (₹)").fill("2000");
  await byLabel("Proposed rate (%)").fill("15");
  await checkProfit("₹12,250.00");
  await p.getByRole("button", { name: "Save quotation", exact: true }).click();
  const back = p.getByRole("button", { name: "Back to simulator" });
  await back.waitFor();
  const checkReview = async () => {
    assert.equal(await hero.isVisible(), false);
    assert.equal(
      await p
        .getByRole("button", { name: "Save quotation", exact: true })
        .count(),
      0,
    );
    assert.doesNotMatch(
      await p.locator(".qs").innerText(),
      /gross profit|net profit|profit calculation|cost per set|target net margin|₹12,250|₹30,800/i,
    );
  };
  await checkReview();
  const card = p.locator(".offerRecord").first();
  const reference = await card.locator(".offerRef").innerText();
  assert.equal(reference, committed);
  assert.equal(await pendingKeys(), 0);
  assert.match(reference, /^NBBH-Q-\d{4}-\d{4,}$/);
  assert.match(await card.innerText(), /115 sets/);
  await back.click();
  await checkProfit("₹12,250.00");
  assert.equal(await byLabel("Proposed rate (%)").inputValue(), "15");
  assert.equal(
    await p.getByRole("button", { name: /Saved · NBBH-Q-/ }).isDisabled(),
    true,
  );
  await p.reload();
  await simulator(p).click();
  await p.getByRole("button", { name: /View saved/ }).click();
  assert.equal(await p.locator(".offerRecord").count(), 1);
  assert.equal(await card.locator(".offerRef").innerText(), reference);
  await checkReview();
  await p.setViewportSize({ width: 375, height: 810 });
  await fits();
  await card.getByRole("link", { name: "Generate school PDF" }).click();
  const dialog = p.getByRole("dialog", { name: "School quotation" });
  await dialog.getByLabel("Quotation page 1").waitFor();
  const printed = (await dialog.locator("pre").textContent()).replace(
    /\s/g,
    "",
  );
  for (const value of [
    reference,
    "SchoolA",
    "Class5",
    "Class6",
    "115",
    "₹1,18,000",
    "₹95,000",
    "15%",
    "₹14,250",
  ]) {
    assert.ok(printed.includes(value), value + " missing in school PDF");
  }
  assert.doesNotMatch(
    printed,
    /purchase|profit|margin|expense|cost|overhead|break.even|target|₹87,200|₹30,800|₹12,250|₹4,300|₹9,500|10%/i,
  );
  const download = p.waitForEvent("download");
  await dialog.getByRole("link", { name: "Download PDF" }).click();
  const file = await download;
  assert.equal(file.suggestedFilename(), reference + ".pdf");
  assert.equal(await file.failure(), null);
  assert.equal(writes.length, 2);
  assert.equal(writes[0], writes[1]);
  assert.ok(writes[0].endsWith("/admin/school-quotations/save"));
  console.log(
    "PASS saved offer, reopened after refresh, school PDF text, privacy and download",
  );

  // Simulate an older retry already displayed when paging crosses its serial.
  let firstPage;
  const nextId = "40000000-0000-4000-8000-000000000001";
  const cursors = [];
  await p.route("**/admin/school-quotations*", async route => {
    const url = new URL(route.request().url());
    const before = url.searchParams.get("before");
    cursors.push(before);
    if (!before) {
      firstPage = await (await route.fetch()).json();
      return route.fulfill({ json: mockApiReply(route, { ...firstPage, hasMore: true }) });
    }
    const row = firstPage.items[0];
    const requestId=route.request().headers()["x-request-id"];
    return route.fulfill({ json: before === row.id
      ? { requestId, items: [row, {...row, id: nextId, reference: "NBBH-Q-2026-1234"}], hasMore: true }
      : { requestId, items: [], hasMore: false } });
  });
  await p.reload();
  await simulator(p).click();
  await p.getByRole("button", { name: /View saved/ }).click();
  await p.getByRole("button", { name: "Load older quotations" }).click();
  await p.getByText("NBBH-Q-2026-1234", { exact: true }).waitFor();
  assert.equal(await p.locator(".offerRecord").count(), 2);
  await p.getByRole("button", { name: "Load older quotations" }).click();
  await p.getByRole("button", { name: "Load older quotations" }).waitFor({ state: "detached" });
  assert.deepEqual(cursors, [null, firstPage.items[0].id, nextId]);
  console.log("PASS overlapping saved quotation history pages keep one copy per id");
  console.log(
    "PASS admin-only quotations, two classes, commission basis, loss, target margin and phone layout",
  );
} finally {
  await browser.close();
}
