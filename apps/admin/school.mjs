import { chromium } from "playwright-core";
import fs from "node:fs";
import assert from "node:assert/strict";
const env = process.env.APP_ENV || "test";
if (!["test", "local"].includes(env))
  throw Error("Disposable environments only");
const users = JSON.parse(fs.readFileSync(".local/" + env + "/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const staff = "http://127.0.0.1:4101",
  guest = "http://127.0.0.1:4102";
const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
async function sign(id) {
  const p = await browser.newPage({
    viewport: { width: 360, height: 760 },
    permissions: [],
  });
  p.setDefaultTimeout(8000);
  await p.goto(staff);
  await p.getByLabel("Staff ID").fill(id);
  await p.getByLabel("Password").fill(users[id]);
  await click(p, "Sign in");
  await p.getByText("Sign out").waitFor();
  return p;
}
try {
  const g = await browser.newPage({ viewport: { width: 320, height: 740 } });
  g.setDefaultTimeout(10000);
  await g.goto(guest + "/collection?event=A");
  await g.getByLabel("Class").selectOption("6");
  await g.getByLabel("Second language").selectOption("Hindi");
  await g.getByLabel("Third language").selectOption("French");
  await g.getByLabel("Class").selectOption("5");
  await g.getByLabel("Second language").selectOption("Bengali");
  assert.equal(await g.getByLabel("Third language").count(), 0);
  await click(g, "Review quote");
  await click(g, "Accept this quote and submit");
  await g.getByText("SUBMITTED", { exact: true }).waitFor();
  const reviewer = await sign("reviewer");
  await click(reviewer, "Claim");
  await reviewer
    .locator("summary")
    .filter({ hasText: "Propose changes" })
    .click();
  await reviewer.getByLabel("Remove Geography").check();
  await reviewer
    .getByLabel("Reason visible to family")
    .fill("Edition unavailable");
  await click(reviewer, "Send for consent");
  await g.getByText("Edition unavailable").waitFor();
  await click(g, "Accept revised quote");
  await click(reviewer, "Claim");
  await click(reviewer, "Approve and hold");
  await click(g, "Pay cash at pickup");
  await g.getByText("Cash still due").waitFor();
  const school = await sign("school");
  await school.getByLabel(/Opening cash/).fill("0");
  await click(school, "Open shift");
  await click(school, "Orders");
  await school.getByLabel(/Cash received/).fill("700");
  await click(school, "Confirm cash");
  await click(g, "Generate pickup code");
  const code = async () =>
    (await g.getByText(/^Pickup code ·/).innerText()).split(" · ")[1];
  const first = await code();
  const packer = await sign("packer");
  const familyCode = packer.getByLabel("Scan or enter customer code");
  await click(packer, "Hand over");
  await familyCode.fill(first);
  await click(packer, "Check pickup");
  await packer.getByText(/Confirm packing in Orders/).waitFor();
  await click(packer, "Orders");
  await packer.getByRole("checkbox").first().waitFor();
  for (const check of await packer.getByRole("checkbox").all())
    await check.check();
  await click(packer, "Confirm packing");
  async function release(key) {
    await packer.locator("input[name=sku]").first().check();
    await packer.getByLabel("Pickup code").fill(key);
    await click(packer, "Verify and release");
  }
  await release(first);
  await g.getByText("PART_RELEASED", { exact: true }).waitFor();
  await click(g, "Generate pickup code");
  const second = await code();
  assert.notEqual(first, second);
  await click(packer, "Hand over");
  await familyCode.fill(first);
  await click(packer, "Check pickup");
  await packer.getByText(/FAMILY_PICKUP_UNAVAILABLE/).waitFor();
  await familyCode.fill(" " + second.toUpperCase() + " ");
  await click(packer, "Check pickup");
  await packer.getByText("Paid and packed. No payment due.").waitFor();
  const pending = packer.locator("input[name=sku]");
  assert.equal(await pending.count(), 1);
  await click(packer, "Verify and release");
  await packer.getByText("Select at least one title to release.").waitFor();
  await pending.check();
  await click(packer, "Verify and release");
  await packer.getByText(/All items collected\. Do not issue again/).waitFor();
  assert.equal(await familyCode.inputValue(), "");
  assert.equal(await pending.count(), 0);
  await g.getByText("CLOSED", { exact: true }).waitFor();
  await click(packer, "Orders");
  const url=await g.getByRole("link",{name:"Print bill (PDF)"}).getAttribute("href");
  const bill=await g.request.get(new URL(url,guest).href);
  assert.equal(bill.status(),200);
  assert.match(bill.headers()["cache-control"],/no-store/);
  assert.equal((await bill.body()).subarray(0,5).toString(),"%PDF-");
  console.log(
    "PASS browser guest class switch, reviewer proposal, fresh consent, claim, approval, cash, packing, partial and final release via the paid counter",
  );
  if (env === "test") {
    for (const role of ["admin", "controller"]) {
      const page = await sign(role);
      await click(page, "Stock control");
      await page.getByText("Full-set discounts", { exact: true }).click();
      const form = page
        .locator("details")
        .filter({ has: page.locator("summary", { hasText: /^A-5-Hindi/ }) })
        .last();
      await form.locator("summary").click();
      if (role === "admin") {
        await form.getByLabel(/Discount in basis/).fill("500");
        await form.getByLabel("Reason").fill("School set promotion");
        await click(form, "Propose discount");
        await form.getByText(/Pending/).waitFor();
      } else {
        await click(form, "Approve discount");
        await form.getByText(/5% active/).waitFor();
      }
      await page.close();
    }
    console.log("PASS browser independent full-set pricing approval");
  }
  const wh = await sign("bags");
  await click(wh, "Seal");
  await wh.getByLabel("Booklist recipe ID", { exact: true }).fill("A-5-Hindi");
  await wh.getByLabel("New bag ID", { exact: true }).fill("BAGTEST1");
  await click(wh, "Confirm seal");
  await wh.getByText("Bag BAGTEST1 · A-5-Hindi", { exact: true }).waitFor();
  if (env === "test") {
    const opener = await sign("admin");
    await click(opener, "Stock control");
    await opener.locator("summary").filter({ hasText: "Independent sample openings" }).waitFor();
    const section = opener
      .locator("details")
      .filter({ hasText: "Independent sample openings" });
    await section.locator("summary").first().click();
    const task = section.locator("article").filter({ hasText: "BAGTEST1" });
    await task.getByLabel("Sample bag ID").fill("BAGTEST1");
    for (const sku of ["BK2", "BK3", "BK4"])
      await task.getByLabel("Count " + sku).fill("1");
    await task.getByLabel(/I verified the intact seal/).check();
    await task.getByLabel("New seal ID").fill("SEAL-SCHOOL1");
    await task.getByLabel("Opening notes").fill("Independent school sample check");
    await click(task, "Record independent opening");
    await task.getByText(/PASSED/).waitFor();
    await opener.close();
    console.log("PASS browser independent sample opening for school bag");
  }
  await click(school, "Checkout");
  await school.getByLabel("Scan or type bag ID").fill("BAGTEST1");
  await click(school, "Add bag");
  if (env === "test") {
    await click(school, "Review sale");
    await school.getByText(/Saved ₹50.00/).waitFor();
  }
  await school.getByLabel(/Geography/).uncheck();
  await click(school, "Review sale");
  if (env === "test") await school.getByText(/Net reduction ₹250.00/).waitFor();
  await school.getByLabel(/Cash received/).fill("700");
  await school.getByLabel(/I confirm/).check();
  await click(school, "Complete sale");
  await school.getByText("Receipt PDF").waitFor();
  await school.getByText(/Excluded .*Geography/).waitFor();
  console.log(
    "PASS browser warehouse seal, bag lookup, exclusion, checkout and receipt",
  );
  if (env === "test") {
    await click(school, "Next sale");
    await school.getByLabel("Find a product").fill("BK9");
    await click(school, "Add BK9");
    await click(school, "Add BK9");
    await school.getByLabel("Handover method").selectOption("SEPARATE");
    await click(school, "Review sale");
    await school.getByLabel(/Cash received/).fill("200");
    await school.getByLabel(/I confirm cash received/).check();
    await click(school, "Collect and reserve");
    const code = await school.getByTestId("pickup-code").innerText();
    await click(packer, "Hand over");
    const input = packer.getByLabel("Scan or enter customer code");
    await input.fill(code);
    await click(packer, "Check pickup");
    await packer.getByLabel(/Release BK9/).fill("1");
    await packer.getByLabel(/I checked the customer code/).check();
    await click(packer, "Confirm handover");
    await packer.getByText("Partial handover recorded").waitFor();
    const next = await packer.getByTestId("next-code").innerText();
    await input.fill(code);
    await click(packer, "Check pickup");
    await packer.getByText("Already collected this part").waitFor();
    await input.fill(next);
    await click(packer, "Check pickup");
    assert.equal(await packer.getByLabel(/Release BK9/).inputValue(), "1");
    console.log(
      "PASS browser partial release, duplicate scan and remaining quantity",
    );
    await packer.getByLabel(/I checked the customer code/).check();
    await click(packer, "Confirm handover");
    await packer.getByText("Handover recorded").waitFor();
    await input.fill(next);
    await click(packer, "Check pickup");
    await packer.getByText("Already handed over").waitFor();
    assert.equal(
      await packer.getByRole("button", { name: "Confirm handover" }).count(),
      0,
    );
    console.log(
      "PASS browser separate cash, customer code, handover and duplicate scan",
    );
    await click(school, "Next sale");
    await school.getByLabel("Find a product").fill("BK44");
    await click(school, "Backorder BK44");
    await click(school, "Review sale");
    await school.getByLabel(/Cash received/).fill("100");
    await school.getByLabel(/Customer accepts prepaid/).check();
    await school.getByLabel(/I confirm cash received/).check();
    await click(school, "Collect and record backorder");
    const waitCode = await school.getByTestId("pickup-code").innerText();
    const supervisor = await sign("admin");
    await click(supervisor, "Pickup review");
    const card = supervisor.locator("form").filter({ hasText: "BK44" });
    await card.getByLabel("Follow-up note").fill("Check next delivery");
    await click(card, "Record review");
    await card.getByText(/Check next delivery/).waitFor();
    await input.fill(waitCode);
    await click(packer, "Check pickup");
    await packer.getByText(/Nothing ready to hand over/).waitFor();
    await click(wh, "Receive");
    await wh.getByLabel("SKU", { exact: true }).fill("BK44");
    await wh.getByLabel("Quantity", { exact: true }).fill("1");
    await wh.getByLabel("Delivery reference", { exact: true }).fill("BK44-GR");
    await click(wh, "Confirm receive");
    await wh.getByText("1 × BK44 · Delivery BK44-GR", { exact: true }).waitFor();
    await click(packer, "Check pickup");
    await packer.getByLabel(/Release BK44/).waitFor();
    await packer.getByLabel(/I checked the customer code/).check();
    await click(packer, "Confirm handover");
    await packer.getByText("Handover recorded").waitFor();
    await click(supervisor, "Refresh");
    await card.waitFor({ state: "detached" });
    console.log(
      "PASS browser administrator pickup review and removal after collection",
    );
    console.log(
      "PASS browser explicit backorder, waiting, receipt allocation and collection",
    );
    await click(school, "Next sale");
    await school.getByLabel("Find a product").fill("BK9");
    await click(school, "Add BK9");
    await school.getByLabel("Handover method").selectOption("SEPARATE");
    await click(school, "Review sale");
    await school.getByLabel(/Cash received/).fill("100");
    await school.getByLabel(/I confirm cash received/).check();
    await click(school, "Collect and reserve");
    await school.getByText("Receipt PDF").waitFor();
    await click(school, "Paid pickups");
    const cancelCard = school
      .locator(".box")
      .filter({ hasText: "Prepaid balance" })
      .filter({ hasText: "100.00" })
      .last();
    await cancelCard
      .getByLabel("Reason for cancellation")
      .fill("Customer changed mind");
    await click(cancelCard, "Request refund review");
    await school.getByText(/Refund under review/).waitFor();
    await click(supervisor,"Refresh");
    supervisor.once("dialog",d=>d.accept("Verified receipt and returned stock"));
    await click(supervisor,"Approve refund");
    await supervisor.getByText(/Refund APPROVED/).waitFor();
    await click(school,"Refresh");
    await cancelCard.getByLabel(/I verified the receipt/).check();
    await click(cancelCard, "Cancel pickup and refund");
    await school
      .getByText(/cancelled\. Refund ₹100\.00 from the drawer/)
      .waitFor();
    await school.getByText("No pending pickups on your till.").waitFor();
    console.log("PASS browser paid pickup cancellation and cash refund note");
  }
} finally {
  await browser.close();
}
