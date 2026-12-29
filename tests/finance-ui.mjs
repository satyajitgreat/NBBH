import { checkExplicitSubmit } from "./explicit-decision.mjs";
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

import { money } from "../packages/ui/rupees.ts";
import { call } from "../packages/api-client/index.ts";
const base = "http://127.0.0.1:4100";
const api = async (userId, op, body, row = {}) => {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return call(op, { base, token, body, id: row.id, version: row.version });
};
try {
  const { supplier: opening } = await api("admin", "report");
  const a = await sign("admin"),
    c = await sign("controller");
  await click(a,"Administration");
  const csv=a.getByLabel("Review and correct CSV");
  const submit=a.getByRole("button",{name:"Submit batch for review"});
  await csv.fill("kind,code,location,reference,quantity,amountPaise\nSTOCK,BK1,shop,IMP-STOCK,3,100");
  await a.getByText(/Fractional unit cost in paise/).waitFor();
  assert.equal(await submit.isDisabled(),true);
  await csv.fill("kind,code,location,reference,amountPaise,revision\nBANK,Shop,shop,IMP-B1,100,0\nBANK,SHOP,shop,IMP-B2,200,0");
  await a.getByText(/Duplicate treasury account/).waitFor();
  assert.equal(await submit.isDisabled(),true);
  const sample="kind,code,location,reference,amountPaise\nAP,P2,shop,HIST-AP,12345";
  await csv.fill(sample+"\nAP,P2,shop,hist-ap,200");
  await a.getByText(/Duplicate batch reference or account/).waitFor();
  assert.equal(await submit.isDisabled(),true);
  await csv.fill(sample+"\nSUPPLIER_ADVANCE,P2,shop,HIST-ADV,2500");
  await a.getByLabel("Batch reference",{exact:true}).fill("HIST-BATCH");
  await a.getByLabel("Evidence and reason",{exact:true}).fill("Checked legacy supplier balances");
  await checkExplicitSubmit(a.getByLabel("Evidence and reason", {exact:true}));
  let batchKey;
  await a.route("**/admin/controls/batches",async route=>{
    batchKey=route.request().headers()["idempotency-key"];
    assert.ok((await route.fetch()).ok());
    await route.abort();
  },{times:1});
  await submit.click();
  await a.locator("fieldset").filter({has:a.getByRole("heading",{name:"Administration controls"})}).getByRole("alert").first().waitFor();
  // Even a second interrupted draft must not evict the first receipt key.
  const batchReference = a.getByLabel("Batch reference",{exact:true});
  await batchReference.fill("HIST-ALTERNATE");
  await a.route("**/admin/controls/batches",route=>route.abort(),{times:1});
  const other = a.waitForEvent("requestfailed", r => r.url().endsWith("/admin/controls/batches"));
  await submit.click();
  assert.notEqual((await other).headers()["idempotency-key"],batchKey);
  await batchReference.fill("HIST-BATCH");
  const replay=a.waitForRequest(r=>r.url().endsWith("/admin/controls/batches"));
  await submit.click();
  assert.ok(batchKey);
  assert.equal((await replay).headers()["idempotency-key"],batchKey);
  await a.getByText(/HIST-BATCH.*Awaiting review/).click();
  await a.getByText("Another administrator must review your batch.").waitFor();
  await click(c,"Administration");
  await c.getByText(/HIST-BATCH.*Awaiting review/).click();
  c.once("dialog",d=>d.accept("Independent totals verified"));
  await click(c,"Approve and post");
  await c.getByText(/HIST-BATCH.*Posted/).waitFor();
  await click(a,"Finance");
  const suppliers=a.locator("article").filter({hasText:"Supplier accounts"});
  const { supplier: posted } = await api("admin", "report");
  assert.equal(posted.payablePaise, opening.payablePaise + 12345);
  assert.equal(posted.advancePaise, opening.advancePaise + 2500);
  await suppliers.locator(".statementAmount").getByText(money(posted.payablePaise),{exact:true}).waitFor();
  await suppliers.locator(".line").filter({hasText:"Unused advances"}).getByText(money(posted.advancePaise),{exact:true}).waitFor();
  await click(suppliers,"Opening balances");
  await a.getByRole("heading",{name:"Administration controls"}).waitFor();
  console.log("PASS historical import validation, interrupted batch retry, separate approval and supplier balances");
  for (const p of [a, c]) await click(p, "Trade");
  await a.getByText("Return windows", { exact: true }).click();
  for (const [label, value] of [
    ["Policy customer ID", "School-A"],
    ["Agreement reference", "AGREE-UI"],
    ["Applies to invoices from", "2022-01-01"],
    ["Return days", "14"],
    ["Agreement terms", "Signed seasonal terms"],
  ])
    await a.locator("form").filter({ hasText: "Submit return policy" })
      .getByLabel(label, { exact: true }).fill(value);
  await click(a, "Submit return policy");
  await a.getByText(/AGREE-UI.*PENDING/).waitFor();
  await c.getByText("Return windows", { exact: true }).click();
  await c
    .getByLabel("Policy decision evidence")
    .fill("Checked customer agreement");
  await c.getByLabel("Policy decision evidence").press("Enter");
  await click(c, "Approve return policy");
  await c.getByText(/AGREE-UI.*APPROVED/).waitFor();
  console.log("PASS browser return policy agreement and independent approval");
  const purchase = await api("admin", "purchase", {
    reference: "RESTOCK-UI",
    skuId: "BK1",
    quantity: 2,
    destination: "shop",
    publisher: "P2",
    expectedAt: new Date(Date.now() + 86400000).toISOString(),
  });
  const signed = await api("controller", "signPurchase", {}, purchase);
  await api(
    "warehouse",
    "acceptGoods",
    { quantity: 2, reference: "RC-UI" },
    signed,
  );
  const bill = await api("admin", "tradeDraft", {
    reference: "ORIG-UI",
    debtor: "School-A",
    channel: "SCHOOL",
    authority: "NONE",
    dueDate: "2030-05-01",
    proof: "POD1",
    lines: [{ skuId: "BK1", quantity: 1, unitPaise: 9000, costPaise: 7000 }],
  });
  await api("controller", "tradeConfirm", {}, bill);
  const payment = await api("admin", "customerReceipt", {
    reference: "UTR-UI",
    reason: "Statement payment",
    proof: "BANK-UI",
    debtor: "School-A",
    amountPaise: 9000,
    allocations: [{ invoiceId: bill.id, amountPaise: 9000 }],
  });
  await api(
    "controller",
    "reviewSettlement",
    { approve: true, reason: "Confirmed receipt" },
    payment,
  );
  const section=a.locator("details").filter({has:a.getByText("Customer statements and supplier history",{exact:true})}).last();
  await a.getByText("Customer statements and supplier history",{exact:true}).click();
  const code=section.getByLabel("Customer or supplier code");
  await code.fill("School-A");
  await click(a,"Load party statement");
  await section.getByText(/ORIG-UI/).waitFor();
  const [file]=await Promise.all([a.waitForEvent("download"),click(a,"Download printable statement")]);
  const html=fs.readFileSync(await file.path(),"utf8");
  assert.ok(html.includes("ORIG-UI") && html.includes("UTR-UI"));
  assert.doesNotMatch(html,/BANK-UI|<script|Confirmed receipt/i);
  for(const [lang,label,activity] of [["hi","अंतिम शेष","बिल"],["bn","সমাপনী জের","বিল"]]){
    await section.getByLabel("Print language").selectOption(lang);
    const [copy]=await Promise.all([a.waitForEvent("download"),click(a,"Download printable statement")]);
    const printed=fs.readFileSync(await copy.path(),"utf8");
    assert.ok(printed.includes('lang="'+lang+'"') && printed.includes(label) && printed.includes(">"+activity+"<"));
    assert.ok(printed.includes("ORIG-UI") && printed.includes("UTR-UI"));
    assert.doesNotMatch(printed,/BANK-UI|<script|Confirmed receipt/i);
  }
  await section.getByLabel("Print language").selectOption("en");
  const through=section.getByLabel("Statement through");
  await through.fill(new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Kolkata"}).format(new Date()));
  await click(a,"Load party statement");
  await section.getByText(/Matches current documents/).waitFor();
  await a.route("**/reports/party-statement?*",async route=>{
    const response=await route.fetch();
    const json=await response.json();
    json.expected=json.closing+1;
    await route.fulfill({response,json});
  },{times:1});
  await click(a,"Load party statement");
  await section.getByText(/Review required. Open documents/).waitFor();
  assert.ok(await section.getByRole("button",{name:"Download printable statement"}).isDisabled());
  await through.fill("2000-01-01");
  await click(a,"Load party statement");
  const attempts = [];
  const freezePath = "**/reports/statement-archive";
  await a.route(freezePath, async route => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const result = await route.fetch();
    assert.equal(result.status(), 200);
    const {previewDigest} = request.postDataJSON();
    assert.match(previewDigest, /^[a-f0-9]{64}$/);
    attempts.push({ id: (await result.json()).id, key: request.headers()["idempotency-key"], previewDigest });
    if (attempts.length === 1) return route.abort();
    await route.fulfill({ response:result });
  });
  await click(a,"Save historical snapshot");
  await section.getByText(/The response was interrupted/).waitFor();
  assert.equal(attempts.length, 1);
  assert.ok(attempts[0].id && attempts[0].key);
  assert.ok(await section.getByRole("button", {name:"Save historical snapshot"}).isDisabled());
  await click(a,"Retry same request");
  await section.getByText(/Waiting for another administrator/).waitFor();
  await a.unroute(freezePath);
  assert.deepEqual(attempts, [attempts[0], attempts[0]]);
  await section.getByText("1 saved statements for School-A", {exact:true}).waitFor();
  assert.ok(await section.getByRole("button",{name:"Download printable statement"}).isDisabled());
  await c.getByText("Customer statements and supplier history",{exact:true}).click();
  await c.getByLabel("Customer or supplier code",{exact:true}).fill("School-A");
  await click(c,"View saved statements for all dates");
  await c.getByRole("button",{name:/2000-01-01.*Pending/}).click();
  await c.getByLabel("Independent opening (paise)").fill("0");
  await c.getByLabel("Independent closing (paise)").fill("0");
  await c.getByLabel("Register reference",{exact:true}).fill("PRIVATE-CHECK-40");
  const evidenceField=c.getByLabel("Register reference",{exact:true});
  await evidenceField.evaluate(input=>input.form.requestSubmit());
  await evidenceField.press("Enter");
  let reviews = 0;
  c.on("request", req => {
    if (req.method() === "POST" && req.url().endsWith("/reports/statement-verification")) reviews++;
  });
  await c.route("**/reports/statement-archive?*", route => route.abort(), {times:1});
  await click(c,"Verify cutoff");
  await c.getByText(/The change was saved/).waitFor();
  await click(c,"Reopen saved statement");
  await c.getByText(/Cutoff verified/).waitFor();
  assert.equal(reviews, 1);
  console.log("PASS statement retry preserves one snapshot and archive refresh never replays a decision");
  const [verified]=await Promise.all([c.waitForEvent("download"),click(c,"Download printable statement")]);
  const snapshot=fs.readFileSync(await verified.path(),"utf8");
  assert.match(snapshot,/Verified snapshot/);
  assert.doesNotMatch(snapshot,/PRIVATE-CHECK-40|ORIG-UI/);
  await c.getByText("Customer statements and supplier history",{exact:true}).click();
  console.log("PASS historical snapshot, independent cutoff and private register reference");
  await through.fill("");
  await section.getByLabel("Account type").selectOption("SUPPLIER");
  assert.equal(await section.getByText(/ORIG-UI/).count(),0);
  await code.fill("P2");
  await click(a,"Load party statement");
  await section.getByText(/Closing balance/).waitFor();
  await section.getByText(/Supplier activity/).click();
  await section.getByText(/Goods received.*RC-UI/).waitFor();
  const [supplierFile]=await Promise.all([a.waitForEvent("download"),click(a,"Download printable statement")]);
  const supplierHtml=fs.readFileSync(await supplierFile.path(),"utf8");
  assert.match(supplierHtml,/publisher corrections approved by the statement cutoff/);
  for(const [lang,phrase] of [["hi",/\u0905\u0902\u0924\u093f\u092e \u0924\u093e\u0930\u0940\u0916/],
    ["bn",/\u09b6\u09c7\u09b7 \u09a4\u09be\u09b0\u09bf\u0996/]]){
    await section.getByLabel("Print language").selectOption(lang);
    const [copy]=await Promise.all([a.waitForEvent("download"),click(a,"Download printable statement")]);
    const html=fs.readFileSync(await copy.path(),"utf8");
    assert.match(html,phrase);
    assert.doesNotMatch(html,/publisher corrections approved|RC-UI|ORIG-UI|UTR-UI|<script/i);
  }
  await section.getByLabel("Print language").selectOption("en");
  assert.doesNotMatch(supplierHtml,/RC-UI|ORIG-UI|UTR-UI|<script/i);
  await a.getByText("Customer statements and supplier history",{exact:true}).click();
  console.log("PASS customer statement, printable export and supplier switch");
  for (const p of [a, c]) {
    await p
      .getByText("Customer receipts and credit notes", { exact: true })
      .click();
    await click(p, "Refresh customer balances");
    // Both refresh and account selection reload this fieldset. A summary can
    // receive a click while the controls inside it are still disabled.
    const account = p.getByLabel("Settlement account").and(p.locator("select:enabled"));
    await account.waitFor({ state: "visible" });
    if (p === a) {
      await account.selectOption("School-A");
      await account.waitFor({ state: "visible" });
      assert.equal(await account.inputValue(), "School-A");
    }
    const returns = p.getByText("Returns, refunds and reversals", { exact: true });
    await returns.click();
    await returns.and(p.locator("details[open] > summary")).waitFor();
  }
  await a.getByLabel("Original transaction").selectOption(bill.id);
  await a.getByText(/AGREE-UI.*Return by/).waitFor();
  await a.getByLabel("Received BK1").fill("1");
  await click(a, "Add replacement title");
  for (const [label, value] of [
    ["Replacement invoice reference", "SWAP-UI"],
    ["Replacement delivery proof", "DEL-UI-2"],
    ["Replacement due date", "2030-05-01"],
    ["Replacement SKU", "BK1"],
    ["Replacement unit price (INR)", "110"],
    ["Action reference", "EXCHANGE-UI"],
    ["Supporting evidence ID", "INSP-UI"],
    ["Action reason", "Replacement agreed"],
  ])
    await a.getByLabel(label, { exact: true }).fill(value);
  assert.equal(
    await a
      .getByLabel("Replacement invoice reference", { exact: true })
      .inputValue(),
    "SWAP-UI",
  );
  await click(a, "Submit customer action");
  await a.getByText(/EXCHANGE-UI.*PENDING/).waitFor();
  await click(c, "Refresh customer balances");
  await c.getByLabel("Settlement account").and(c.locator("select:enabled")).waitFor();
  const request = c
    .locator("article")
    .filter({ hasText: /EXCHANGE-UI.*PENDING/ });
  await request
    .getByLabel("Independent check evidence")
    .fill("Returned copy checked");
  await request.getByText(/Exchange · SWAP-UI/).waitFor();
  await request.getByLabel("Independent check evidence").press("Enter");
  const [approval] = await Promise.all([
    c.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        /customer-actions\/[^/]+\/review$/.test(r.url()),
    ),
    click(request, "Approve exchange"),
  ]);
  assert.equal(approval.status(), 200);
  await c
    .locator("article strong")
    .filter({ hasText: /RETURN · EXCHANGE-UI · POSTED/ })
    .waitFor();
  const invoices = (await api("admin", "tradeList")).items;
  const swap = invoices.find((x) => x.reference === "SWAP-UI");
  assert.ok(
    swap,
    "Missing replacement among " + invoices.map((x) => x.reference).join(", "),
  );
  assert.equal(Number(swap.outstanding), 2000);
  console.log(
    "PASS browser exchange applies original net and leaves the replacement difference",
  );
  const journals = (await api("admin", "bankDesk")).unmatched.filter(
    (x) => x.reference === "UTR-UI",
  );
  const route = await api("admin", "mapBankEntries", {
    account: "Shop",
    rail: "UPI",
    reason: "Merchant route verified",
    journalIds: journals.map((x) => x.journalId),
  });
  await api(
    "controller",
    "reviewBankMap",
    { approve: true, reason: "Bank route verified" },
    route,
  );
  await a.getByText("Bank and UPI reconciliation", { exact: true }).click();
  await a.getByLabel("Account alias").fill("Shop");
  await a.getByLabel("Statement reference").fill("IMPORT-UI");
  await a.getByLabel("Statement CSV").setInputFiles({
    name: "bank.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "date,rail,direction,reference,amountINR,reversalOf\n2026-01-02,UPI,IN,UTR-UI,90.00,\n",
    ),
  });
  await a.getByText(/1 ready for independent review.*Credits .*90\.00.*Debits .*0\.00/).waitFor();
  assert.match(
    await a.getByLabel("Review statement draft").inputValue(),
    /2026-01-02,UPI,IN,UTR-UI,90\.00,/,
  );
  await a.getByText("Map a bank or UPI statement", { exact: true }).click();
  await a
    .getByLabel("Paste source rows")
    .fill("date,utr,debit,credit\n02/01/2026,UTR-UI,,90.00");
  await click(a, "Inspect columns");
  await a
    .getByLabel("Statement money unit", { exact: true })
    .selectOption("rupees");
  await a.locator("details").filter({has:a.getByText("Map a bank or UPI statement",{exact:true})}).last().getByLabel("Payment rail", { exact: true }).selectOption("UPI");
  await a
    .getByLabel("Statement date format", { exact: true })
    .selectOption("DMY");
  await click(a, "Copy mapped statement to draft");
  assert.match(
    await a.getByLabel("Review statement draft").inputValue(),
    /2026-01-02,UPI,IN,UTR-UI,90.00,/,
  );
  let importKey;
  await a.route("**/bank-statements", async request => {
    importKey = request.request().headers()["idempotency-key"];
    assert.ok((await request.fetch()).ok());
    await request.abort();
  }, { times: 1 });
  await click(a, "Import for independent review");
  await a.locator("details").filter({has:a.getByLabel("Review statement draft")})
    .getByRole("alert").first().waitFor();
  const retry = a.waitForRequest(r => r.url().endsWith("/bank-statements") && r.method()==="POST");
  await click(a, "Retry bank action");
  assert.ok(importKey);
  assert.equal((await retry).headers()["idempotency-key"],importKey);
  await a.getByText(/UTR-UI.*SUGGESTED/).waitFor();
  await c.getByText("Bank and UPI reconciliation", { exact: true }).click();
  await c.getByLabel("Statement review evidence").fill("Bank report compared");
  await c.getByLabel("Statement review evidence").press("Enter");
  await click(c, "Verify journal match");
  await c.getByText(/UTR-UI · MATCHED$/).waitFor();
  console.log("PASS browser UPI statement CSV and independent verification");
} finally {
  await browser.close();
}
