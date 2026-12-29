import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { call } from "../packages/api-client/index.ts";

assert.equal(process.env.APP_ENV,"test");
assert.equal(process.env.NBBH_DRILL,"disposable");
const users=JSON.parse(readFileSync(".local/test/users.json"));
const base="http://127.0.0.1:4100";
async function login(userId){
  const {token}=await call("login",{base,body:{userId,password:users[userId]}});
  return (op,body,row={})=>call(op,{base,token,body,id:row.id,version:row.version,key:randomUUID()});
}
const maker=await login("admin"),checker=await login("controller"),wh=await login("warehouse");
const prefix=randomUUID().slice(0,8).toUpperCase();
const refs=[prefix+"-A",prefix+"-B"];
const orders=[];
for(const reference of refs){
  const draft=await maker("purchase",{reference,skuId:"BK204",publisher:"P100",
    quantity:2,destination:"shop",expectedAt:new Date(Date.now()+86400000).toISOString()});
  orders.push(await checker("signPurchase",{},draft));
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
try {
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(15000);
  const click=name=>page.getByRole("button",{name,exact:true}).click();
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill("admin");
  await page.getByLabel("Password").fill(users.admin);
  await click("Sign in");
  await click("Stock control");
  const [a,b]=refs.map(hasText=>page.locator("section").filter({hasText}));
  await a.getByLabel("Billing method").selectOption("split");
  await a.getByLabel("BK204 billed units").fill("1");
  await b.getByLabel("Billing method").selectOption("split");
  assert.equal(await a.getByLabel("Billing method").inputValue(),"split");
  assert.equal(await a.getByLabel("BK204 billed units").inputValue(),"1");
  await b.getByLabel("Billing method").selectOption("full");
  assert.equal(await a.getByLabel("BK204 billed units").inputValue(),"1");
  console.log("PASS independent split billing forms");
  const received=await wh("acceptGoods",{quantity:2,reference:prefix+"-GR"},orders[0]);
  const bill=(n,row)=>maker("splitInvoice",{reference:prefix+"-BILL"+n,invoiceDate:"2026-12-10",
    lines:[{skuId:"BK204",quantity:1,unitPaise:7000}]},row);
  const first=await bill(1,received);
  await click("Supplier ledger");
  await page.getByLabel("Entry type").selectOption("PAYMENT");
  const purchase=page.getByLabel("Matched purchase");
  await purchase.selectOption(refs[0]);
  await bill(2,first);
  await click("Refresh");
  await page.getByText(/Invoice or balance changed/).waitFor();
  assert.equal(await purchase.inputValue(),"");
  await purchase.selectOption(refs[0]);
  await page.getByLabel("Amount unit").selectOption("paise");
  await page.getByLabel("Amount in paise").fill("100");
  await page.getByLabel("Entry type").selectOption("ADVANCE");
  assert.equal(await page.getByLabel("Amount in paise").inputValue(),"");
  console.log("PASS changed payment evidence requires reselection and new entry clears stale amounts");
  await click("Bank reconciliation");
  await page.getByText("Import statement debits",{exact:true}).click();
  const csv=page.getByLabel("Statement CSV"),verified=page.getByLabel(/I checked this extract/);
  await csv.fill("incomplete extract");
  assert.ok(await verified.isDisabled());
  const extract=ref=>"date_ist,reference,counterparty,direction,amount_paise,currency,invoice\n"+
    "2026-01-02,"+ref+",P1,DEBIT,19000,INR,";
  await csv.fill(extract("FIRST"));
  await verified.check();
  await csv.fill(extract("REVISED"));
  assert.equal(await verified.isChecked(),false);
  await verified.check();
  await page.getByLabel("Choose a CSV file").setInputFiles({
    name:"new.csv",mimeType:"text/csv",buffer:Buffer.from(extract("REPLACED"))
  });
  await page.waitForFunction(({el,text})=>el.value===text,{el:await csv.elementHandle(),text:extract("REPLACED")});
  assert.equal(await verified.isChecked(),false);
  console.log("PASS replacing statement evidence clears verification");
  await click("Packing & dispatch");
  const routes=page.locator("details").filter({has:page.getByText("School receiving points",{exact:true})}).last();
  await routes.getByText("School receiving points",{exact:true}).click();
  await routes.getByLabel("School packing station").selectOption("C");
  await routes.getByLabel("shop",{exact:true}).check();
  await routes.getByLabel("School instruction or reference").fill("Fixture route letter");
  await routes.getByLabel(/I verified the school/).check();
  page.on("dialog",dialog=>dialog.accept());
  let firstKey;
  await page.route("**/admin/school-routes",async route=>{
    firstKey=route.request().headers()["idempotency-key"];
    assert.ok((await route.fetch()).ok());
    await route.abort();
  },{times:1});
  await click("Submit receiving points for review");
  await routes.getByRole("alert").waitFor();
  const retry=page.waitForRequest(r=>r.method()==="POST"&&r.url().endsWith("/admin/school-routes"));
  await click("Submit receiving points for review");
  assert.ok(firstKey);
  assert.equal((await retry).headers()["idempotency-key"],firstKey);
  await routes.getByText(/Submitted for review/).waitFor();
  await routes.getByLabel("Reason for decision").fill("Withdraw synthetic route");
  await routes.getByLabel(/I checked this decision/).check();
  await click("Withdraw proposal");
  await routes.getByText(/Proposal closed/).waitFor();
  console.log("PASS dropped route confirmation replays the same command and withdrawal closes it");
} finally {
  await browser.close();
}
