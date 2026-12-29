import { chromium } from "playwright-core";
import fs from "node:fs";
import assert from "node:assert/strict";
const env = process.env.APP_ENV || "test";
if (!["test", "local"].includes(env))
  throw Error("Disposable environments only");
const users = JSON.parse(fs.readFileSync(".local/" + env + "/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const staff = "http://127.0.0.1:4101",
  guest = "http://127.0.0.1:4102";
const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
async function sign(id) {
  const context = await browser.newContext({
    viewport: { width: 360, height: 760 },
    permissions: [],
  });
  const p=await context.newPage();
  p.setDefaultTimeout(8000);
  await p.goto(staff);
  await p.getByLabel("Staff ID").fill(id);
  await p.getByLabel("Password").fill(users[id]);
  await click(p, "Sign in");
  await p.getByText("Sign out").waitFor();
  return p;
}
try {
  const p = await sign("cashier");
  if (await p.getByLabel(/Opening cash/).count()) {
    await p.getByLabel(/Opening cash/).fill("0");
    await click(p, "Open shift");
  }
  await p.getByLabel("Find a product").fill("Geograpy");
  await p.getByText("Similar title or local name · check SKU before adding").waitFor();
  await p.getByRole("button",{name:"Backorder BK3",exact:true}).waitFor();
  console.log("PASS browser typo suggestion requires explicit SKU selection");
  await p.getByLabel("Find a product").fill("BK1");
  await click(p, "Add BK1");
  await click(p, "Review sale");
  await p.getByLabel(/Cash received/).fill("100");
  await click(p,"Hold cart");
  await p.getByText("Held carts").waitFor();
  await p.reload();
  await p.getByRole("button",{name:/^Resume /}).click();
  assert.equal(await p.getByLabel(/Cash received/).count(),0);
  await click(p,"Review sale");
  assert.equal(await p.getByLabel(/Cash received/).inputValue(),"");
  await p.getByLabel(/Cash received/).fill("100");
  await p.getByLabel(/I confirm cash and handover/).check();
  const checkout = Promise.withResolvers();
  let saleIntentId;
  await p.route("**/api/v1/sales/checkout", async (route) => {
    saleIntentId=route.request().postDataJSON().saleIntentId;
    try {
      const res = await route.fetch({ timeout: 10000 });
      const body = await res.json();
      await route.abort();
      checkout.resolve(body);
    } catch {
      await route.abort().catch(() => {});
      checkout.resolve(null);
    }
  });
  await click(p, "Complete sale");
  const posted = await checkout.promise;
  assert.ok(posted, "Checkout response was unavailable");
  await p.getByText("Recover receipt").waitFor();
  await p.waitForFunction(
    () => document.querySelector("[role=alert]") !== null,
  );
  assert.equal(posted?.totalPaise, 10000);
  await p.reload();
  await p
    .getByText("Invoice " + posted.invoiceNumber, { exact: true })
    .waitFor();
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  await click(p, "Next sale");
  const lookup=p.locator("details").filter({hasText:"Check stock or find a receipt"});
  await lookup.locator("summary").click();
  await lookup.getByLabel("Lookup reference").fill("BK1");
  await click(p,"Look up");
  await lookup.getByText(/BK1 · 1 free/).waitFor();
  for(const [kind,ref] of [["invoice",posted.invoiceId],["intent",saleIntentId]]){
    await lookup.getByLabel("Search by").selectOption(kind);
    await lookup.getByLabel("Lookup reference").fill(ref);
    await click(p,"Look up");
    await lookup.getByText("Reprint receipt").waitFor();
    assert.ok((await lookup.innerText()).includes(posted.invoiceNumber));
  }
  await lookup.locator("summary").click();
  await p.getByLabel("Find a product").fill("BK1");
  await p
    .getByText(/BK1 · .* · 1 available/)
    .first()
    .waitFor();
  await click(p, "Sign out");
  await p.getByLabel("Staff ID").waitFor();
  const a = await sign("admin");
  await a
    .getByText(String(posted.invoiceNumber), { exact: true })
    .first()
    .waitFor();
  const shared=await a.context().newPage();
  shared.setDefaultTimeout(8000);
  await shared.goto(staff);
  await shared.getByText(String(posted.invoiceNumber),{exact:true}).first().waitFor();
  const [download]=await Promise.all([shared.waitForEvent("download"),shared.getByText("Download Excel").click()]);
  assert.equal(await download.failure(),null);
  await download.delete();
  await a.bringToFront();
  await click(a,"Search names");
  await a.getByLabel("Product SKU").fill("BK2");
  await a.getByLabel("Search text").fill("Local test name");
  await a.getByLabel("Reason",{exact:true}).fill("Catalogue review");
  await click(a,"Add search name");
  await a.getByText(/BK2 · Local test name/).waitFor();
  await click(a,"Imports");
  const source="skuId,title,pricePaise,publisher\nTMP94,Proof,10000,P1";
  const catalogue=a.locator("fieldset:enabled").getByLabel("Catalogue CSV");
  await catalogue.click();
  await a.keyboard.insertText(source);
  assert.equal(await a.getByLabel("Catalogue CSV").inputValue(),source);
  await click(a,"Stage for review");
  await a.getByText("Saved revision 1").waitFor();
  await a.getByLabel("Catalogue CSV").fill(source.replace("10000","12000"));
  await a.getByLabel("Revision reason").fill("Updated list price");
  await click(a,"Save revision");
  await a.getByText("Saved revision 2").waitFor();
  assert.equal(await a.getByText("Publish import").count(),0);
  await click(a,"Family bookshop");
  await a.getByLabel("School for bookshop").selectOption("A");
  await a.getByRole("img",{name:"Open this school booklist"}).waitFor();
  const setURL=new URL(await a.getByRole("link",{name:"Open family view"}).getAttribute("href"));
  assert.equal(setURL.origin,guest);
  assert.equal(setURL.searchParams.get("event"),"A");
  assert.ok(setURL.searchParams.get("list"));
  await a.getByText("Test online payment and home delivery").click();
  for(const name of ["Start test payment","Confirm test payment","Repeat last event"])await click(a,name);
  await a.getByText(/Duplicate ignored/).waitFor();
  for(const name of ["Pack parcel","Send with test courier","Confirm delivery"])await click(a,name);
  await a.getByText(/Test state · DELIVERED/).waitFor();
  await click(a, "Sign out");
  await shared.getByLabel("Staff ID").waitFor();
  await a.getByLabel("Staff ID").fill("cashier");
  await a.getByLabel("Password").fill(users.cashier);
  await click(a,"Sign in");
  await shared.getByLabel("Find a product").waitFor();
  assert.equal(await shared.getByText(String(posted.invoiceNumber),{exact:true}).count(),0);
  assert.equal(await shared.getByText("Download Excel").count(),0);
  assert.equal(await shared.evaluate(async()=> (await fetch("/api/v1/reports/shift-control.xlsx")).status),403);
  await shared.close();
  console.log("PASS held cart reload, fresh tender, cross-tab staff switch");
  console.log(
    "PASS browser J01 cash checkout, committed response dropped, reload, receipt, stock and administrator",
  );
  const family = await browser.newContext({ viewport: { width: 320, height: 740 } });
  const g = await family.newPage();
  g.setDefaultTimeout(8000);
  await g.goto(guest + "/");
  await g.getByRole("searchbox").waitFor();
  const language=g.getByRole("combobox",{name:/^Language/});
  await language.selectOption("bn");
  await g.getByRole("heading",{name:"আপনার তালিকা খুঁজুন"}).waitFor();
  await g.reload();
  await g.getByRole("heading",{name:"আপনার তালিকা খুঁজুন"}).waitFor();
  assert.ok(await g.evaluate(() => document.body.scrollWidth <= innerWidth));
  await language.selectOption("hi");
  await g.getByRole("heading",{name:"अपनी सूची खोजें"}).waitFor();
  await language.selectOption("en");
  await g.getByRole("searchbox").fill("Hindi Maths");
  await g.getByLabel("School", {exact:true}).selectOption("A");
  await g.getByLabel("Class", {exact:true}).selectOption("5");
  const set = g.getByRole("link", {name:/School A Class 5 .*Hindi/});
  await set.waitFor();
  assert.ok(await g.evaluate(() => document.body.scrollWidth <= innerWidth));
  await set.click();
  await click(g, "Remove Maths");
  await g.reload();
  await g.getByRole("button", {name:"Undo removal of Maths"}).waitFor();
  await g.getByLabel("Second language").selectOption("Bengali");
  await g.getByRole("button", {name:"Remove Maths"}).waitFor();
  await g.reload();
  await g.getByRole("button", {name:"Remove Maths"}).waitFor();
  assert.equal(await g.getByLabel("Second language").inputValue(), "Bengali");
  console.log("PASS phone bookshop search, basket restoration and language isolation");
  await g.goto(guest + "/?event=A");
  await g.getByLabel("Class").selectOption({ index: 1 });
  for (const label of ["Second language", "Third language"])
    if (await g.getByLabel(label).count())
      await g.getByLabel(label).selectOption({ index: 1 });
  await click(g, "Review quote");
  await g.getByText("Accept this quote and submit").waitFor();
  assert.ok(await g.evaluate(() => document.body.scrollWidth <= innerWidth));
  await g.reload();
  await g.getByText("Accept this quote and submit").waitFor();
  await g.route("**/api/v1/guest/updates*",route=>route.abort());
  await g.getByText(/Status unknown/).waitFor();
  const submit=g.getByRole("button",{name:"Accept this quote and submit"});
  assert.ok(await submit.isDisabled());
  await g.unroute("**/api/v1/guest/updates*");
  await g.getByText(/Status unknown/).waitFor({state:"hidden"});
  assert.ok(await submit.isEnabled());
  {
    const g=await browser.newPage({viewport:{width:320,height:740}});
    await g.goto(guest + "/collection?event=A");
    await g.getByLabel("Class").selectOption("5");
    await g.getByLabel("Second language").selectOption("Hindi");
    await click(g,"Review quote");
    await g.getByText("Accept this quote and submit").waitFor();
  const firstId=await g.evaluate(()=>sessionStorage.getItem("nbbh:order"));
  assert.ok(firstId);
  const firstChild=await g.getByRole("button",{name:/^Order 1/}).innerText();
  assert.equal(firstChild,"Order 1 · "+firstId.slice(-8));
  g.once("dialog",d=>d.accept());
  await click(g,"Add another child");
  await g.getByLabel("Class").selectOption({index:1});
  for(const label of ["Second language","Third language"])
    if(await g.getByLabel(label).count())await g.getByLabel(label).selectOption({index:1});
  await click(g,"Review quote");
  await g.getByRole("button",{name:/^Order 2/}).waitFor();
  const savedSlip=g.getByText("Save your private restore secret",{exact:true});
  await savedSlip.waitFor();
  const selectedOrder=g.locator('button[aria-current="true"]');
  await selectedOrder.filter({hasText:/^Order 2/}).waitFor();
  const releaseSwitch=Promise.withResolvers();
  const switching="**/api/v1/guest/orders/"+firstId;
  await g.route(switching,async route=>{
    await releaseSwitch.promise;
    await route.continue();
  },{times:1});
  g.once("dialog",d=>d.accept());
  try {
    await Promise.all([g.waitForRequest(switching),click(g,firstChild)]);
    await savedSlip.waitFor({state:"detached"});
  } finally {
    releaseSwitch.resolve();
  }
  // A busy fieldset also disables every button before the new order arrives.
  await selectedOrder.filter({hasText:firstChild}).waitFor();
  assert.equal(await savedSlip.count(),0);
  await g.reload();
  await g.getByRole("button",{name:/^Order 2/}).click();
  await selectedOrder.filter({hasText:/^Order 2/}).waitFor();
  assert.equal(await savedSlip.count(),0);
  const languagePicker=g.getByRole("combobox",{name:/^Language/});
  const savedId=await g.evaluate(()=>sessionStorage.getItem("nbbh:order"));
  assert.ok(savedId);
  for(const [lang,consent,unknown,retry] of [
    ["hi","राशि स्वीकार कर भेजें","स्थिति अज्ञात है","सहेजा ऑर्डर फिर खोलें"],
    ["bn","দাম মেনে পাঠান","অবস্থা অজানা","সংরক্ষিত অর্ডার আবার খুলুন"]
  ]){
    await languagePicker.selectOption(lang);
    const action=g.getByRole("button",{name:consent});
    await action.waitFor();
    const updates="**/api/v1/guest/updates*";
    await g.route(updates,r=>r.abort());
    await g.getByText(unknown,{exact:false}).waitFor();
    assert.ok(await action.isDisabled());
    await g.unroute(updates);
    await g.getByText(unknown,{exact:false}).waitFor({state:"hidden"});
    assert.ok(await action.isEnabled());
    const track="**/api/v1/guest/orders/"+savedId;
    await g.route(track,r=>r.abort());
    await g.reload();
    const reconnect=g.getByRole("button",{name:retry});
    await reconnect.waitFor();
    assert.equal(await g.locator("html").getAttribute("lang"),lang);
    assert.equal(await action.count(),0);
    assert.ok(await g.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await g.unroute(track);
    await reconnect.click();
    await action.waitFor();
    assert.ok(await action.isEnabled());
    assert.equal(await g.evaluate(()=>sessionStorage.getItem("nbbh:order")),savedId);
    assert.ok(await g.evaluate(()=>document.body.scrollWidth<=innerWidth));
    console.log("PASS "+lang+" interrupted updates and offline reload recover the same family order");
  }
  await languagePicker.selectOption("en");
  console.log("PASS sibling quotes, switching and reload with separate private secrets");
  console.log("PASS guest event, language choice, estimate, reload and interrupted feed recovery");
    await g.close();
  }
  // No secrets are logged. Reloading the quote leaves only the order reference in tab storage.
  await g.getByText("Need a new restore secret?", {exact:true}).click();
  await click(g,"Replace restore secret");
  await g.getByText("Save your private restore secret",{exact:true}).waitFor();
  await click(g,"Switch or add order");
  await g.getByText("Current",{exact:true}).waitFor();
  assert.ok(await g.getByRole("button",{name:"Start another order"}).isDisabled());
  assert.equal(await g.locator(".private b").count(),1);
  assert.ok(await g.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const slip=(await g.locator(".private b").innerText()).toUpperCase().match(/.{1,4}/g).join(" ");
  const reference=await g.evaluate(()=>sessionStorage.getItem("nbbh:order"));
  const sibling = await family.newPage();
  sibling.setDefaultTimeout(8000);
  await sibling.goto(guest + "/?event=B");
  await sibling.getByRole("combobox", {name:"Class",exact:true}).selectOption("5");
  await sibling.getByRole("combobox", {name:"Second language",exact:true}).selectOption("Hindi");
  await click(sibling, "Review quote");
  await sibling.getByRole("button",{name:"Accept this quote and submit"}).waitFor();
  await sibling.reload();
  await click(sibling,"Switch or add order");
  await sibling.getByRole("button",{name:/^Open order /}).click();
  await sibling.getByRole("heading",{name:"School A",exact:true}).waitFor();
  assert.equal(await sibling.locator(".private b").count(),0);
  await click(sibling,"Clear family session");
  await click(sibling,"Clear this device");
  for(const tab of [sibling,g]) {
    await tab.getByText("Find your booklist",{exact:true}).waitFor();
    assert.equal(await tab.locator(".private b").count(),0);
  }
  await g.locator("summary").filter({hasText:"Recover an existing order"}).click();
  await g.locator('input[name="id"]').fill(reference.toUpperCase());
  await g.locator('input[name="secret"]').fill(slip);
  await click(g,"Recover order");
  await g.getByText("Save your private restore secret",{exact:true}).waitFor();
  assert.equal(await g.evaluate(()=>sessionStorage.getItem("nbbh:order")),reference);
  console.log("PASS home restores a handwritten grouped slip after sign-out");
  console.log("PASS family quote switch, private restore reminder and shared-device sign-out");
} finally {
  await browser.close();
}
