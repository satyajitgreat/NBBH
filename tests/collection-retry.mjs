import assert from "node:assert/strict";
import {chromium} from "playwright-core";
assert.equal(process.env.APP_ENV,"test");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
const home="http://127.0.0.1:4102/collection?event=A";
try{
  const context=await browser.newContext({viewport:{width:320,height:740}});
  const p=await context.newPage();
  p.setDefaultTimeout(15000);
  const consent=page=>page.getByRole("button",{name:"Accept this quote and submit"});
  await p.goto(home);
  await p.getByLabel("Class").selectOption("5");
  await p.getByLabel("Second language").selectOption("Hindi");
  const feed="**/api/v1/guest/updates*";
  const drop=async(suffix,click)=>{
    let attempts=0;
    await p.route(feed,r=>r.abort());
    await p.route("**/guest/orders/*/"+suffix,async r=>{
      const result=await r.fetch();
      assert.equal(result.status(),200);
      attempts++;
      await r.abort();
    });
    await click();
    await p.getByText(/Status unknown/).waitFor();
    assert.equal(attempts,1);
    await p.unroute(feed);
    await p.getByText(/Status unknown/).waitFor({state:"hidden"});
    assert.equal(attempts,1);
  };
  await drop("quotes",()=>p.getByRole("button",{name:"Review quote"}).click());
  await consent(p).waitFor();
  const id=await p.evaluate(()=>sessionStorage.getItem("nbbh:order"));
  assert.ok(id);
  const [other]=await Promise.all([context.waitForEvent("page"),p.evaluate(()=>{window.open(location.href,"_blank")})]);
  other.setDefaultTimeout(15000);
  let resume;
  const paused=new Promise(resolve=>{resume=resolve});
  await other.route(feed,async r=>{await paused;await r.continue()});
  assert.notEqual(other,p);
  await consent(other).waitFor();
  let rejected=false;
  await other.route("**/guest/orders/*/submit",async r=>{
    const result=await r.fetch();
    rejected=[409,412].includes(result.status());
    await r.fulfill({response:result});
  });
  await drop("submit",()=>consent(p).click());
  await p.locator(".status").filter({hasText:"SUBMITTED"}).waitFor();
  await Promise.all([other.waitForResponse(r=>r.url().endsWith("/submit")),consent(other).click()]);
  resume();
  assert.ok(rejected);
  await other.locator(".status").filter({hasText:"SUBMITTED"}).waitFor();
  assert.equal(await consent(other).count(),0);
  for(const tab of [p,other])assert.equal(await tab.evaluate(()=>sessionStorage.getItem("nbbh:order")),id);
  const picker=p.getByRole("combobox",{name:/^Language/});
  for(const [lang,warning,retry] of [
    ["hi","ऑर्डर फिर नहीं खुला","फिर कोशिश करें"],
    ["bn","অর্ডার খোলা যায়নি","আবার চেষ্টা করুন"]
  ]){
    await picker.selectOption(lang);
    const path="**/guest/orders/"+id;
    await p.route(path,r=>r.abort());
    await p.goto("http://127.0.0.1:4102/");
    await p.getByText(warning,{exact:false}).waitFor();
    await p.unroute(path);
    await p.getByRole("button",{name:retry,exact:true}).first().click();
    await p.getByText(id,{exact:true}).first().waitFor();
    assert.equal(await p.locator("html").getAttribute("lang"),lang);
    console.log("PASS "+lang+" bookshop retry restores submitted order");
  }
  console.log("PASS interrupted quote and submit responses with one write each and stale tab recovery",rejected?"version checked":"feed refreshed");

}finally{await browser.close()}
