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
function rules(p) {
  return p
    .locator("details.box")
    .filter({ has: p.locator("summary", { hasText: "Counter discount rules" }) })
    .first();
}
try {
  const admin = await sign("admin");
  await click(admin, "Stock control");
  const adminRules = rules(admin);
  await adminRules.locator("summary").first().click();
  const adminShop = adminRules
    .locator("details.box")
    .filter({ has: admin.locator("summary", { hasText: /^shop ·/ }) });
  await adminShop.locator("summary").first().click();
  await adminShop.getByLabel("Rule type").selectOption("PERCENT");
  await adminShop.getByLabel(/Discount value/).fill("500");
  await adminShop.getByLabel("Minimum loose total in paise").fill("0");
  await adminShop.getByLabel("Reason").fill("Browser counter offer");
  await click(adminShop, "Propose counter discount");
  await adminShop.getByText(/Pending/).waitFor();
  const controller = await sign("controller");
  await click(controller, "Stock control");
  const controllerRules = rules(controller);
  await controllerRules.locator("summary").first().click();
  const controllerShop = controllerRules
    .locator("details.box")
    .filter({ has: controller.locator("summary", { hasText: /^shop ·/ }) });
  await controllerShop.locator("summary").first().click();
  await click(controllerShop, "Approve counter discount");
  await controllerShop.getByText("5% active").waitFor();
  const cashier = await sign("second");
  await cashier.getByLabel(/Opening cash/).fill("0");
  await click(cashier, "Open shift");
  await cashier.getByLabel("Find a product").fill("CN1");
  await click(cashier, "Add CN1");
  await click(cashier, "Add CN1");
  await cashier.getByLabel("Quantity CN1").fill("2");
  await click(cashier, "Review sale");
  await cashier.getByText("Counter discount 5% applied").waitFor();
  await cashier.getByLabel("Payment method").selectOption("SPLIT");
  await cashier.getByLabel("Card amount").fill("100");
  await cashier.getByLabel("Card reference").fill("WEB-1");
  await cashier.getByLabel("Cash received").fill("100");
  await cashier.getByText(/Return .* change/).waitFor();
  await cashier.getByLabel(/I confirm payment and handover/).check();
  await click(cashier, "Complete sale");
  const receipt = cashier.getByRole("status");
  await receipt.getByText("Counter discount 5% applied").waitFor();
  await receipt.getByText(/Paid Card .* Ref WEB-1/).waitFor();
  await receipt.getByText(/Paid Cash/).waitFor();
  await click(cashier, "Next sale");
  await cashier.getByLabel("Find a product").fill("CN1");
  await click(cashier, "Add CN1");
  await click(cashier, "Review sale");
  await cashier.getByText("Counter discount 5% applied").waitFor();
  await cashier.getByLabel("Payment method").selectOption("CARD");
  await cashier.getByLabel("Card amount").fill("95");
  await cashier.getByLabel("Card reference").fill("WEB-2");
  await cashier.getByLabel(/I confirm payment and handover/).check();
  await click(cashier, "Complete sale");
  await receipt.getByText(/Paid Card .* Ref WEB-2/).waitFor();
  assert.equal(await receipt.getByText(/Paid Cash/).count(), 0);
  console.log("PASS browser counter discount and split payment");
} finally {
  await browser.close();
}
