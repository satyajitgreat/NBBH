import {verifyPacked,verifyDispatch} from "./openings.mjs";
// Isolated database fixtures exercise reserved components and competing custody claims.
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
const reason="Independent reconciliation check";
test("Reserved seal stays put and competing dispatches cannot create duplicate custody",async()=>{
  const [bag]=(await bags("bulkPack",{checked:true,reason,plans:[{recipeId:"A-5-Hindi",quantity:1}]})).items;
  const body={bagId:bag.id,reference:"SEAL97A",destination:"shop",expectedAt,checked:true};
  await verifyPacked(admin,bag.id);
  body.seal=(await verifyDispatch(admin,bags,bag.id,"shop")).seal;
  const params=["A#"+bag.id,bag.items[0].skuId];
  await db.query("update stock set held=1 where loc=$1 and sku=$2",params);
  try{
    await assert.rejects(bags("sendBag",body),{code:"BAG_RESERVED"});
    await assert.rejects(bags("sendBag",{...body,destination:"A"}),{code:"RECEIVER_REQUIRED"});
    await assert.rejects(bags("sendBag",{...body,checked:false}),{status:422});
  }finally{await db.query("update stock set held=0 where loc=$1 and sku=$2",params)}
  const claims=await Promise.allSettled(["SEAL97A","SEAL97B"].map(reference=>bags("sendBag",{...body,reference})));
  assert.equal(claims.filter(x=>x.status==="fulfilled").length,1);
  const transfer=claims.find(x=>x.status==="fulfilled").value;
  const receipts=await Promise.allSettled(["RECEIVED97A","RECEIVED97B"].map(reference=>
    warehouse("receiveBag",{reference,seal:body.seal,bagId:bag.id,checked:true},transfer)));
  assert.equal(receipts.filter(x=>x.status==="fulfilled").length,1);
  assert.equal((await warehouse("packingHistory",{},bag)).used,false);
  await warehouse("breakBag",{reason,checked:true,recipeId:null},bag);
});
test("Unmatched bill cancellation has no journal and a later receipt invalidates pending approval",async()=>{
  const lines=[{skuId:"BK450",quantity:2}];
  const po=await admin("purchase",{reference:"PENDING-97",destination:"shop",publisher:"P31",lines,expectedAt});
  const signed=await controller("signPurchase",{},po);
  const bill={reference:"U97",invoiceDate:"2026-12-02",lines:[{...lines[0],unitPaise:7000}]};
  const invoiced=await admin("splitInvoice",bill,signed);
  const request=await admin("reverseInvoice",{splitId:invoiced.splits[0].id,reason},invoiced);
  const partial=await warehouse("acceptGoods",{reference:"PARTIAL-97",lines:[{...lines[0],quantity:1}]},invoiced);
  await assert.rejects(controller("reviewChange",{reason,approve:true},request),{status:412});
  await controller("reviewChange",{reason,approve:false},request);
  const next=await admin("reverseInvoice",{splitId:invoiced.splits[0].id,reason},partial);
  await controller("reviewChange",{reason,approve:true},next);
  assert.equal((await db.query("select from journal where source=$1",["REVERSAL:"+next.id])).rowCount,0);
  await assert.rejects(db.query("update supplier_change_reviews set reason='edited' where request_id=$1",[next.id]),{code:"P0001"});
  const restored=(await admin("stockDesk")).purchases.find(x=>x.id===po.id);
  assert.equal(restored.received,1);
  assert.equal(restored.splits.length,0);
  const replacement=await admin("matchInvoice",{...bill,reference:"FIX97"},restored);
  const final=await warehouse("acceptGoods",{reference:"FINAL-97",lines:[{...lines[0],quantity:1}]},replacement);
  assert.equal(final.state,"MATCHED");
});
