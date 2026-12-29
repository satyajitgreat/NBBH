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
    s = await sign("second");
  await s.getByLabel("Opening cash").fill("300");
  await click(s, "Open shift");
  await click(s, "Cash custody");
  await s.getByLabel("Handover reference").fill("SAFE-UI");
  await s.getByLabel("Cash amount (INR)").fill("100");
  await s.getByLabel("Transfer reason").fill("Safe deposit");
  const attempts = [];
  const path = "**/api/v1/cash-custody/offers";
  await s.route(path, async (route) => {
    const response = await route.fetch();
    const { id } = await response.json();
    attempts.push({ key: route.request().headers()["idempotency-key"], id });
    if (attempts.length === 1) return route.abort();
    await route.fulfill({ response });
  });
  await click(s, "Offer cash");
  await s.getByRole("alert").filter({ hasText: /No confirmation received.*Refresh custody/i }).waitFor();
  assert.equal(attempts.length, 1);
  const [retry] = await Promise.all([s.waitForResponse(path), click(s, "Offer cash")]);
  assert.equal(attempts.length, 2);
  assert.ok(attempts[0].key && attempts[0].id);
  assert.equal(attempts[0].key, attempts[1].key, "a lost handover response must reuse the original command");
  assert.equal(retry.status(), 200);
  assert.equal(attempts[1].id, attempts[0].id);
  await s.getByText("Pending", { exact: true }).waitFor();
  await click(a, "Cash custody");
  await a.getByLabel("Handover evidence").fill("Physical count witnessed");
  await checkExplicitDecision(a.getByLabel("Handover evidence"));
  let signatures = 0;
  a.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/sign")) signatures++;
  });
  await a.route("**/api/v1/cash-custody", (route) => route.abort(), { times: 1 });
  await click(a, "Sign for cash");
  await a.getByText(/recorded.*refresh custody/i).waitFor();
  assert.equal(await a.getByRole("button", { name: "Sign for cash", exact: true }).count(), 0);
  await click(a, "Refresh custody");
  await a.getByText(/Received · admin/).waitFor();
  assert.equal(signatures, 1);
  console.log("PASS lost transfer response and post-signature refresh without repeating a decision");
  console.log(
    "PASS browser numbered safe drop with independent admin signature",
  );
  await a.getByLabel(/SAFE-UI/).check();
  await a.getByLabel("Deposit slip reference").fill("SLIP-UI");
  await a.getByLabel("Slip amount (INR)").fill("100");
  await a.getByLabel("Deposit evidence").fill("Stamped slip");
  await click(a, "Submit deposit");
  await a.getByText(/DEPOSIT-SLIP-UI.*Pending review/).waitFor();
  const c = await sign("controller");
  await click(c, "Cash custody");
  await c.getByLabel("Independent slip check").fill("Confirmed bank record");
  await checkExplicitDecision(c.getByLabel("Independent slip check"));
  await click(c, "Approve deposit");
  await c.getByText(/DEPOSIT-SLIP-UI.*Approved/).waitFor();
  console.log("PASS browser safe deposit with independent review");
  await click(s, "Close shift");
  await s.getByLabel(/₹100\.00 pieces/).fill("2");
  await click(s, "Submit count and close");
  await s.getByText(/Blind count submitted/).waitFor();
  await s.getByText(/Recount shift closed/).click();
  await s.getByLabel(/₹200\.00 pieces/).fill("1");
  await s.getByLabel("Recount reason").fill("Second physical check");
  await click(s, "Record blind recount");
  await s.getByText(/count 3$/).waitFor();
  assert.equal(await s.getByText(/Expected ₹/).count(), 0);
  await click(a, "Refresh custody");
  const summary = a.locator("summary").filter({ hasText: /second .*Balanced/ });
  await summary.waitFor();
  await summary.press("Enter");
  await a.getByText(/Expected ₹200.00/).waitFor();
  await a.getByText(/Second physical check/).waitFor();
  console.log(
    "PASS browser blind close, recount and independent variance view",
  );
  await a.getByText("Correct deposit",{exact:true}).click();
  await a.getByLabel("Correction reference").fill("CORR-SLIP");
  await a.getByLabel("Correction evidence").fill("Slip recorded in error");
  await click(a,"Request correction");
  await a.getByText(/CORR-SLIP .*Awaiting independent review/).waitFor();
  await click(c,"Refresh custody");
  await c.getByText("Review correction",{exact:true}).click();
  await c.getByLabel("Correction evidence").fill("Confirmed posting error");
  await checkExplicitDecision(c.getByLabel("Correction evidence"));
  await click(c,"Approve reversal");
  await c.getByText(/DEPOSIT-SLIP-UI.*Reversed/).waitFor();
  await c.getByLabel(/SAFE-UI/).waitFor();
  console.log("PASS browser reviewed deposit offset and safe drop release");
} finally {
  await browser.close();
}
