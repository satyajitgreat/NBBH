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
  const optional=await browser.newPage();
  optional.setDefaultTimeout(12000);
  await optional.route("**/public/events/A/catalogue",async route=>{
    const response=await route.fetch();
    const json=await response.json();
    for(const recipe of json.items)
      for(const line of recipe.items) if(line.skuId==="BK4") line.optional=true;
    await route.fulfill({response,json});
  });
  await optional.goto(home);
  for(let i=0;i<2;i++){
    await optional.getByLabel("Class").selectOption("5");
    await optional.getByLabel("Second language").selectOption("Hindi");
    await optional.getByText("School set",{exact:true}).waitFor();
    const panel=optional.locator("details").filter({hasText:"Review items / Request changes"});
    if(!await panel.evaluate(d=>d.open))await panel.locator("summary").click();
    const extra=panel.locator(".line").filter({hasText:"Notebook"});
    await extra.getByRole("button",{name:"Add",exact:true}).waitFor();
    if(!i){
      await extra.getByRole("button",{name:"Add",exact:true}).click();
      await optional.getByRole("button",{name:"Include this set and choose another child"}).click();
    }
  }
  const [request]=await Promise.all([optional.waitForRequest("**/guest/orders/*/quotes"),
    optional.getByRole("button",{name:"Review quote"}).click()]);
  assert.deepEqual(request.postDataJSON().exclude,[]);
  assert.deepEqual(request.postDataJSON().siblings[0].exclude,["BK4"]);
  await consent(optional).waitFor();
  await optional.close();
  console.log("PASS optional titles need independent selection for each child");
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
    await p.getByRole("link",{name:lang==="hi"?"स्कूल के ऑर्डर पर जाएँ":"স্কুলের অর্ডারে যান"}).waitFor({state:"attached"});
    await p.evaluate(()=>window.dispatchEvent(new Event("offline")));
    await p.getByText(lang==="hi"?/ऑफ़लाइन हैं/:/অফলাইন।/).waitFor();
    await p.evaluate(()=>window.dispatchEvent(new Event("online")));
    console.log("PASS "+lang+" bookshop retry restores submitted order and translates offline guidance");
  }
  await picker.selectOption("en");
  const path="**/guest/orders/"+id;
  await p.route(path,async route=>{
    const response=await route.fetch();
    const data=await response.json();
    await route.fulfill({response,json:{...data,state:"FUNDED",accessHold:true,receiptId:id,changePaise:0}});
  });
  for(const screen of ["/","/collection"]){
    await p.goto("http://127.0.0.1:4102"+screen);
    await p.getByText(/Pickup paused for access verification/).first().waitFor();
    assert.equal(await p.locator('a[href*="/receipt"],a[href*="/bill"]').count(),0);
    assert.equal(await p.getByText(/Replace restore secret|Save your private restore secret|Generate pickup code/).count(),0);
  }
  await p.unroute(path);
  for(const screen of ["/","/collection"]){
    await p.goto("http://127.0.0.1:4102"+screen);
    await p.getByText("SUBMITTED",{exact:true}).first().waitFor();
    await p.route(path,async route=>{
      const response=await route.fetch();
      await route.fulfill({response,json:{...await response.json(),accessHold:true}});
    });
    await p.evaluate(()=>window.dispatchEvent(new Event("online")));
    await p.getByText(/Pickup paused for access verification/).first().waitFor();
    assert.equal(await p.getByRole("button",{name:"Withdraw",exact:true}).count(),0);
    await p.unroute(path);
  }
  for (const screen of ["/", "/collection"]) {
    await p.goto("http://127.0.0.1:4102" + screen);
    await p.getByText("SUBMITTED", { exact: true }).first().waitFor();
    await p.route(path, route => route.fulfill({ status: 403, json: {
      requestId: route.request().headers()["x-request-id"], code: "FORBIDDEN",
    }}));
    await p.evaluate(() => window.dispatchEvent(new Event("online")));
    await p.getByText(/Your family session ended/).first().waitFor();
    assert.equal(await p.getByText("SUBMITTED", { exact: true }).count(), 0);
    assert.equal(await p.getByText(/Order total/).count(), 0);
    await p.getByText(id, { exact: false }).first().waitFor();
    await p.unroute(path);
  }
  await p.route("**/api/v1/public/events", (route) => route.abort());
  for (const screen of ["/collection", "/"]) {
    await p.goto("http://127.0.0.1:4102" + screen);
    await p.getByText("SUBMITTED", { exact: true }).first().waitFor();
    assert.equal(await p.getByRole("button", { name: "Retry saved order" }).count(), 0);
  }
  await p.unroute("**/api/v1/public/events");
  console.log("PASS saved order opens on both screens during directory outage");
  for (const screen of ["/collection", "/"]) {
    await p.route(path, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), state: "CLOSED" } });
    }, { times: 1 });
    await p.goto("http://127.0.0.1:4102" + screen);
    await p.getByText("CLOSED", { exact: true }).first().waitFor();
    await p.route(path, (route) => route.fulfill({ status: 401, json: {
      requestId: route.request().headers()["x-request-id"], code: "UNAUTHENTICATED",
    }}));
    await p.evaluate(() => window.dispatchEvent(new Event("online")));
    await p.getByText(/Your family session ended/).first().waitFor();
    assert.equal(await p.getByText("CLOSED", { exact: true }).count(), 0);
    await p.unroute(path);
  }
  console.log("PASS finished orders recheck access on reconnect");
  await p.goto("http://127.0.0.1:4102/");
  await p.getByText("SUBMITTED", { exact: true }).first().waitFor();
  await other.goto(home);
  await other.getByText("SUBMITTED", { exact: true }).first().waitFor();
  other.once("dialog", (dialog) => dialog.accept());
  await Promise.all([
    p.waitForEvent("framenavigated", frame => frame === p.mainFrame()),
    other.waitForURL("http://127.0.0.1:4102/"),
    other.getByRole("button", { name: "Clear family session", exact: true }).click(),
  ]);
  for (const tab of [other, p]) {
    await tab.waitForLoadState();
    assert.equal(await tab.evaluate(() => sessionStorage.getItem("nbbh:order")), null);
    assert.equal(await tab.getByText(id, { exact: false }).count(), 0);
  }
  console.log("PASS family logout retires the saved reference on both tabs");
  console.log("PASS access loss clears stale order details on both screens");
  console.log("PASS access hold hides family codes and print links on both screens");
  console.log("PASS interrupted quote and submit responses with one write each and stale tab recovery",rejected?"version checked":"feed refreshed");

}finally{await browser.close()}
