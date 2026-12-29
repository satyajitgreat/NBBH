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
  p.setDefaultTimeout(25000);
  await p.goto("http://127.0.0.1:4101");
  await p.getByLabel("Staff ID").fill(id);
  await p.getByLabel("Password").fill(users[id]);
  await click(p, "Sign in");
  await p.getByText("Sign out").waitFor();
  return p;
}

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

try {
  const po = await api("admin", "purchase", {
    reference: "UI914",
    destination: "shop",
    lines: [
      { skuId: "BK20", quantity: 12 },
      { skuId: "BK125", quantity: 2 },
    ],
    publisher: "P21",

    expectedAt: date(5).toISOString(),
  });
  await api("controller", "signPurchase", {}, po);
  const a = await sign("admin"),
    c = await sign("controller");
  c.on("dialog", (d) =>
    d.accept(d.type() === "prompt" ? "Hold customer order" : undefined),
  );
  await click(a, "Stock control");
  await a.getByText("Change supplier commitment").click();
  await a.getByLabel(/Revised total for BK20/).fill("0");
  await a.getByLabel("Supplier amendment reference").fill("AMEND-UI");
  await a.getByLabel("Amendment reason").fill("Supplier cancelled first title");
  await click(a, "Submit amendment");
  await a.getByText("Amendment awaiting independent review.").waitFor();
  await click(c, "Stock control");
  await c.getByText(/Supplier adjustments.*1 awaiting/).click();
  const group = c.locator("article").filter({ hasText: "AMEND-UI" });
  await group.getByText(/12 → 0/).waitFor();
  const review = group
    .locator("form")
    .filter({ hasText: "Approve adjustment" });
  await review.getByLabel("Reason").fill("Checked evidence");
  await click(review, "Approve adjustment");
  await c.getByText(/AMENDMENT.*POSTED/).waitFor();
  console.log(
    "PASS browser selected first-line cancellation and independent review",
  );

  await click(a, "Trade");
  await a.getByText("Record delivered order", { exact: true }).click();
  const f = a.locator("form").filter({ hasText: "Routed fulfilment" });
  await f.locator("[name=stockFrom]").selectOption("warehouse");
  for (const [key, val] of Object.entries({
    debtor: "School-A",
    reference: "INVUI59",
    authority: "AGENT59",
    proof: "SIGNED59",
    dueDate: date(20).toISOString().slice(0, 10),
    sku0: "BK5",
    qty0: "2",
    price0: "100",
    cost0: "70",
  }))
    await f.locator("[name=" + key + "]").fill(val);
  await click(f, "Submit for review");
  await a
    .getByText(/School-A .*INVUI59/)
    .first()
    .waitFor();
  await click(c, "Trade");
  await click(c, "Approve delivery and post");
  const posted = async () =>
    (await api("admin", "tradeList")).items.find(
      (x) => x.reference === "INVUI59",
    );
  await c
    .getByRole("button", { name: "Approve delivery and post" })
    .waitFor({ state: "hidden" });
  const inv = await posted();
  assert.equal(inv.stock_from, "warehouse");
  console.log("PASS browser warehouse delivery and review");
  const file = (name) => ({
    name: name + ".txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Synthetic evidence " + name),
  });
  const checks = (p) =>
    p
      .getByText("Representative checks and historical publishers", {
        exact: true,
      })
      .click();
  await checks(a);
  await checks(c);
  await a.getByText("Verify, renew or disable a representative").click();
  const idForm = a.locator("form").filter({ hasText: "Submit identity check" });
  for (const [name, value] of Object.entries({
    debtor: "School-A",
    authority: "AGENT59",
    representative: "REP60",
    displayName: "Sample representative",
    expires: date(120).toISOString().slice(0, 10),
    reference: "REP61",
    reason: "School confirmed",
    proof: "LETTER61",
    issuer: "School office",
    issued: "2025-01-01",
  }))
    await idForm.locator("[name=" + name + "]").fill(value);
  await idForm.locator("input[type=file]").setInputFiles(file("appointment"));
  await click(idForm, "Submit identity check");
  await a.getByText(/REP61 .*PENDING/).waitFor();
  await click(c, "Refresh checks");
  await c.getByLabel("Review check REP61").fill("Verified representative");
  await c
    .getByLabel("Independent copy for check REP61")
    .setInputFiles(file("appointment"));
  const decisionForm = c.locator("form").filter({ hasText: "Approve check REP61" });
  await decisionForm.evaluate((form) => {
    form.addEventListener("submit", () => { form.dataset.submitted = String(Number(form.dataset.submitted ?? 0) + 1); });
    form.requestSubmit();
  });
  await decisionForm.getByLabel("Review check REP61").press("Enter");
  assert.equal(await decisionForm.getAttribute("data-submitted"), "1");
  await c.getByText(/REP61 .*PENDING/).waitFor();
  await click(c, "Approve check REP61");
  await c.getByText(/REP61 .*VERIFIED/).waitFor();
  await checks(a);
  await checks(c);
  console.log(
    "PASS browser independent representative check with matching document",
  );
  for (const p of [a, c])
    await p
      .getByText("Route agreements and direct payables", { exact: true })
      .click();
  await a.getByText("Propose agreement or revision", { exact: true }).click();
  const terms = a.locator("form").filter({ hasText: "Submit route agreement" });
  for (const [key, val] of Object.entries({
    debtor: "School-A",
    authority: "AGENT59",
    representative: "REP60",
    reference: "PAPER59",
    proof: "SIGNED60",
    issuer: "School office",
    issued: "2025-01-01",
    reason: "Verified school agreement",
    expires: date(90).toISOString().slice(0, 10),
    publishers: "P6,P7",
  }))
    await terms.locator("[name=" + key + "]").fill(val);
  await terms.getByLabel("Agent remittance").check();
  await terms.getByLabel("Documented publisher adjustment").check();
  await terms.locator("input[type=file]").setInputFiles(file("contract"));
  assert(await terms.getByLabel("Agent remittance").isChecked());
  const [submission] = await Promise.all([
    a.waitForResponse(r => r.request().method() === "POST" &&
      r.url().endsWith("/route-agreements/proposals")),
    click(terms, "Submit route agreement"),
  ]);
  assert.equal(submission.status(), 200, (await submission.json()).code);
  await a.getByText(/PAPER59 .*PENDING/).waitFor();
  await click(c, "Refresh agreements");
  await c.getByLabel("Review agreement PAPER59").fill("Confirmed signature");
  await c
    .getByLabel("Independent copy for agreement PAPER59")
    .setInputFiles(file("contract"));
  await click(c, "Approve terms PAPER59");
  await c.getByText(/PAPER59 .*ACTIVE/).waitFor();
  for (const p of [a, c])
    await p
      .getByText("Route agreements and direct payables", { exact: true })
      .click();
  console.log(
    "PASS browser reviewed school authority with two approved publishers",
  );
  const cash = await api(
    "admin",
    "collection",
    {
      kind: "COLLECT",
      reference: "PAYUI",
      amountPaise: 6000,
      proof: "PROOFUI",
    },
    inv,
  );
  await api("controller", "verifyCollection", {}, cash);
  for (const p of [a, c])
    await p
      .getByText("Collection history and reversals", { exact: true })
      .click();
  await a.getByText("Reverse PAYUI", { exact: true }).click();
  for (const [k, v] of [
    ["Reversal amount INR", "20"],
    ["New reversal reference", "UNDOUI"],
    ["Reversal proof", "PROOF59"],
    ["Reversal reason", "Correction on statement"],
  ])
    await a.getByLabel(k, { exact: true }).fill(v);
  await click(a, "Submit collection reversal");
  await a.getByText(/UNDOUI .*PENDING/).waitFor();
  await click(c, "Refresh collections");
  await c.getByLabel("Review reversal UNDOUI").fill("Checked receipt");
  await checkExplicitDecision(c.getByLabel("Review reversal UNDOUI"));
  await click(c, "Approve UNDOUI");
  await c.getByText(/UNDOUI .*APPROVED/).waitFor();
  assert.equal(Number((await posted()).outstanding), 16000);
  console.log("PASS browser independent partial reversal and updated exposure");
  await c.getByText("Open settlement dispute", { exact: true }).click();
  await c.getByLabel("Case reference", { exact: true }).fill("HOLD59");
  await c.getByLabel("Dispute reason").fill("Missing advice");
  await c.getByLabel("Dispute proof").fill("PHONE59");
  await click(c, "Hold settlements");
  await c.getByText(/Settlement held .*HOLD59/).waitFor();
  await click(a, "Refresh collections");
  await a.getByLabel("Findings for HOLD59").fill("Bank advice received");
  await a.getByLabel("Resolution proof").fill("ADVICE59");
  await click(a, "Resolve HOLD59");
  await a.getByText(/HOLD59 .*Resolved/).waitFor();
  console.log("PASS browser dispute hold and independent resolution");
  const direct = await api("admin", "tradeDraft", {
    debtor: "School-A",
    reference: "DIRECTUI",
    proof: "PODUI",
    channel: "ROUTED",
    authority: "AGENT59",
    dueDate: date(12).toISOString().slice(0, 10),
    lines: ["BK5", "BK6"].map((skuId) => ({
      skuId,
      quantity: 1,
      costPaise: 7000,
      unitPaise: 10000,
    })),
  });
  const confirmed = await api("controller", "tradeConfirm", {}, direct);
  const instrument = await api(
    "admin",
    "collection",
    {
      kind: "COLLECT",
      amountPaise: 9000,
      proof: "EVIDENCE",
      reference: "AGENTUI",
    },
    confirmed,
  );
  await api("controller", "verifyCollection", {}, instrument);
  const refresh = (p) =>
    click(
      p
        .getByRole("heading", { name: "Trade and custody", exact: true })
        .locator(".."),
      "Refresh",
    );
  await refresh(a);
  const row = a
    .getByRole("heading", { name: /School-A .*DIRECTUI/ })
    .locator("..");
  await row.getByText("Report settlement", { exact: true }).click();
  assert.equal(await row.getByText("Publisher set-off only").count(), 0);
  assert.equal(
    await row
      .getByRole("button", { name: "Request verification" })
      .isDisabled(),
    true,
  );
  await row.locator("[name=kind]").selectOption("SETOFF");
  for (const [name, v] of Object.entries({
    amountPaise: "70",
    reference: "OFFSETUI",
    proof: "PAYOUT59",
    "offset.P6": "45",
    "offset.P7": "25",
  }))
    await row
      .locator("form")
      .filter({ hasText: "Publisher set-off only" })
      .locator('[name="' + name + '"]')
      .fill(v);
  await click(row, "Request verification");
  await a.getByRole("heading", { name: /SETOFF/ }).waitFor();
  await refresh(c);
  await click(c, "Verify settlement");
  await c.getByRole("heading", { name: /SETOFF/ }).waitFor({ state: "hidden" });
  const corrected = (await api("admin", "tradeList")).items.find(
    (x) => x.reference === "DIRECTUI",
  );
  assert.deepEqual(
    [+corrected.outstanding, +corrected.custody, +corrected.offset_amount],
    [11000, 2000, 7000],
  );
  console.log(
    "PASS browser documented publisher adjustment leaves the remaining agent balance",
  );
  await click(a, "Refresh collections");
  const panel = a.getByText("Reverse OFFSETUI", { exact: true }).locator("..");
  await panel.locator("summary").click();
  for (const [k, v] of Object.entries({
    amount: "10",
    "offset.P7": "10",
    reference: "REOPEN60",
    proof: "AMEND60",
    reason: "Publisher correction",
  }))
    await panel.locator('[name="' + k + '"]').fill(v);
  await click(panel, "Submit collection reversal");
  await a.getByText(/REOPEN60 .*PENDING/).waitFor();
  await click(c, "Refresh collections");
  await c.getByLabel("Review reversal REOPEN60").fill("Confirmed allocation");
  await click(c, "Approve REOPEN60");
  await c.getByText(/REOPEN60 .*APPROVED/).waitFor();
  await c
    .getByText("Route agreements and direct payables", { exact: true })
    .click();
  await c.getByLabel("Find agreement or payable").fill("P7");
  await c.getByText("DIRECTUI · P7", { exact: true }).waitFor();
  const balance = (await api("admin", "routeAgreements")).balances.filter(
    (x) => x.invoice === "DIRECTUI",
  );
  assert.deepEqual(
    balance.map((p) => p.applied),
    [4500, 1500],
  );
  console.log(
    "PASS browser selective publisher reversal, current payable split and publisher filter",
  );
  const old = await api("admin", "tradeDraft", {
    channel: "ROUTED",
    debtor: "School-A",
    reference: "MAPUI",
    proof: "POD61",
    authority: "AGENT59",
    dueDate: date(10).toISOString().slice(0, 10),
    lines: [{ skuId: "BK5", quantity: 1, unitPaise: 10000, costPaise: 7000 }],
  });
  await api("controller", "tradeConfirm", {}, old);
  for (const p of [a, c]) await checks(p);
  await a.getByText(/MAPUI · BK5 · P6/).click();
  const mapForm = a
    .locator("details")
    .filter({ has: a.locator("summary").filter({ hasText: /MAPUI · BK5/ }) })
    .last()
    .locator("form");
  for (const [name, value] of Object.entries({
    publisher: "P7",
    reference: "FIXUI",
    reason: "Paper invoice checked",
    proof: "INV61",
    issuer: "Publishing office",
    issued: "2025-01-01",
  }))
    await mapForm.locator("[name=" + name + "]").fill(value);
  await mapForm.locator("input[type=file]").setInputFiles(file("invoice"));
  await click(mapForm, "Submit publisher check");
  await a.getByText(/FIXUI .*PENDING/).waitFor();
  await click(c, "Refresh checks");
  await c.getByLabel("Review check FIXUI").fill("Publisher confirmed");
  await c
    .getByLabel("Independent copy for check FIXUI")
    .setInputFiles(file("invoice"));
  await click(c, "Approve check FIXUI");
  await c.getByText(/MAPUI · BK5 · P7/).waitFor();
  console.log(
    "PASS browser invoice publisher correction and independent document review",
  );
  const receiving = async (p) => {
    await click(p, "Packing & dispatch");
    await p.getByText("School receiving points", { exact: true }).click();
    await p.getByLabel("School packing station").selectOption("B");
  };
  await receiving(a);
  await a.getByLabel("School instruction or reference").fill("School receiving register");
  const destination = a.locator('input[name=destination][value=shop]');
  const checked = a.getByLabel(/I verified the school and receiving locations/);
  await checked.check();
  await destination.check();
  assert.equal(await checked.isChecked(), false);
  await checked.check();
  a.once("dialog", d => d.accept());
  await click(a, "Submit receiving points for review");
  await a.getByText(/Submitted for review by another administrator/).waitFor();
  await receiving(c);
  const decision = c.getByRole("combobox", { name: "Decision", exact: true });
  await decision.selectOption("approve");
  await c.getByLabel("Reason for decision").fill("Checked receiving register");
  const confirmedRoute = c.getByLabel(/I checked this decision against/);
  await confirmedRoute.check();
  await decision.selectOption("decline");
  assert.equal(await confirmedRoute.isChecked(), false);
  await confirmedRoute.check();
  await click(c, "Record route decision");
  await c.getByText(/Proposal closed/).waitFor();
  console.log("PASS receiving point changes invalidate proposal and decision checks");
} finally {
  await browser.close();
}
