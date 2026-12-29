import { mockApiReply } from "./mock-api-reply.mjs";
import assert from "node:assert/strict";
import {chromium} from "playwright-core";
assert.equal(process.env.APP_ENV,"test");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
const home="http://127.0.0.1:4102/collection?event=A";
try{
  // Isolated catalogue fixtures exercise both entry points without changing stock.
  const standard = {
    recipeId: "H5", recipeVersion: 1, classLabel: "5", language2: "Hindi",
    items: [
      { skuId: "READ", title: "Required reader", category: "Books", quantity: 1, pricePaise: 19000 },
      { skuId: "EXTRA", title: "Optional atlas", category: "Books", optional: true, quantity: 2, pricePaise: 8000 },
    ],
  };
  for (const path of ["/", "/collection"]) {
    const page = await browser.newPage({ viewport: { width: 360, height: 760 } });
    const collection = path === "/collection";
    const button = name => page.getByRole("button", { name, exact: true });
    await page.route("**/public/events/A/catalogue", route => route.fulfill({
      json: mockApiReply(route, { items: [
        standard,
        { ...standard, recipeId: "B5", language2: "Bengali" },
        { ...standard, recipeId: "C5", language2: "Bengali" },
      ] }),
    }));
    await page.goto(new URL(path + "?event=A", home).href);
    await page.getByRole("combobox", { name: "Class", exact: true }).selectOption("5");
    const languages = page.getByRole("combobox", { name: "Second language", exact: true });
    await languages.selectOption("Bengali");
    await page.getByText(/More than one list matches/).waitFor();
    const action = button("Add Optional atlas");
    assert.equal(await action.count(), 0);
    await languages.selectOption("Hindi");
    await action.waitFor();
    const amount = page.locator(collection ? ".total b" : "#basket-summary .summary-lines b").first();
    assert.equal(await amount.innerText(), "₹190.00");
    await action.click();
    assert.equal(await amount.innerText(), "₹350.00");
    await button("Remove Optional atlas").click();
    await button("Remove Required reader").click();
    await page.getByText("Include at least one item to continue.").waitFor();
    if (collection) {
      const sibling = button("Include this set and choose another child");
      assert.ok(await sibling.isDisabled());
      assert.ok(await button("Review quote").isDisabled());
      await action.click();
      await sibling.click();
      await page.getByRole("combobox", { name: "Class", exact: true }).selectOption("5");
      await languages.selectOption("Hindi");
      await action.waitFor();
      assert.equal(await amount.innerText(), "₹190.00");
      const id = "11111111-1111-4111-8111-111111111111";
      const draft = { id, eventId: "A", state: "DRAFT", version: 1 };
      await page.route("**/guest/orders", route => route.fulfill({ json: mockApiReply(route, draft) }));
      await page.route("**/guest/orders/" + id, route => route.fulfill({ json: mockApiReply(route, draft) }));
      await page.route("**/guest/updates*", route => route.fulfill({ json: mockApiReply(route, { items: [] }) }));
      let sent;
      await page.route("**/guest/orders/" + id + "/quotes", route => {
        sent = route.request().postDataJSON();
        return route.fulfill({ status: 409, json: mockApiReply(route, { code: "RECIPE_REPLACED" }) });
      });
      await button("Review quote").click();
      await page.getByText(/The school published a new booklist/).waitFor();
      assert.deepEqual(sent.exclude, ["READ"]);
      assert.deepEqual(sent.siblings, [{recipeId: "H5", exclude: ["EXTRA"]}]);
      assert.equal(await page.getByText("Choose set for child 2").count(), 0);
      assert.equal(await page.getByRole("combobox", { name: "Class", exact: true }).inputValue(), "");
      assert.equal(await button("Review quote").count(), 0);
      console.log("PASS list replacement requires both children to be reviewed again");
    }
    await page.close();
    console.log("PASS " + path + " ambiguous choices, optional copies and empty basket");
  }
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
  const drafts = [];
  const sessions = [];
  p.on("request", request => {
    if (request.url().endsWith("/guest/sessions")) sessions.push(request.method());
  });
  await p.route("**/guest/orders", async route => {
    if (route.request().method() !== "POST") return route.continue();
    const result = await route.fetch();
    if (!result.ok()) return route.fulfill({ response: result });
    drafts.push({ id: (await result.json()).id, key: route.request().headers()["idempotency-key"] });
    if (drafts.length === 1) return route.abort();
    await route.fulfill({ response: result });
  });
  await p.getByRole("button",{name:"Review quote"}).click();
  await p.locator('fieldset p.error[role="alert"]').waitFor();
  assert.equal(drafts.length, 1);
  assert.ok(drafts[0].id && drafts[0].key);
  await drop("quotes",()=>p.getByRole("button",{name:"Review quote"}).click());
  await consent(p).waitFor();
  const id=await p.evaluate(()=>sessionStorage.getItem("nbbh:order"));
  assert.ok(id);
  assert.deepEqual(drafts, [drafts[0], drafts[0]]);
  assert.equal(id, drafts[0].id);
  assert.deepEqual(sessions, ["POST"]);
  console.log("PASS interrupted draft retry reused one guest session, command key and order ID");
  const grade = p.getByRole("combobox", { name: "Class", exact: true });
  await grade.selectOption("6");
  assert.equal(await consent(p).count(), 0, "An old quote must not be accepted while editing another selection");
  await grade.selectOption("");
  await consent(p).waitFor();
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

  // The other tab is still at collection. Clearing there must also sign the
  // main shop out, including session storage copied when a new tab opens.
  await picker.selectOption("en");
  await other.getByRole("combobox", {name: /^Language/}).selectOption("en");
  for (const tab of [p,other]) {
    await tab.evaluate(() => {
      sessionStorage.setItem("nbbh:selection", "a previous basket");
      sessionStorage.setItem("unrelated", "keep");
    });
  }
  other.once("dialog", dialog => dialog.accept());
  const [signedOut] = await Promise.all([
    other.waitForResponse(r => r.request().method() === "POST" && /guest\/(logout|sessions)$/.test(r.url())),
    other.getByRole("button", {name:"Clear family session", exact:true}).click(),
  ]);
  assert.ok(signedOut.url().endsWith("/guest/logout"), "Clearing should revoke the current session");
  assert.equal(signedOut.status(), 200);
  for (const tab of [p,other]) {
    await tab.waitForFunction(() => !sessionStorage.getItem("nbbh:order") && location.pathname === "/");
    assert.deepEqual(await tab.evaluate(() => [
      sessionStorage.getItem("nbbh:familyOrders"),
      sessionStorage.getItem("nbbh:selection"),
      sessionStorage.getItem("unrelated"),
    ]), [null, null, "keep"]);
    await tab.getByText(id, {exact:true}).first().waitFor({state:"hidden"});
  }
  assert.equal(await p.evaluate(async () => (await fetch("/api/v1/guest/orders")).status), 401);
  console.log("PASS sign out at collection clears both tabs and revokes the family session");

  const privateTab = await browser.newPage();
  await privateTab.addInitScript(() => {
    Object.defineProperty(window, "sessionStorage", {
      get: () => { throw new DOMException("Storage disabled", "SecurityError"); },
    });
  });
  await privateTab.goto(home);
  await privateTab.getByText(/This browser cannot remember orders/).waitFor();
  await privateTab.getByRole("combobox", {name:"Class", exact:true}).selectOption("5");
  await privateTab.getByRole("combobox", {name:"Second language", exact:true}).selectOption("Hindi");
  await privateTab.getByRole("button", {name:"Review quote", exact:true}).click();
  await consent(privateTab).waitFor();
  await privateTab.getByText("Save your private restore secret", {exact:true}).first().waitFor();
  console.log("PASS private browsing supports a quote and private restore slip without session storage");
}finally{await browser.close()}
