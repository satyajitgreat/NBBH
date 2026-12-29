import {verifyPacked,verifyDispatch,fixtureSerials} from "./openings.mjs";
import {test,after} from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { target } from "../database/target.mjs";
import fs from "node:fs";
import {call} from "../packages/api-client/index.ts";
import {randomUUID as uuid} from "node:crypto";
if(process.env.APP_ENV!=="test")throw Error("test only");
const base="http://127.0.0.1:4100";
const db=new pg.Client(target().config);
await db.connect();
after(()=>db.end());
const users=JSON.parse(fs.readFileSync(".local/test/users.json"));
async function login(userId){
  const {token}=await call("login",{base,body:{userId,password:users[userId]}});
  return (op,body={},row={})=>call(op,{base,token,body,id:row.id,version:row.version,key:uuid()});
}
const [admin,controller,warehouse,bags]=await Promise.all(["admin","controller","warehouse","bags"].map(login));
const expectedAt=new Date(Date.now()+86400000).toISOString();
// Requires the isolated seed's 100 copies of each common title at A.
test("100 seals: 60 sold whole, 10 opened, one sent back, 28 scanned. Isolate one missing seal and one loose Geography copy",async()=>{
  const reason="Joint closing check",checked=true;
  const cashier=await login("school");
  const {shiftId}=await cashier("openShift",{openingCashPaise:0,deviceId:"school-device",locationId:"A"});
  const all=[];
  for(let i=0;i<2;i++)all.push(...(await bags("bulkPack",{plans:[{recipeId:"A-5-Hindi",quantity:50}],reason,checked})).items);
  assert.equal(new Set(all.map(x=>x.id)).size,100);
  await verifyPacked(admin,...all.map(x=>x.id));
  async function sell(groups){
    const saleIntentId=uuid();
    const q=await cashier("quote",{saleIntentId,shiftId,cartRevision:1,fulfilmentMode:"IMMEDIATE",groups});
    await cashier("checkout",{saleIntentId,shiftId,quoteId:q.quoteId,handoverConfirmed:true,
      tenders:[{kind:"CASH",amountPaise:q.totalPaise}]},q);
  }
  for(let i=0;i<70;i+=10){
    await sell(all.slice(i,i+10).map(b=>({groupId:b.id,bagId:b.id,
      items:b.items.map(({skuId,quantity})=>({skuId,quantity,disposition:i===60&&skuId==="BK3"?"EXCLUDE":"HAND_OVER"}))})));
  }
  await sell([{groupId:"LOOSE",items:[{skuId:"BK3",quantity:6,disposition:"HAND_OVER"}]}]);
  const bagId=all[70].id;
  const {seal}=await verifyDispatch(admin,bags,bagId,"shop");
  const sent=await bags("sendBag",{seal,bagId,destination:"shop",reference:"BACK100",expectedAt,checked});
  await warehouse("receiveBag",{seal,bagId,reference:"RETURN100",checked},sent);
  const snapshot=async()=>(await db.query("select (select count(*)::int from bags where loc='A' and consumed is null) seals,(select units from stock where loc='A' and sku='BK3') loose,(select max(id) from moves) cutoff")).rows[0];
  const before=await snapshot();
  assert.equal(before.seals,29);assert.equal(before.loose,4);
  async function count(reference,observed){
    const session=await bags("beginSeals",{reference});
    const scanned=observed.map(x=>x.id);
    const input={scanned,serials:await fixtureSerials(db,scanned),reason,checked};
    const first=await bags("countSeals",input,session);
    return admin("countSeals",input,first);
  }
  const missing=await count("SCAN100",all.slice(72));
  assert.equal(missing.state,"INVESTIGATE");
  assert.deepEqual(missing.second.missing,[all[71].id]);
  const start=await bags("countStart",{skuId:"BK3"});
  const loose=await bags("countSubmit",{quantity:3},start);
  const review=await admin("countReview",{quantity:3,reason},loose);
  assert.equal(review.state,"INVESTIGATE");
  assert.equal((await db.query("select expected-recount difference from physical_counts where id=$1",[review.id])).rows[0].difference,1);
  assert.deepEqual(await snapshot(),before);
  const fresh=await controller("resolveCount",{action:"RECOUNT",reason},review);
  assert.equal((await bags("countSubmit",{quantity:4},{id:fresh.replacement,version:1})).state,"MATCHED");
  assert.equal((await count("FOUND100",all.slice(71))).state,"MATCHED");
  assert.deepEqual(await snapshot(),before);
});
