import { checkExplicitDecision, checkExplicitSubmit } from "./explicit-decision.mjs";
import JSZip from "jszip";
import pg from "pg";
import { officeFixtures } from "./office-fixtures.mjs";
import { target } from "../database/target.mjs";
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
assert.equal(process.env.APP_ENV, "test");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const staff = "http://127.0.0.1:4101",
  guest = "http://127.0.0.1:4102";
async function page(url) {
  const p = await browser.newPage();
  p.setDefaultTimeout(12000);
  p.on("dialog", (d) =>
    d.accept(d.type() === "prompt" ? "Verified in person" : ""),
  );
  await p.goto(url);
  return p;
}
const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
async function sign(user) {
  const p = await page(staff);
  await p.getByLabel("Staff ID").fill(user);
  await p.getByLabel("Password").fill(users[user]);
  await click(p, "Sign in");
  await p.getByText("Sign out").waitFor();
  return p;
}
async function action(p, label, suffix) {
  const [r] = await Promise.all([
    p.waitForResponse((r) => r.url().endsWith(suffix)),
    click(p, label),
  ]);
  assert.equal(r.status(), 200, suffix);
  return r.json();
}
async function fill(p, fields) {
  for (const [key, value] of Object.entries(fields))
    await p.locator('input[name="' + key + '"]').fill(value);
}
async function quote() {
  const p = await page(guest + "/collection?event=A");
  await p.getByLabel("Class").selectOption("5");
  await p.getByLabel("Second language").selectOption("Hindi");
  await click(p, "Review quote");
  await p.getByText("Accept this quote and submit").waitFor();
  return p;
}
try {
  const probe = await page(staff);
  await probe.bringToFront();
  await probe.getByText(/Staff desk.*Online/).waitFor();
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  const mode = "**/counter/service-mode";
  await probe.route(mode, async route => {
    await delayed;
    await route.fulfill({json:{mode:"OPEN",requestId:route.request().headers()["x-request-id"]}});
  }, {times:1});
  const pending = probe.waitForRequest(mode);
  await probe.evaluate(() => window.dispatchEvent(new Event("service-change")));
  await pending;
  await probe.evaluate(() => {
    Object.defineProperty(navigator, "onLine", {configurable:true,value:false});
    window.dispatchEvent(new Event("offline"));
  });
  const offline = probe.getByText(/Offline. Reconnect to verify status/);
  await offline.waitFor();
  const finished = probe.waitForResponse(mode);
  release();
  await finished;
  await probe.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.ok(await offline.isVisible());
  await probe.route(mode, route => route.fulfill({json:{mode:"HOLD",requestId:route.request().headers()["x-request-id"]}}), {times:1});
  await probe.evaluate(() => {
    delete navigator.onLine;
    window.dispatchEvent(new Event("online"));
  });
  await probe.getByText(/Transactions and pickups are paused/).waitFor();
  await probe.close();
  console.log("PASS delayed service response cannot override offline status and reconnect refreshes the gate");
  const w = await sign("warehouse");
  await click(w, "Receive");
  await fill(w, { skuId: "BK1", quantity: "2", reference: "DESK-001" });
  const goods = await action(w, "Confirm receive", "/receipts-of-goods");
  assert.equal(goods.quantity, 2);
  await w.getByText("Recorded", { exact: true }).waitFor();
  await fill(w, { skuId: "BK2", quantity: "1", reference: "DESK-002" });
  await action(w, "Confirm receive", "/receipts-of-goods");
  await w.close();
  const c = await sign("cashier");
  await c.getByLabel(/Opening cash/).fill("0");
  await click(c, "Open shift");
  await c.getByLabel("Find a product").fill("BK1");
  await click(c, "Add BK1");
  await c.getByLabel("Quantity BK1").fill("2");
  await click(c, "Review sale");
  await c.getByLabel(/Cash received/).fill("200");
  await c.getByLabel(/I confirm cash and handover/).check();
  const sale = await action(c, "Complete sale", "/sales/checkout");
  const href = await c
    .getByRole("link", { name: "Receipt PDF" })
    .getAttribute("href");
  const pdf = await c.request.get(new URL(href, staff).href);
  assert.equal((await pdf.body()).subarray(0, 5).toString(), "%PDF-");
  await click(c, "Next sale");
  await c.getByText("Find a task", { exact: true }).click();
  await c.getByLabel("Task name", { exact: true }).fill("exchange");
  await action(c, "Find guidance", "/staff/task-guide");
  await click(c, "Go to Return");
  console.log(
    "PASS browser cashier task guide opens return form without posting",
  );
  await fill(c, {
    invoiceId: sale.invoiceId,
    skuId: "BK1",
    quantity: "1",
    reason: "Physical return",
  });
  await fill(c, { receiptId: sale.receiptId });
  const lookup = await action(
    c,
    "Check receipt and eligible items",
    "/returns/eligibility",
  );
  assert.equal(lookup.items.find((x) => x.skuId === "BK1").returned, 0);
  await click(c, "Select BK1");
  const request = await action(c, "Request approval", "/returns");
  const a = await sign("admin");
  const approvals = await action(a, "Approvals", "/approvals");
  assert.equal(approvals.items[0].id, request.id);
  const posted = await action(a, "Approve return", "/confirm");
  assert.equal(posted.state, "REFUNDED");
  await c.getByText("Return payments and vouchers", { exact: true }).click();
  await action(c, "Refresh return payments", "/returns/history");
  await a.getByText("Return payments and vouchers", { exact: true }).click();
  await a.getByLabel(/Exact invoice, receipt/).fill(sale.receiptId);
  await action(a, "Find historical return", "/lookup/" + sale.receiptId);
  await a.getByText("Original cashier unavailable", { exact: true }).click();
  await a.getByLabel("Signed payout reference").fill("ALT-UI-DRAFT");
  await a
    .getByLabel("Reason for alternate verification")
    .fill("Cashier left before recording proof");
  await a.getByLabel(/I verified the customer/).check();
  await a.getByLabel("Signed payout reference").fill("ALT-UI-01");
  assert.equal(await a.getByLabel(/I verified the customer/).isChecked(), false);
  await a.getByLabel(/I verified the customer/).check();
  await action(a, "Submit payout proof for review", "/attest");
  await a.getByText("A different administrator must review this evidence.").waitFor();
  assert.equal(await a.getByLabel("Independent payout evidence").count(), 0);
  await action(c, "Refresh return payments", "/returns/history");
  await c.getByText(/Under independent review/).waitFor();
  assert.equal(await c.getByText("Record completed payout").count(), 0);
  const verifier = await sign("controller");
  await action(verifier, "Approvals", "/approvals");
  await verifier
    .getByText("Return payments and vouchers", { exact: true })
    .click();
  await action(verifier, "Refresh return payments", "/returns/history");
  await verifier.getByLabel("Independent payout evidence").fill("CHECK-UI-01");
  await verifier
    .getByLabel("Verification findings")
    .fill("Reference on slip differs, cashier available");
  await checkExplicitDecision(verifier.getByLabel("Verification findings"));
  await action(verifier, "Reject payout proof", "/decision");
  await verifier.getByText(/Rejected by controller/).waitFor();
  await verifier.close();
  await action(c, "Refresh return payments", "/returns/history");
  console.log(
    "PASS browser historical receipt lookup and independently rejected payout proof",
  );
  const lookupField = c.getByLabel(/Exact invoice, receipt/);
  assert.equal(await lookupField.evaluate(el => el.form === null), true);
  await c.route("**/returns/history", route => route.abort(), {times:1});
  const recordResponse = c.waitForResponse((r) => r.url().endsWith("/paid"));
  c.removeAllListeners("dialog");
  c.on("dialog", (d) => d.accept(d.type() === "prompt" ? "PROOF-UI-01" : ""));
  await click(c, "Record completed payout");
  assert.equal((await recordResponse).status(), 200);
  await c.getByText(/Payout action saved.*Do not pay again/).waitFor();
  assert.ok(await c.getByRole("button", {name:"Record completed payout"}).isDisabled());
  await action(c, "Refresh return payments", "/returns/history");
  await c.getByText(/Paid .*PROOF-UI-01/).waitFor();
  const voucher = await c
    .getByRole("link", { name: "Print return voucher" })
    .getAttribute("href");
  const response = await c.request.get(new URL(voucher, staff).href);
  assert.equal((await response.body()).subarray(0, 5).toString(), "%PDF-");
  console.log("PASS browser completed payout reference and return voucher");
  await a
    .getByRole("button", { name: "Approve return" })
    .waitFor({ state: "detached" });
  await fill(c, {
    invoiceId: sale.invoiceId,
    skuId: "BK1",
    quantity: "1",
    reason: "Physical swap",
    replacementSkuId: "BK2",
  });
  await action(c, "Request approval", "/returns");
  await action(c, "Refresh return payments", "/returns/history");
  await action(c, "Withdraw request", "/withdraw");
  await c.getByText(/WITHDRAWN/).waitFor();
  console.log(
    "PASS browser unposted exchange withdrawal releases the item for another request",
  );
  await fill(c, {
    invoiceId: sale.invoiceId,
    receiptId: sale.receiptId,
    skuId: "BK1",
    quantity: "1",
    reason: "New exchange",
    replacementSkuId: "BK2",
  });
  await action(c, "Request approval", "/returns");
  await click(a, "Refresh");
  await action(a, "Authorize exchange", "/confirm");
  await click(c, "Refresh exchanges");
  const cashIn = c.getByLabel(/Exchange cash received in rupees/);
  await cashIn.fill("399.99");
  assert.equal(await cashIn.evaluate(el => el.form === null), true);
  assert.equal(
    await c
      .getByRole("button", { name: "Complete exchange", exact: true })
      .isDisabled(),
    true,
  );
  await cashIn.fill("500");
  let interrupted;
  await c.route("**/returns/exchanges/*/complete", async route => {
    interrupted = route.request().headers()["idempotency-key"];
    await route.abort();
  }, {times:1});
  await click(c, "Complete exchange");
  await c.getByText(/Do not collect or pay cash or hand over books again/).waitFor();
  await click(c, "Check exchange status");
  const [retried, exchange] = await Promise.all([
    c.waitForRequest(r => r.url().endsWith("/complete")),
    action(c, "Retry exchange action", "/complete"),
  ]);
  assert.ok(interrupted);
  assert.equal(retried.headers()["idempotency-key"], interrupted);
  assert.equal(exchange.differencePaise, 40000);
  assert.equal(exchange.changePaise, 10000);
  assert.equal(exchange.cashReceivedPaise, 50000);
  await c.getByRole("link", { name: "Print replacement receipt" }).waitFor();
  console.log("PASS browser independent exchange review and cashier handover");
  await fill(c, {
    invoiceId: exchange.invoiceId,
    receiptId: exchange.receiptId,
    skuId: "BK2",
    quantity: "1",
    reason: "Cheaper replacement",
    replacementSkuId: "BK1",
  });
  await action(c, "Request approval", "/returns");
  await click(a, "Refresh");
  await action(a, "Authorize exchange", "/confirm");
  await click(c, "Refresh exchanges");
  const complete = c.getByRole("button", {
    name: "Complete exchange",
    exact: true,
  });
  await c.getByLabel(/Exchange payout reference/).waitFor();
  assert.equal(await complete.isDisabled(), true);
  await c.getByLabel(/Exchange payout reference/).fill("UI-PAYBACK-1");
  const staleQueue = await c.evaluate(async () => (await fetch("/api/v1/returns/exchanges")).json());
  let cheaper, completions = 0;
  await c.route("**/returns/exchanges/*/complete", async route => {
    completions++;
    const response = await route.fetch();
    assert.ok(response.ok());
    cheaper = await response.json();
    await route.abort();
  });
  await click(c, "Complete exchange");
  await c.getByText(/Do not collect or pay cash or hand over books again/).waitFor();
  assert.ok(await complete.isDisabled());
  assert.equal(await c.getByRole("link", { name: "Print replacement receipt" }).count(), 0);
  await c.route("**/returns/exchanges", route => route.fulfill({json:{...staleQueue,requestId:route.request().headers()["x-request-id"]}}), {times:1});
  await click(c, "Check exchange status");
  await c.getByRole("button", { name: "Retry exchange action" }).waitFor();
  assert.ok(await complete.isDisabled());
  assert.equal(completions, 1);
  await click(c, "Check exchange status");
  const recoveredLink = c.getByRole("link", { name: "Print replacement receipt" });
  await recoveredLink.waitFor();
  assert.ok((await recoveredLink.getAttribute("href")).includes(cheaper.receiptId));
  assert.equal(completions, 1);
  assert.equal(await complete.count(), 0);
  assert.equal(cheaper.differencePaise, -40000);
  assert.equal(cheaper.payoutReference, "UI-PAYBACK-1");
  console.log("PASS browser cheaper replacement requires fresh payout proof");
  const audit = await action(a, "Audit", "/audit");
  assert.ok(
    audit.items.some((x) => x.op === "authorize" && x.ref === request.id),
  );
  const economics = await action(a, "Economics", "/admin/school-results");
  assert.ok(Array.isArray(economics.items));
  console.log(
    "PASS browser receiving, receipt PDF, refund request, independent authorization, audit and economics",
  );
  await click(a, "Imports");
  await a.getByText("Map a file or pasted table").click();
  const source = a.getByLabel("Source table file");
  for(const [header,title,amount] of [
    ["पुस्तक कोड;शीर्षक;मूल्य;प्रकाशक","हिन्दी","१२.२५"],
    ["বইয়ের কোড;বইয়ের নাম;দাম;প্রকাশক","বাংলা","১২.২৫"]
  ]){
    await source.setInputFiles({name:"regional.csv",mimeType:"text/csv",
      buffer:Buffer.from("\uFEFFsep=;\r\n"+header+"\r\n0008;"+title+";"+amount+";P1","utf16le").swap16()});
    await a.waitForFunction(t=>Array.from(document.querySelectorAll("textarea")).some(el=>el.value.includes(t)),title);
    await click(a,"Copy mapped rows to editor");
    assert.ok((await a.getByLabel("Catalogue CSV").inputValue()).includes('0008,"'+title+'",1225,P1'));
  }
  console.log("PASS browser UTF-16BE Hindi and Bengali headings, separator, prices and text codes");
  for (const [format, buffer] of await officeFixtures()) {
    await source.setInputFiles({
      name: "source.txt",
      mimeType: "application/octet-stream",
      buffer,
    });
    await a
      .getByText(format + " · Local table preview", { exact: true })
      .waitFor();
    if (format === "DOCX" || format === "ODS") {
      const archive = await JSZip.loadAsync(buffer);
      const doc = format === "DOCX";
      const part = doc ? "word/document.xml" : "content.xml";
      const text = await archive.file(part).async("string");
      archive.file(part,doc
        ? text.replace("<w:tr>",'<w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr>')
        : text.replace("<t:table>",'<t:table><t:table-row-group t:display="false">')
              .replace("</t:table>","</t:table-row-group></t:table>"));
      await source.setInputFiles({ name:"shifted.zip",mimeType:"application/octet-stream",
        buffer: await archive.generateAsync({type:"nodebuffer"}) });
      await a.getByText(doc ? "Skipped or wrapped cells" : "Hidden groups").waitFor();
      assert.equal(await a.getByRole("button",{name:"Map selected records"}).count(),0);
      await source.setInputFiles({name:"source.txt",mimeType:"application/octet-stream",buffer});
      await a.getByText(format+" · Local table preview",{exact:true}).waitFor();
    }
    if(format==="Excel XML"){
      for(const [attribute,warning] of [
        ['ss:Formula="=2+2"',/Export formulas, hidden/],
        ['ss:Index="101"',/Invalid or repeated cell position/],
        ['ss:Hidden="1"',/Export formulas, hidden/],
      ]){
        await source.setInputFiles({name:"bad.xml",mimeType:"application/xml",buffer:Buffer.from(buffer.toString().replace('ss:Index="1"',attribute))});
        await a.getByText(warning).waitFor();
        assert.equal(await a.getByRole("button",{name:"Map selected records"}).count(),0);
      }
      await source.setInputFiles({name:"books.xml",mimeType:"application/xml",buffer});
      await a.getByText("Excel XML · Local table preview",{exact:true}).waitFor();
    }
    if (format === "XLSX") {
      const choose = a.getByLabel("Source sheet or table");
      await choose.selectOption("0");
      await a.getByText("Formula cells", { exact: true }).waitFor();
      for (const option of ["2", "3", "4"]) {
        await choose.selectOption(option);
        await a
          .getByText(
            "Export formatted numbers, dates and percentages as literal text",
            { exact: true },
          )
          .waitFor();
      }
      await choose.selectOption("1");
      await a.getByLabel("Header row", { exact: true }).fill("2");
      await a.getByLabel("Final row", { exact: true }).fill("3");
    }
    await click(a, "Map selected records");
    await click(a, "Copy mapped rows to editor");
    assert.ok(
      (await a.getByLabel("Catalogue CSV").inputValue()).includes(
        '0008,"Legacy title",14520,P1',
      ),
      format,
    );
    console.log("PASS browser mapped local " + format + " values");
  }
  await source.setInputFiles({
    name: "blocked.xml",
    mimeType: "application/xml",
    buffer: Buffer.from("<!DOCTYPE x><x/>"),
  });
  await a.getByText(/Remove XML declarations/).waitFor();
  await a
    .getByLabel("Paste source rows")
    .fill(
      "publisher code\tbook name\tSKU\tMRP\nP1\tMapped title\t001\t1,234.50",
    );
  await click(a, "Inspect columns");
  await click(a, "Copy mapped rows to editor");
  assert.ok(
    (await a.getByLabel("Catalogue CSV").inputValue()).includes(
      '001,"Mapped title",123450,P1',
    ),
  );
  let stageKey;
  await a.route("**/api/v1/imports", async route => {
    stageKey = route.request().headers()["idempotency-key"];
    assert.ok((await route.fetch()).ok());
    await route.abort();
  }, {times:1});
  await click(a, "Stage for review");
  await a.getByRole("alert").first().waitFor();
  const [stageRetry] = await Promise.all([
    a.waitForRequest(r => r.method() === "POST" && r.url().endsWith("/imports")),
    click(a, "Stage for review"),
  ]);
  assert.ok(stageKey);
  assert.equal(stageRetry.headers()["idempotency-key"],stageKey);
  await a.getByText("Saved revision 1").waitFor();
  console.log(
    "PASS browser tab-delimited mapping, leading zero and rupee conversion",
  );
  const conn = new pg.Client(target().config);
  await conn.connect();
  try {
    await conn.query(
      "insert into payment_evidence(event_id,payment_id,order_id,kind,amount,occurred,raw_body,signed_at,signature) values('fixture','testpay',gen_random_uuid(),'CAPTURED',500,now(),'{}',1,'test')",
    );
    await conn.query(`insert into payment_conflicts(event_id,payment_id,order_id,body_hash,raw_body,signed_at,signature)
      select event_id,payment_id,order_id,'different','{}',2,'test' from payment_evidence where event_id='fixture'`);
  } finally {
    await conn.end();
  }
  await click(a, "Administration");
  await a.getByText("Digital payment exceptions", { exact: true }).click();
  await click(a, "Refresh payment evidence");
  await a.getByLabel("Evidence reference", { exact: true }).fill("CASE01");
  await a
    .getByLabel("Evidence reviewed", { exact: true })
    .fill("Checked simulated capture");
  await action(a, "Submit payment finding", "/payment-cases/open");
  {
    await a.getByText("Review invoice OCR", { exact: true }).click();
    const choose = async (data) =>
      a.getByLabel("Invoice review JSON").setInputFiles({
        name: "review.json",
        mimeType: "application/json",
        buffer: Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data)),
      });
    await choose({});
    await a.getByText(/Choose a supported eight-line/).waitFor();
    const scan = {
      sha256: "a".repeat(64),
      postingAllowed: false,
      status: "REVIEW",
      lines: ["fixture"],
      issues: ["CHECK"],
      rows: Array.from({ length: 8 }, (_, i) => ({
        serial: i + 1,
        quantity: 1,
        rateRupees: 100,
        discountPercent: 0,
        amountRupees: i ? 100 : 10,
      })),
      total: { quantity: 8, amountRupees: 800 },
    };
    const raw = JSON.stringify(scan);
    for (const invalid of [
      Buffer.from(raw.replace('"quantity":1','"qu\\u0061ntity":0,"quantity":1')),
      Buffer.from(raw.replace('"quantity":1','"quantity":1.00000000000000001')),
      Buffer.from(raw.replace("fixture","ÿ"),"latin1"),
    ]) {
      await choose(scan);
      await a.getByLabel("Invoice verification notes").waitFor();
      await choose(invalid);
      await a.getByText(/Choose a supported eight-line/).waitFor();
      assert.equal(await a.getByLabel("Invoice verification notes").count(),0);
    }
    await choose(scan);
    const save = a.getByText("Download review notes", { exact: true });
    await a
      .getByLabel("Invoice verification notes")
      .fill("Compare retained original");
    assert.ok(await save.isDisabled());
    await a.getByLabel("Amount ₹ line 1", { exact: true }).fill("100");
    const rate = a.getByLabel("Rate ₹ line 1", {exact:true});
    await rate.fill("101");
    assert.ok(await save.isDisabled());
    await rate.fill("99");
    assert.ok(await save.isDisabled());
    await rate.fill("100");
    const [notes] = await Promise.all([
      a.waitForEvent("download"),
      save.click(),
    ]);
    const result = JSON.parse(readFileSync(await notes.path(), "utf8"));
    assert.equal(result.postingAllowed, false);
    assert.deepEqual(result.edits, [
      { line: 1, field: "amountRupees", before: 10, after: 100 },
    ]);
    await a.getByText("Clear invoice review", { exact: true }).click();
    console.log(
      "PASS browser invoice preview, discrepancy block and local correction notes",
    );
  }
  await a
    .getByText("Map a legacy balance or directory", { exact: true })
    .click();
  await a
    .getByLabel("Paste source rows")
    .fill("name,revision,contact,supplier code\nNew Books,0,,NEWBOOKS");
  await click(a, "Inspect columns");
  await a.getByLabel("Business record type").selectOption("SUPPLIER");
  await click(a, "Copy mapped batch to review");
  assert.ok(
    (await a.getByLabel("Review and correct CSV").inputValue()).includes(
      'SUPPLIER,"NEWBOOKS","New Books"',
    ),
  );
  await a.getByLabel("Batch reference").fill("DIR-01");
  await a.getByLabel("Evidence and reason").fill("Checked new vendor file");
  await action(a, "Submit batch for review", "/controls/batches");
  await a.getByText(/DIR-01 .*Awaiting review/).waitFor();
  const controller = await sign("controller");
  await controller.getByText("Find a task", { exact: true }).click();
  await controller
    .getByLabel("Task name", { exact: true })
    .fill("payment exceptions");
  await action(controller, "Find guidance", "/staff/task-guide");
  await click(controller, "Go to Administration");
  await click(controller, "Refresh payment evidence");
  const queue = controller.getByLabel("Payment work queue");
  await queue.selectOption("Verified");
  await controller.getByText("No matching payments").waitFor();
  await queue.selectOption("Awaiting review");
  await controller
    .getByLabel("Find payment, order, status, reference or reviewer")
    .fill("case01");
  await action(controller, "Accept finding", "/decision");
  await controller.getByText("No matching payments").waitFor();
  await queue.selectOption("Escalated");
  await controller
    .getByText(/ESCALATE · admin · Checked.*Accepted by controller/)
    .waitFor();
  await controller.getByText(/Latest conflict received/).waitFor();
  await controller.getByText(/Escalation accepted/).waitFor();
  assert.equal(await controller.getByRole("button",{name:"Submit payment finding"}).count(),0);
  const registerLink=controller.getByRole("link",{name:"Download payment review register"});
  assert.equal(await registerLink.count(),0);
  await controller.getByLabel("Find payment, order, status, reference or reviewer").fill("");
  const exportURL=new URL(await registerLink.getAttribute("href"),staff);
  assert.equal(exportURL.searchParams.get("queue"),"Escalated");
  const exported=await controller.request.get(exportURL.href);
  assert.equal(exported.status(),200);
  assert.equal((await exported.body()).subarray(0,2).toString(),"PK");
  console.log("PASS browser independent payment exception escalation and queue export");
  await controller.getByText(/DIR-01 .*Awaiting review/).click();
  await click(controller, "Approve and post");
  await controller.getByText(/DIR-01 .*Posted/).waitFor();
  await controller.getByText("Supplier and customer directory").click();
  await controller.getByLabel("Find account").fill("NEWBOOKS");
  await controller.getByText("Edit NEWBOOKS").waitFor();
  console.log(
    "PASS browser supplier CSV preview, submission and independent directory publication",
  );
  await a.getByText("Seasonal demand by location", { exact: true }).click();
  await a.getByLabel("Demand location").fill("shop");
  await click(a, "Compare weekly forecasts");
  await a.getByText(/shop · Week starting/).waitFor();
  await a.getByText("UPI signs and investigations", { exact: true }).click();
  await click(a, "Refresh payees");
  const signForm = a
    .locator("form")
    .filter({ hasText: "Propose merchant address" });
  for (const [key, value] of Object.entries({
    locationId: "A",
    label: "Books",
    address: "books@test",
    reference: "SIGN01",
    reason: "Confirmed with bank",
  }))
    await signForm.locator('[name="' + key + '"]').fill(value);
  await action(a, "Propose merchant address", "/payees/proposals");
  await a.getByText("Another administrator must review this proposal.").waitFor();
  assert.equal(await a.getByRole("button",{name:"Approve merchant"}).count(),0);
  await controller
    .getByText("UPI signs and investigations", { exact: true })
    .click();
  await click(controller, "Refresh payees");
  await action(controller, "Approve merchant", "/decision");
  console.log(
    "PASS browser seasonal review and two-person merchant configuration",
  );
  await c.close();
  const combined = await page(guest + "/collection?event=A");
  for (let i = 0; i < 2; i++) {
    await combined.getByLabel("Class").selectOption("5");
    await combined.getByLabel("Second language").selectOption(i===0?"Bengali":"Hindi");
    await click(
      combined,
      i === 0 ? "Include this set and choose another child" : "Review quote",
    );
  }
  await combined.getByText("Accept this quote and submit").waitFor();
  assert.equal(await combined.getByText(/^Subtotal /).count(), 2);
  await combined.getByRole("heading", {name:/Child 1 .*Bengali/}).waitFor();
  await combined.getByRole("heading", {name:/Child 2 .*Hindi/}).waitFor();
  // A reviewed quote clears the picker. Start a new two-child selection.
  await combined.getByLabel("Class").selectOption("5");
  await combined.getByLabel("Second language").selectOption("Bengali");
  assert.equal(await combined.getByText("Accept this quote and submit").count(),0);
  await click(combined, "Include this set and choose another child");
  await combined.getByLabel("Class").selectOption("5");
  await combined.getByLabel("Second language").selectOption("Hindi");
  await click(combined,"Review quote");
  await combined.getByText("Accept this quote and submit").waitFor();
  await combined
    .getByText("Review a change by title or SKU", { exact: true })
    .click();
  await combined.getByLabel("Set to change").selectOption("2");
  await combined
    .getByLabel("Change request", { exact: true })
    .fill("remove BK3");
  const proposal = await action(
    combined,
    "Preview set change",
    "/assistant/interpret",
  );
  assert.equal(proposal.childNumber, 2);
  assert.equal(proposal.item.skuId, "BK3");
  await combined.getByText(/Previous .*Revised .*Difference/).waitFor();
  const revised = await action(
    combined,
    "Apply to draft quote",
    "/assistant/confirm",
  );
  assert.equal(revised.totalPaise, proposal.preview.totalPaise);
  assert.equal(revised.state, "DRAFT");
  console.log(
    "PASS guided draft preview and explicit selection of the second child",
  );
  await combined.goto(guest + "/");
  await combined.getByText(/Use collection details to review each child/).waitFor();
  assert.equal(await combined.getByRole("button",{name:"Edit booklist"}).count(),0);
  await combined.getByRole("link",{name:"Collection details, receipts and refunds"}).click();
  await combined.getByText(/Child 2 ·/).first().waitFor();
  await click(combined, "Withdraw");
  await combined.getByText("CANCELLED", { exact: true }).waitFor();
  await combined.close();
  console.log("PASS browser combined child quote and subtotals");
  const first = await quote();
  await first.getByText("Order help", { exact: true }).click();
  await first.getByLabel("Order question", { exact: true }).fill("मेरा ऑर्डर");
  const hint = await action(first, "Find guidance", "/public/order-guide");
  assert.equal(hint.intent, "TRACK_OWN_ORDER");
  await first.getByLabel("Order question", {exact:true}).fill("আমার অর্ডার");
  await action(first,"Find guidance","/public/order-guide");
  await first.getByText(/নিজের অর্ডার/).waitFor();
  await click(first, "Show me on this page");
  assert.equal(
    await first
      .locator("[data-guide=track]")
      .evaluate((el) => document.activeElement === el),
    true,
  );
  await first.getByText("Save your private restore secret").click();
  const id = await first
    .getByText("Order reference", { exact: true })
    .locator("..")
    .locator("strong")
    .innerText();
  const secret = await first.locator("details b").innerText();
  await first.emulateMedia({media:"print"});
  assert.equal(await first.locator("details b").isVisible(),false);
  await first.emulateMedia({media:"screen"});
  await click(first,"Check my handwritten slip");
  const slip=secret.toUpperCase().match(/.{1,4}/g).join(" ");
  for(const entry of ["incorrect",slip]){
    await first.getByLabel("Reference on slip").fill(id);
    await first.getByLabel("Secret on slip").fill(entry);
    await click(first,"Verify my slip");
    await first.getByText(entry===slip?/Slip verified/:/details did not match/).waitFor();
  }
  console.log("PASS browser handwritten recovery slip rejects transcription errors and hides from print");
  const restored = await page(guest + "/collection");
  await restored.getByText("Recover an existing order").click();
  await fill(restored, { id, secret:slip });
  const recovered = await action(restored, "Recover order", "/guest/recover");
  assert.equal(recovered.id, id);
  assert.ok(recovered.secret !== secret);
  await action(restored, "Withdraw", "/withdraw");
  await restored.getByText("CANCELLED", { exact: true }).waitFor();
  const second = await quote();
  await click(second, "Accept this quote and submit");
  await second.getByText("SUBMITTED", { exact: true }).waitFor();
  const reviewer = await sign("reviewer");
  await click(reviewer, "Claim");
  await action(reviewer, "Reject", "/reject");
  await second.getByText("CANCELLED", { exact: true }).waitFor();
  console.log(
    "PASS browser guest restore, withdrawal and independent order rejection",
  );
  const buyer = await quote();
  await click(buyer, "Accept this quote and submit");
  await click(reviewer, "Claim");
  await click(reviewer, "Approve and hold");
  await click(buyer, "Pay cash at pickup");
  await buyer.getByText("Cash still due").waitFor();
  const counter = await sign("school");
  await counter.getByLabel(/Opening cash/).fill("0");
  await click(counter, "Open shift");
  await counter.getByLabel("Address read from physical QR").fill("books@test");
  await action(counter, "Verify physical sign", "/counter/payee/check");
  const verifiedSign = counter.getByText(/Physical UPI sign .*VERIFIED/);
  await verifiedSign.waitFor();
  await verifiedSign.click();
  await counter.route("**/counter/payee", route => route.abort(), {times:1});
  await click(counter, "Refresh sign status");
  await counter.getByText(/Physical UPI sign .*Sign check unavailable/).waitFor();
  assert.equal(await verifiedSign.count(),0);
  await click(counter, "Refresh sign status");
  await verifiedSign.waitFor();
  await click(counter, "Orders");
  await counter.getByLabel(/Cash received/).fill("1000");
  await checkExplicitSubmit(counter.getByLabel(/Cash received/));
  const paid = await action(counter, "Confirm cash", "/cash");
  await a.getByText("Lost guest access", { exact: true }).click();
  const hold = a
    .locator("form")
    .filter({ hasText: "Pause pickup for verification" });
  for (const [key, value] of Object.entries({
    orderId: paid.id,
    receiptId: paid.receiptId,
    eventId: "A",
    amountRupees: (paid.totalPaise / 100).toFixed(2),
    evidence: "EVIDENCE01",
    reason: "Restore code unavailable",
  }))
    await hold.locator('[name="' + key + '"]').fill(value);
  await action(a, "Pause pickup for verification", "/guest-access/hold");
  await buyer.getByText(/Pickup paused for access verification/).waitFor();
  assert.equal(await buyer.getByText(paid.receiptId, { exact: false }).count(), 0);
  assert.equal(await buyer.getByRole("link", { name: /Print original cash receipt/ }).count(), 0);
  await a.getByText("A different administrator must review your request.", {exact:true}).waitFor();
  assert.equal(await a.getByRole("button",{name:"Record recovery decision"}).count(),0);
  await controller.getByText("Lost guest access", { exact: true }).click();
  await click(controller, "Refresh recovery cases");
  const verify = controller
    .locator("form")
    .filter({ hasText: "Record recovery decision" });
  await verify.locator("[name=evidence]").fill("EVIDENCE02");
  await verify.locator("[name=reason]").fill("Original verified");
  await verify.locator("select").selectOption("issue");
  await action(controller, "Record recovery decision", "/review");
  const replacement = await controller.locator(".bill code").innerText();
  await controller.emulateMedia({media:"print"});
  assert.equal(await controller.locator(".bill code").isVisible(), false);
  await controller.emulateMedia({media:"screen"});
  await click(controller, "Hide code");
  const family = await page(guest + "/collection");
  await family.getByText("Recover an existing order").click();
  await fill(family, { id: paid.id, secret: replacement });
  await action(family, "Recover order", "/guest/recover");
  for(const actor of [a,controller])await actor.getByText("Incident pause and restart",{exact:true}).click();
  async function incident(actor,label,evidence){
    await action(actor,"Check incident status","/admin/incident-status");
    await actor.getByLabel("Incident evidence reference").fill(evidence);
    await actor.getByLabel("Incident reason").fill("Checked service integrity");
    if(label==="Approve restart"){
      await actor.getByLabel("I verified reconciliation and integrity checks").check();
      const box=actor.getByLabel("I checked all outstanding allocations with staff");
      if(await box.count())await box.check();
    }
    await action(actor,label,"/incident-status/global");
    await actor.getByText(new RegExp(evidence+" · Checked service integrity")).waitFor();
  }
  await incident(a,"Pause transactions","WEB-HALT");
  await a.getByText("Service mode · HOLD").waitFor();
  await a.bringToFront();
  assert.equal((await (await a.request.get(staff+"/api/v1/counter/service-mode")).json()).mode,"HOLD");
  await a.getByText(/Transactions and pickups are paused/).waitFor();
  const visitor=await page(guest);
  await visitor.getByText(/Transactions and pickups are paused/).waitFor();
  await visitor.close();
  await incident(a,"Request full restart","WEB-READY");
  await incident(controller,"Approve restart","WEB-ACCEPT");
  await controller.getByText("Service mode · OPEN").waitFor();
  console.log("PASS browser service hold and independent restart");
  await controller.close();
  await a.close();
  console.log(
    "PASS browser physical sign check and supervised one-time access recovery",
  );
  await family
    .getByText("Report a payment or pickup problem", { exact: true })
    .click();
  const language=family.getByRole("combobox",{name:/^Language/});
  const dialogs=[];
  family.removeAllListeners("dialog");
  const cancel=async d=>{dialogs.push(d.message());await d.dismiss()};
  family.on("dialog",cancel);
  const fundedVersion = async () => {
    const response = await family.request.get(guest + "/api/v1/guest/orders/" + paid.id);
    assert.equal(response.status(), 200);
    const current = await response.json();
    assert.equal(current.id, paid.id);
    assert.equal(current.state, "FUNDED");
    assert.equal(current.receiptId, paid.receiptId);
    assert.equal(current.totalPaise, paid.totalPaise);
    assert.ok(!current.dispute && !current.exception);
    assert.ok(Number.isInteger(current.version));
    return current.version;
  };
  const beforeCancel = await fundedVersion();
  for(const [lang,problem,refund,check,reason,status] of [
    ["hi","जाँच के लिए वितरण रोकें","न लिए गए सामान की धनवापसी माँगें","स्वतंत्र जाँच","कारण लिखें","भुगतान मिला"],
    ["bn","যাচাইয়ের জন্য সংগ্রহ স্থগিত করুন","না নেওয়া সামগ্রীর টাকা ফেরত চান","আলাদা যাচাই","কারণ লিখুন","টাকা পাওয়া গেছে"]
  ]){
    await language.selectOption(lang);
    await click(family,problem);
    assert.ok(dialogs.at(-1).includes(check));
    assert.equal(await fundedVersion(), beforeCancel);
    await click(family,refund);
    assert.ok(dialogs.at(-1).includes(reason));
    await family.getByText(status, { exact: true }).waitFor();
    assert.equal(await fundedVersion(), beforeCancel);
    await family.evaluate(()=>window.dispatchEvent(new Event("offline")));
    await family.getByText(lang==="hi"?/ऑफ़लाइन हैं/:/অফলাইন।/).waitFor();
    await family.evaluate(()=>window.dispatchEvent(new Event("online")));
    const path=await family.locator('a[href*="/receipt?lang="]').getAttribute("href");
    const pdf=await family.request.get(new URL(path,guest).href);
    assert.equal(pdf.headers()["content-language"],lang);
    assert.match(pdf.headers()["cache-control"],/no-store/);
  }
  await language.selectOption("en");
  family.off("dialog",cancel);
  family.on("dialog",d=>d.accept(d.type()==="prompt"?"Verified in person":""));
  console.log("PASS Hindi and Bengali dispute and refund cancellations leave the funded order intact");
  await action(family, "Pause pickup for review", "/cases");
  await family.getByText(/Pickup paused for independent review/).waitFor();
  await family.goto(guest + "/");
  await family.getByText(/Pickup paused\. Open collection details/).waitFor();
  assert.equal(await family.getByRole("button",{name:/Generate pickup code/}).count(),0);
  await family.getByRole("link",{name:"Collection details, receipts and refunds"}).click();
  await family.getByText(/Pickup paused for independent review/).waitFor();
  await reviewer.getByText(/PAYMENT dispute/).waitFor();
  const lead = await sign("admin");
  await click(lead, "Administration");
  await lead
    .getByText("Open payment and service cases", { exact: true })
    .click();
  await action(lead, "Refresh open cases", "/service-backlog");
  await lead.getByLabel("Case category").selectOption("GUEST_DISPUTE");
  await lead.getByLabel("Case reference or responsible staff").fill(paid.id);
  await lead.getByText(/1 of .*open issues/).waitFor();
  await lead.route("**/service-backlog", route => route.abort(), { times: 1 });
  await click(lead, "Refresh open cases");
  await lead.getByRole("alert").first().waitFor();
  assert.equal(await lead.getByLabel("Case category").count(), 0);
  await lead.close();
  await reviewer.getByLabel("Dispute evidence reference").fill("DISPUTE-001");
  await reviewer
    .getByLabel("Resolution findings")
    .fill("Verified original receipt with family");
  await reviewer.getByLabel(/I verified the receipt, collection/).check();
  await reviewer.getByLabel("Dispute evidence reference").fill("DISPUTE-002");
  assert.equal(await reviewer.getByLabel(/I verified the receipt, collection/).isChecked(),false);
  await reviewer.getByLabel(/I verified the receipt, collection/).check();
  await action(reviewer, "Resolve and resume pickup", "/case-resolution");
  await family.getByText(/reviewed. Generate a new code/).waitFor();
  console.log(
    "PASS browser paid dispute pause and independent pickup resumption",
  );
  await click(family, "Request refund of uncollected items");
  await family.getByText(/Pickup paused during refund review/).waitFor();
  assert.equal(await family.getByText("Generate pickup code").count(), 0);
  await click(reviewer, "Authorize cash refund");
  await counter
    .getByText(/Ask the guest to generate a fresh refund code/)
    .waitFor();
  await click(family, "Generate refund code");
  const recipientCode = await family.getByTestId("refund-code").innerText();
  assert.match(recipientCode, /^[a-f0-9]{12}$/);
  await counter.getByLabel("Guest refund code").fill(recipientCode);
  await counter.getByLabel("Disbursement reference").fill("PAID-UI-01");
  await counter.getByLabel("Receipt and recipient verified").check();
  await counter.getByLabel("Disbursement reference").fill("PAID-UI-02");
  assert.equal(await counter.getByLabel("Receipt and recipient verified").isChecked(), false);
  await counter.getByLabel("Disbursement reference").fill("PAID-UI-01");
  // Keyboard submission must also require renewed confirmation after editing the reference.
  await counter.getByLabel("Disbursement reference").press("Enter");
  assert.equal(await counter.getByLabel("Receipt and recipient verified").evaluate(box => box.validity.valueMissing), true);
  await counter.getByLabel("Receipt and recipient verified").check();
  const paymentField = counter.getByLabel("Disbursement reference");
  await paymentField.evaluate(input => {
    input.form.addEventListener("submit", () => {
      input.dataset.submitted = "yes";
    }, {once:true});
  });
  await paymentField.press("Enter");
  assert.equal(await paymentField.getAttribute("data-submitted"), null);
  const payoutResponse = counter.waitForResponse((r) =>
    r.url().endsWith("/refund-payment"),
  );
  await counter.getByRole("button", { name: /^Record cash refund/ }).click();
  assert.equal((await payoutResponse).status(), 200);
  await family.getByText("REFUNDED", { exact: true }).waitFor();
  await counter.getByText("Guest cash history", { exact: true }).click();
  await counter.getByLabel("Guest order or receipt ID").fill(paid.receiptId);
  const history = await action(
    counter,
    "Check guest cash",
    "/cash-history/" + paid.receiptId,
  );
  assert.equal(history.refundedPaise, paid.totalPaise);
  await counter.getByText(/PAID-UI-01 · Recipient code verified/).waitFor();
  console.log(
    "PASS browser refund recipient code and posted guest cash lookup",
  );
  for(const p of [counter,family]){
    const path=await p.getByRole("link",{name:"Print original cash receipt (PDF)"}).getAttribute("href");
    const receipt=await p.request.get(new URL(path,p.url()).href);
    assert.match(receipt.headers()["cache-control"],/no-store/);
    assert.equal((await receipt.body()).subarray(0,5).toString(),"%PDF-");
  }
  console.log("PASS browser guest and local counter original cash receipt after refund");
  for(const lang of ["hi","bn"]){
    await language.selectOption(lang);
    const path=await family.locator('a[href*="/bill?lang="]').getAttribute("href");
    const translated=await family.request.get(new URL(path,guest).href);
    assert.equal(translated.headers()["content-language"],lang);
    assert.equal((await translated.body()).subarray(0,5).toString(),"%PDF-");
  }
  await language.selectOption("en");
  const refundLink = await family
    .getByRole("link", { name: "Print cash refund (PDF)" })
    .getAttribute("href");
  const refund = await family.request.get(new URL(refundLink, guest).href);
  assert.equal((await refund.body()).subarray(0, 5).toString(), "%PDF-");
  await family.goto(guest + "/");
  await family.getByText(/Cash returned for uncollected items/).waitFor();
  assert.equal(await family.getByLabel("Order progress").count(),0);
  console.log(
    "PASS browser guest pickup freeze, independent approval and cash refund payment",
  );
} finally {
  await browser.close();
}
