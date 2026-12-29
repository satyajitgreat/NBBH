import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { call } from "../packages/api-client/index.ts";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const base = "http://127.0.0.1:4100";
async function as(userId) {
  const {token} = await call("login", {base,body:{userId,password:users[userId]}});
  return (op,body={},row={}) => call(op,{base,token,body,id:row.id,version:row.version});
}
const school = await as("school"), station = await as("bags"), admin = await as("admin");
const me = await school("me");
const shiftId = me.activeShiftId ?? (await school("openShift", {
  deviceId:me.deviceId,locationId:"A",openingCashPaise:0,
})).shiftId;
const skuId = "BK42";
await station("receive",{skuId,quantity:2,reference:randomUUID()});
const saleIntentId = randomUUID();
const quote = await school("quote", {
  saleIntentId,cartRevision:1,shiftId,fulfilmentMode:"SEPARATE",
  groups:[{groupId:"child",items:[{skuId,quantity:2,disposition:"HAND_OVER"}]}],
});
const sale = await school("checkout", {
  saleIntentId,shiftId,quoteId:quote.quoteId,reservationConfirmed:true,
  tenders:[{kind:"CASH",amountPaise:quote.totalPaise}],
},quote);
const browser = await chromium.launch({
  executablePath:process.env.CHROMIUM || "/usr/bin/chromium",args:["--no-sandbox"],
});
const click = (p,name) => p.getByRole("button",{name,exact:true}).click();
async function staff(userId,tab) {
  const p = await browser.newPage();
  p.setDefaultTimeout(15000);
  await p.goto("http://127.0.0.1:4101");
  await p.getByLabel("Staff ID").fill(userId);
  await p.getByLabel("Password").fill(users[userId]);
  await click(p,"Sign in");
  await click(p,tab);
  return p;
}
try {
  const p = await staff("packer","Hand over");
  await p.getByLabel("Scan or enter customer code").fill(sale.proof.toUpperCase());
  await click(p,"Check pickup");
  const checked = p.getByLabel(/I checked the customer code/);
  await checked.check();
  const qty = p.getByLabel(/Release BK42/);
  await qty.fill("1");
  assert.equal(await checked.isChecked(),false);
  await checked.check();
  await qty.press("Enter");
  await click(p,"Confirm handover");
  await p.getByTestId("next-code").waitFor();
  await p.emulateMedia({media:"print"});
  assert.equal(await p.getByTestId("next-code").isVisible(),false);
  await p.emulateMedia({media:"screen"});
  const row = (await school("myPickups")).items.find(i => i.id === sale.invoiceId);
  assert.equal(row.remainingPaise, quote.totalPaise/2);
  const request = await school("requestCancellation",{reason:"Cancel remaining copy"},row);
  await admin("decideCancellation",{approve:true,reason:"Checked remaining book"},{id:request.id,version:row.version});
  const c = await staff("school","Paid pickups");
  const refund = c.getByRole("button",{name:"Cancel pickup and refund"});
  await c.getByLabel(/I verified the receipt and counted/).check();
  await c.route("**/sales/pickups", route => route.abort(), {times:1});
  await refund.click();
  await c.getByText(/cancelled. Refund/).waitFor();
  await c.getByRole("alert").first().waitFor();
  assert.equal(await refund.count(),0);
  assert.ok(!(await school("myPickups")).items.some(i => i.id === row.id));
  console.log("PASS partial handover requires a fresh check and refund stays removed after interrupted refresh");
} finally {
  await browser.close();
}
