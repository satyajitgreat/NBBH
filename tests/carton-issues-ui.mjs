import { chromium } from "playwright-core";
import { checkExplicitSubmit } from "./explicit-decision.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { call } from "../packages/api-client/index.ts";

assert.equal(process.env.APP_ENV, "test");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const base = "http://127.0.0.1:4100";
async function session(userId) {
  const {token} = await call("login", {base, body:{userId,password:users[userId]}});
  return (op,body,row={}) => call(op,{base,token,body,id:row.id,version:row.version});
}
const maker = await session("admin"), reviewer = await session("controller"), wh = await session("buyer");
const eta = new Date(Date.now() + 86400000).toISOString();
const po = await reviewer("signPurchase", {}, await maker("purchase", {
  skuId:"BK2",quantity:3,reference:randomUUID(),publisher:"P3",destination:"warehouse",expectedAt:eta
}));
const load = await wh("addLoad",{carrier:"Test carrier",lr:randomUUID(),mode:"PICKUP",cartons:1,eta},po);
const desk = () => wh("dockDesk",{}, {id:"warehouse"});
const carton = (await desk()).cartons.find(x=>x.loadId===load.id);

const browser = await chromium.launch({executablePath:process.env.CHROMIUM || "/usr/bin/chromium",args:["--no-sandbox"]});
const click = (p,name) => p.getByRole("button",{name,exact:true}).click();
async function open(userId) {
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill(userId);
  await page.getByLabel("Password").fill(users[userId]);
  await click(page,"Sign in");
  if (userId === "buyer") {
    // The paper catalogue carries hyphens but the reader sends only digits.
    await page.route("**/api/v1/dock/warehouse/desk", async route => {
      const response = await route.fetch();
      const data = await response.json();
      data.orders.find(x => x.id === po.id).lines.find(x => x.skuId === "BK2").barcode = "978-0-306-40615-7";
      await route.fulfill({response, json:data});
    });
  }
  await click(page,"Carton sorting");
  if (userId === "buyer") {
    page.on("dialog", d => d.accept());
    await page.getByLabel("Carton ID").fill(carton.id);
    const checked = page.getByLabel(/I checked the carton/);
    await checked.check();
    const scan = page.getByLabel("Book barcode or SKU");
    await scan.fill("9780306406158");
    assert.equal(await page.getByRole("button", {name:"Add stack"}).count(), 0);
    await scan.fill("9780306406157");
    await page.getByLabel("Usable copies").fill("1");
    await click(page,"Add stack");
    assert.equal(await checked.isChecked(),false);
    await page.getByLabel("Exceptions, if any").fill("Check two copies");
    await checked.check();
    await page.getByLabel("Pieces kept aside").fill("2");
    assert.equal(await checked.isChecked(),false);
    await checked.check();
    await click(page,"Confirm carton receipt");
    await page.getByLabel("Shelf reference or reason").fill("Shelved accepted copy");
    await page.getByLabel(/I verified the shelf/).check();
    await click(page,"Confirm shelved");
    await page.getByText(/No matching moves/).waitFor();
    console.log("PASS carton intake rechecks stack changes and exception counts before shelving");
  }
  await click(page,"Carton exceptions");
  return page.locator("article").filter({hasText:"Check two copies"});
}
try {
  const worker = await open("buyer");
  await worker.getByText("Record a physical check").click();
  const outcome = worker.getByLabel("Outcome"), proof = worker.getByLabel("Signed handback reference");
  const checked = worker.getByLabel(/I verified the edition/);
  await outcome.selectOption("CARRIER_RETURN");
  await proof.fill("CARRIER01");
  await checked.check();
  await outcome.selectOption("PUBLISHER_RETURN");
  assert.equal(await proof.inputValue(),"");
  assert.equal(await checked.isChecked(),false);
  await proof.fill("PUBLISHER01");
  await worker.getByLabel("Inspection notes").fill("Handed back to publisher");
  await checked.check();
  await worker.getByLabel("Copies checked").fill("1");
  assert.equal(await checked.isChecked(),false);
  await checked.check();
  await checkExplicitSubmit(proof);
  await click(worker,"Send for independent review");
  await worker.getByText("Awaiting review",{exact:true}).waitFor();
  const controller = await open("controller");
  const decision = controller.getByLabel("Decision",{exact:false}).first();
  await decision.selectOption("no");
  const verified = controller.getByLabel(/I checked the evidence/);
  await verified.check();
  await decision.selectOption("yes");
  assert.equal(await verified.isChecked(),false);
  await controller.getByLabel("Review notes").fill("Verified signed handback");
  await verified.check();
  await click(controller,"Record decision");
  await controller.getByText("Needs a check",{exact:true}).waitFor();
  const issue = async () => (await desk()).issues.find(x => x.carton === carton.id);
  const partial = await issue();
  assert.equal(partial.remaining,1);
  const last = await wh("proposeDockIssue", {
    lineNo:partial.lineNo, action:"CARRIER_RETURN", quantity:1, checked:true,
    reference:randomUUID(), reason:"Final copy handed back",
  }, {id:carton.id, version:partial.version});
  await reviewer("reviewDockIssue", {
    proposalId:last.id, lineNo:partial.lineNo, approve:true, checked:true, reason:"Verified carrier receipt",
  }, {id:carton.id, version:(await issue()).version});
  assert.equal((await issue()).remaining,0);
  assert.ok(!(await desk()).stacks.some(s => s.carton === carton.id && s.units));
  console.log("PASS carton evidence resets on outcome, quantity and decision edits before partial handback");
} finally {
  await browser.close();
}
