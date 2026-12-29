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
  p.setDefaultTimeout(10000);
  await p.goto("http://127.0.0.1:4101");
  await p.getByLabel("Staff ID").fill(id);
  await p.getByLabel("Password").fill(users[id]);
  await click(p, "Sign in");
  await p.getByText("Sign out").waitFor();
  return p;
}

try {
  const a = await sign("admin"),
    s = await sign("cashier"),
    c = await sign("controller");
  c.on("dialog", (d) => d.accept());
  await s.getByLabel("Opening cash").fill("500");
  await click(s, "Open shift");
  await click(s, "Cash custody");
  await s.getByText("Request cash payout", { exact: true }).click();
  await s.getByLabel("Expense voucher").fill("POSTAGE1");
  await s.getByLabel("Payee").fill("Courier");
  await s.getByLabel("Payout amount").fill("100");
  await s.getByLabel("Business purpose").fill("Delivery expense");
  await click(s, "Reserve and request payout");
  await s.getByText(/POSTAGE1 .*PENDING/).waitFor();
  await click(a, "Cash custody");
  await a.getByLabel("Approval evidence").fill("Voucher verified");
  await checkExplicitDecision(a.getByLabel("Approval evidence"));
  await a.getByRole("button", { name: "Authorize payout", exact: true }).press("Enter");
  await a.getByText(/POSTAGE1 .*AUTHORIZED/).waitFor();
  await click(s, "Refresh custody");
  await s
    .getByLabel("Payment or cancellation details")
    .fill("Received by courier");
  await s.getByLabel("Signed receipt reference").fill("SIGNED-12");
  await click(s, "Record cash paid");
  await s.getByText(/POSTAGE1 .*PAID/).waitFor();
  console.log("PASS browser independently authorized payout with receipt");
  await click(s, "Close shift");
  await s.getByLabel(/₹100\.00 pieces/).fill("3");
  await click(s, "Submit count and close");
  await s.getByText(/Blind count submitted/).waitFor();
  await click(a, "Refresh custody");
  const summary = (p) =>
    p.locator("summary").filter({ hasText: /cashier .*First count/ });
  await summary(a).press("Enter");
  const review = async (p, button) => {
    await p.getByLabel("Shift evidence ID").fill("REVIEW-11");
    await p
      .getByLabel("Review notes")
      .fill("Drawer recounted and vouchers checked");
    await click(p, button);
  };
  await review(a, "Take investigation");
  await a.getByText(/Investigator · admin/).waitFor();
  await s.getByText(/Recount shift closed/).click();
  await s.getByLabel(/₹200\.00 pieces/).fill("2");
  await s.getByLabel("Recount reason").fill("Second blind count");
  await click(s, "Record blind recount");
  await s.getByText(/count 3$/).waitFor();
  await click(a, "Refresh custody");
  await a.getByText(/Second blind count/).waitFor();
  await review(a, "Submit findings");
  await a.getByText(/Awaiting independent sign-off/).waitFor();
  console.log(
    "PASS browser discrepancy case and findings retain the original shortage",
  );
  // Simulate reassignment after a previous investigator regained access.
  await c.route("**/cash-custody", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    const row = json.counts.find((x) => x.uid === "cashier" && x.status === "REVIEW");
    row.history.unshift({ ...row.history[0], actor: "controller", action: "TAKE" });
    await route.fulfill({ response, json });
  }, { times: 1 });
  await click(c, "Cash custody");
  await summary(c).press("Enter");
  await c.getByText("A previous investigator cannot sign off this shift.").waitFor();
  const signOff = c.getByRole("button", { name: "Sign off shift", exact: true });
  assert.equal(await signOff.isDisabled(), true);
  await click(c, "Refresh custody");
  await c.getByText("A previous investigator cannot sign off this shift.").waitFor({ state: "detached" });
  console.log("PASS simulated former investigator blocked before live independent review");
  await review(c, "Sign off shift");
  await c
    .locator("summary")
    .filter({ hasText: /cashier .*SIGNED/ })
    .waitFor();
  await click(s, "Refresh custody");
  await s.getByText(/Recount shift closed/).waitFor({ state: "detached" });
  console.log("PASS browser independent shift sign-off locks cashier recounts");
} finally {
  await browser.close();
}
