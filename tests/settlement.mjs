import {inspection} from "../dist/apps/api/inspection.js";
import {verifyPacked,verifyDispatch,fixtureSerials} from "./openings.mjs";
import {test,after} from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import fs from "node:fs";
import {call} from "../packages/api-client/index.ts";
import {randomUUID as uuid} from "node:crypto";
if(process.env.APP_ENV!=="test")throw Error("test only");
const base="http://127.0.0.1:4100";
const db=new pg.Client({connectionString:process.env.DATABASE_URL});
await db.connect();
after(()=>db.end());
const users=JSON.parse(fs.readFileSync(".local/test/users.json"));
async function login(userId){
  const {token}=await call("login",{base,body:{userId,password:users[userId]}});
  return (op,body={},row={},key=uuid())=>call(op,{base,token,body,id:row.id,version:row.version,key,query:row.query});
}
const [admin,controller,warehouse,bags]=await Promise.all(["admin","controller","warehouse","bags"].map(login));
const expectedAt=new Date(Date.now()+86400000).toISOString();
const reason="Original supplier evidence checked",approve={approve:true,reason};
const manager=await login("manager");
test("Reprice a partially delivered order, retain inventory valuation and reject billed changes",async()=>{
  const skuId="BK450",lines=[{skuId,quantity:4}];
  const draft=await admin("purchase",{reference:"PO98",destination:"shop",publisher:"P31",lines,expectedAt});
  const signed=await controller("signPurchase",{},draft);
  const rate={reference:"AMEND98",reason,skuId,unitPaise:6500};
  const old=await admin("changeRate",rate,signed);
  const partial=await warehouse("acceptGoods",{reference:"GR98A",lines:[{skuId,quantity:2}]},signed);
  await assert.rejects(controller("reviewChange",approve,old),{status:412});
  await controller("reviewChange",{...approve,approve:false},old);
  await assert.rejects(warehouse("changeRate",rate,partial),{status:403});
  const change=await admin("changeRate",rate,partial);
  assert.equal(change.snapshot.lines[0].previousPaise,7000);
  await assert.rejects(admin("reviewChange",approve,change),{status:403});
  await controller("reviewChange",approve,change);
  const current=async()=>(await admin("stockDesk")).purchases.find(p=>p.id===draft.id);
  assert.equal((await current()).unitCostPaise,6500);
  const final=await warehouse("acceptGoods",{reference:"GR98B",lines:[{skuId,quantity:2}]},await current());
  assert.equal(final.unitCostPaise,undefined);
  const revised=await admin("changeRate",{...rate,reference:"FINAL98",unitPaise:7200},final);
  await controller("reviewChange",approve,revised);
  const bill={reference:"BILL98",invoiceDate:"2026-12-02",lines:[{skuId,quantity:4,unitPaise:7200}]};
  const matched=await admin("splitInvoice",bill,await current());
  assert.equal(matched.state,"MATCHED");
  await assert.rejects(admin("changeRate",rate,matched),{code:"REVERSE_INVOICES_FIRST"});
  const value=await db.query("select sum(case when debit='PurchaseVariance' then amount else -amount end)::int n from journal where source like $1 or source like $2",["GRV:"+draft.id+":%","RATE:"+draft.id+":%"]);
  assert.equal(value.rows[0].n,800);
});
test("Partial credit followed by claim rejection holds transit until physical return and fresh inspection",async()=>{
  const item=await warehouse("isolateStock",{reference:"DAMAGE98",skuId:"BK450",quantity:3,origin:"LOOSE",reason});
  const allowed=await admin("decideInspection",{outcome:"RETURN",purchaseReference:"PO98",reason},item);
  const shipped=await warehouse("dispatchReturn",{reference:"DIS98"},allowed);
  const partial=await controller("verifyCredit",{reference:"CN98",creditPaise:7000,quantity:1,reason},shipped);
  const proposal=await admin("rejectClaim",{reference:"DECLINE98",reason},partial);
  assert.equal(proposal.snapshot.quantity,2);
  await assert.rejects(admin("reviewChange",approve,proposal),{status:403});
  await controller("reviewChange",approve,proposal);
  const order=async()=>(await admin("supplierDesk")).orders.find(p=>p.reference==="PO98");
  assert.equal((await order()).balancePaise,21800);
  assert.equal((await order()).returnPending,true);
  const due=(await warehouse("inspectionCases")).items.find(c=>c.id===item.id);
  assert.equal(due.state,"RETURN_DUE");
  assert.equal(due.valuePaise,undefined);
  await assert.rejects(controller("verifyCredit",{reference:"LATE98",creditPaise:14000,quantity:2,reason},due),{code:"DISPATCH_REQUIRED"});
  const receipt={quantity:2,reference:"BACK98",reason,checked:true};
  await assert.rejects(warehouse("receiveRejected",{...receipt,quantity:3},due),{code:"CHECK_RETURN_QUANTITY"});
  await assert.rejects(bags("receiveRejected",receipt,due),{status:403});
  const returned=await warehouse("receiveRejected",receipt,due);
  assert.equal(returned.state,"RETURN_RECEIVED");
  await assert.rejects(warehouse("receiveRejected",receipt,due),{status:412});
  const fresh=(await admin("inspectionCases")).items.find(x=>x.reference==="BACK98");
  assert.equal(fresh.origin,"PUBLISHER_RETURN");
  assert.equal(fresh.state,"INSPECTION");
  await controller("decideInspection",{reason,outcome:"RESTOCK"},fresh);
  assert.equal((await order()).returnPending,false);
  assert.equal((await order()).balancePaise,21800);
});
const scan=scanned=>({scanned,checked:true,reason});
test("Blind seal counts require independent readings, keep discrepancies and detect movement",async()=>{
  const start=reference=>warehouse("beginSeals",{reference});
  const seals=async()=>(await db.query("select id from bags where loc='shop' and consumed is null")).rows.map(r=>r.id);
  const original=await seals();
  const first=await start("SEALS98A");
  assert.equal(first.expected,undefined);
  await assert.rejects(start("SEALS98B"),{code:"COUNT_IN_PROGRESS"});
  await assert.rejects(warehouse("countSeals",scan(["a","a"]),first),{code:"DUPLICATE_SEAL"});
  const row=await warehouse("countSeals",scan([...original,"unknown"]),first);
  assert.equal(row.first,undefined);assert.equal(row.reason,null);
  await assert.rejects(warehouse("countSeals",scan(original),row),{status:403});
  await assert.rejects(bags("countSeals",scan(original),row),{status:403});
  const result=await manager("countSeals",scan(original),row);
  assert.equal(result.state,"INVESTIGATE");
  assert.deepEqual(result.first.unexpected,["unknown"]);
  assert.deepEqual(await seals(),original);
  const pending=await start("SEALS98B");
  await admin("abandonSeals",{reason},pending);
  const close=await start("SEALS98C");
  const correct={...scan(original),serials:await fixtureSerials(db,original)};
  const count=await warehouse("countSeals",correct,close);
  assert.equal((await manager("countSeals",correct,count)).state,"MATCHED");
  await assert.rejects(db.query("delete from seal_readings where count_id=$1",[close.id]));
  const before=await bags("beginSeals",{reference:"SEALS98D"});
  const bag=(await bags("bulkPack",{checked:true,reason,plans:[{quantity:1,recipeId:"A-5-Hindi"}]})).items[0];
  assert.equal((await bags("countSeals",scan([]),before)).state,"STALE");
  await verifyPacked(admin,bag.id);
  await bags("breakBag",{recipeId:null,checked:true,reason},bag);
  const current=await bags("beginSeals",{reference:"SEALS98E"});
  const ids=(await db.query("select id from bags where loc='A' and consumed is null")).rows.map(r=>r.id);
  const measured={...scan(ids),serials:await fixtureSerials(db,ids)};
  const recount=await bags("countSeals",measured,current);
  assert.equal((await admin("countSeals",measured,recount)).state,"MATCHED");
});

test("A bag QR alone cannot verify a recorded seal, and a fresh opening invalidates both blind readings",async()=>{
  const packed=(await bags("bulkPack",{checked:true,reason,plans:[{quantity:2,recipeId:"A-5-Hindi"}]})).items;
  await verifyPacked(admin,...packed.map(x=>x.id));
  const scanned=(await db.query("select id from bags where loc='A' and consumed is null order by id")).rows.map(r=>r.id);
  const serials=await fixtureSerials(db,scanned);
  const selected=packed.find(b=>serials[scanned.indexOf(b.id)]!==null).id;
  const index=scanned.indexOf(selected);
  const read={...scan(scanned),serials};
  const start=()=>bags("beginSeals",{reference:uuid()});
  const first=await start();
  assert.equal(first.serialsOnFile,undefined);
  await assert.rejects(bags("countSeals",{...read,serials:[null]},first),{code:"PAIR_EACH_SERIAL"});
  const hidden=await bags("countSeals",{...read,serials:serials.with(index,null)},first);
  assert.equal(hidden.first,undefined);
  assert.equal(hidden.state,"RECOUNT");
  const result=await admin("countSeals",{...read,serials:serials.with(index,selected)},hidden);
  assert.equal(result.state,"INVESTIGATE");
  for(const r of [result.first,result.second]){
    assert.deepEqual(r.serialIssues,[selected]);
    assert.deepEqual(r.missing,[]);
    assert.deepEqual(r.unexpected,[]);
  }
  assert(!JSON.stringify(result).includes(serials[index]));
  const clean=await bags("countSeals",read,await start());
  const check=await verifyDispatch(admin,bags,selected,"shop");
  assert.equal((await admin("countSeals",read,clean)).state,"STALE");
  const cancellationKey=uuid(), historicalKey=uuid();
  const cancelled=await bags("cancelOpening",{reason},check,cancellationKey);
  assert.equal(cancelled.state,"CANCELLED");
  assert.equal(cancelled.seal,null);
  const stored=await db.query("select result from commands where key=$1",[cancellationKey]);
  assert.equal(stored.rows[0].result.seal,null);
  // Reproduce a pre-fix immutable response without changing the original command.
  await db.query(`insert into commands select $2,uid,role,loc,digest,
    jsonb_set(result,'{seal}',to_jsonb($3::text)) from commands where key=$1`,
    [cancellationKey,historicalKey,check.seal]);
  const replay=await bags("cancelOpening",{reason},check,historicalKey);
  assert.equal(replay.seal,null);
  assert.equal((await bags("command",{},{id:historicalKey})).result.seal,null);
  assert.equal((await admin("sampleDesk")).items.find(x=>x.id===check.id).seal,check.seal);
  const wrong=await bags("countSeals",read,await start());
  const fresh={...read,serials:serials.with(index,check.seal.toLowerCase())};
  const reviewed=await admin("countSeals",fresh,wrong);
  assert.equal(reviewed.state,"INVESTIGATE");
  assert.deepEqual(reviewed.first.serialIssues,[selected]);
  assert.deepEqual(reviewed.second.serialIssues,[]);
  const final=await admin("countSeals",fresh,await bags("countSeals",fresh,await start()));
  assert.equal(final.state,"MATCHED");
  assert.equal(final.serialsOnFile,serials.filter(Boolean).length);
  assert(!JSON.stringify(final).includes(check.seal));
  assert.equal((await db.query("select * from blind_count_drift")).rowCount,0);
  for(const bag of packed)await bags("breakBag",{recipeId:null,checked:true,reason},bag);
});

test("Two rejected parcels and verified supplier disposal close only the residual quantity",async()=>{
  const skuId="BK555",lines=[{skuId,quantity:6}];
  const p=await admin("purchase",{reference:"PO99",destination:"shop",publisher:"P31",expectedAt,lines});
  const signed=await controller("signPurchase",{},p);
  const received=await warehouse("acceptGoods",{reference:"GR99",lines},signed);
  await admin("matchInvoice",{reference:"BILL99",invoiceDate:"2026-12-05",lines:[{...lines[0],unitPaise:7000}]},received);
  const isolated=await warehouse("isolateStock",{reference:"ISO99",skuId,quantity:6,origin:"LOOSE",reason});
  const approved=await admin("decideInspection",{outcome:"RETURN",purchaseReference:"PO99",reason},isolated);
  const shipped=await warehouse("dispatchReturn",{reference:"SHIP99"},approved);
  await controller("reviewChange",approve,await admin("rejectClaim",{reference:"REFUSED99",reason},shipped));
  const status=async()=>(await admin("inspectionCases")).items.find(x=>x.id===isolated.id);
  const balance=async()=>(await admin("supplierDesk")).orders.find(x=>x.reference==="PO99");
  const current=await status(),receipt={reference:"BACK99A",quantity:2,checked:true,reason};
  const key=uuid();
  const part=await warehouse("receiveRejected",receipt,current,key);
  assert.equal(part.outstanding,4);assert.equal(part.state,"RETURN_DUE");
  await warehouse("receiveRejected",receipt,current,key);
  assert.equal((await status()).returned,2);
  const pay={kind:"PAYMENT",reference:"WAIT99",purchaseReference:"PO99",amountPaise:100,reason};
  await assert.rejects(admin("supplierEntry",pay),{code:"PUBLISHER_RETURN_PENDING"});
  await assert.rejects(warehouse("receiveRejected",{...receipt,quantity:5,reference:"OVER99"},part),{code:"CHECK_RETURN_QUANTITY"});
  await assert.rejects(warehouse("receiveRejected",receipt,part),{status:409});
  assert.equal((await status()).outstanding,4);
  const disposal={reference:"CERT99",quantity:3,certified:true,reason:"Signed destruction certificate received"};
  await assert.rejects(admin("disposeClaim",{...disposal,quantity:5},part),{status:422});
  await assert.rejects(warehouse("disposeClaim",disposal,part),{status:403});
  const stale=await admin("disposeClaim",disposal,part);
  const next=await warehouse("receiveRejected",{...receipt,reference:"BACK99B",quantity:1},part);
  await assert.rejects(controller("reviewChange",approve,stale),{status:412});
  await controller("reviewChange",{...approve,approve:false},stale);
  assert.equal(next.parcels.length,2);assert.equal((await balance()).returnPending,true);
  const proposal=await admin("disposeClaim",disposal,next);
  await assert.rejects(admin("reviewChange",approve,proposal),{status:403});
  await assert.rejects(admin("supplierEntry",pay),{code:"PUBLISHER_RETURN_PENDING"});
  const race=await Promise.allSettled([1,2].map(()=>controller("reviewChange",approve,{...proposal,id:proposal.id.toUpperCase()})));
  assert.equal(race.filter(x=>x.status==="fulfilled").length,1);
  const final=await status();
  assert.equal(final.state,"RETURN_SETTLED");assert.equal(final.disposed,3);assert.equal(final.outstanding,0);
  assert.equal(final.certificates[0].reference,"CERT99");
  assert.deepEqual(final.parcels.map(p=>[p.reference,p.quantity]),[["BACK99A",2],["BACK99B",1]]);
  await assert.rejects(warehouse("receiveRejected",{...receipt,reference:"LATE99"},final),{code:"RETURN_NOT_DUE"});
  const allowedPayment=await admin("supplierEntry",pay);
  assert.equal(allowedPayment.state,"PENDING");
  await controller("supplierDecision",{approve:false,verified:false,reason:"Control check only"},allowedPayment);
  assert.equal((await balance()).balancePaise,42000);
  assert.equal((await balance()).returnPending,false);
  assert.equal((await db.query("select amount::int from journal where source=$1 and debit='Damage'",["DISPOSAL:"+proposal.id])).rows[0].amount,21000);
  assert.equal((await warehouse("inspectionCases")).items.find(x=>x.id===isolated.id).certificates,undefined);
  for(const ref of ["BACK99A","BACK99B"]){
    const c=(await admin("inspectionCases")).items.find(x=>x.reference===ref);
    await controller("decideInspection",{reason,outcome:"RESTOCK"},c);
  }
});
test("Publisher exchanges require checked parcels, independent release and exact remaining credit",async()=>{
  const reference="PO-EXCHANGE",skuId="BK450",quantity=3;
  const d=await admin("purchase",{reference,publisher:"P31",destination:"shop",expectedAt,lines:[{skuId,quantity}]});
  const signed=await controller("signPurchase",{},d);
  const gr=await warehouse("acceptGoods",{reference:"EX-GRN",quantity},signed);
  await admin("matchInvoice",{reference:"EX-INV",quantity,unitPaise:7000,invoiceDate:"2026-12-02"},gr);
  const order=async()=> (await admin("supplierDesk")).orders.find(p=>p.reference===reference);
  const initiate=async (n,ref)=>{
    const item=await warehouse("isolateStock",{skuId,reference:ref,origin:"LOOSE",reason,quantity:n});
    const accepted=await admin("decideInspection",{outcome:"RETURN",purchaseReference:reference,reason},item);
    assert.equal(accepted.claim.accounts.balancePaise,(await order()).balancePaise);
    if (ref === "EX-AGAIN")
      await assert.rejects(warehouse("dispatchReturn",{reference:"ex-resend"},accepted),{code:"NEW_DISPATCH_REQUIRED"});
    return warehouse("dispatchReturn",{reference:"SEND-"+ref},{...accepted,id:accepted.id.toUpperCase()});
  };
  const sent=await initiate(3,"EX-CLAIM");
  const parcel={barcode:"000000000450",checked:true,quantity:1,reference:"EX-PARCEL",reason};
  const receipt=(b,c,key)=>warehouse("receivePublisherReplacement",b,c,key);
  const credit={reference:"EX-CREDIT",quantity:1,creditPaise:7000,reason};
  await assert.rejects(bags("receivePublisherReplacement",parcel,sent),{status:403});
  await assert.rejects(receipt({...parcel,barcode:"bad"},sent),{code:"WRONG_BOOK"});
  await assert.rejects(receipt({...parcel,quantity:4},sent),{code:"EXCESS_REPLACEMENT"});
  const key=uuid(),hold=await receipt(parcel,sent,key);
  assert.equal((await receipt(parcel,sent,key)).version,hold.version);
  assert.equal(hold.state,"REPLACEMENT_REVIEW");
  assert.equal(hold.claim.checking,1);
  assert.equal(hold.claim.accounts,null);
  assert.equal(hold.claim.transit,2);
  assert.equal((await order()).returnPending,true);
  await assert.rejects(controller("verifyCredit",credit,hold),{code:"DISPATCH_REQUIRED"});
  const review={receipt:hold.claim.replacements[0].id,approved:false,checked:true,reason:"Binding still defective"};
  await assert.rejects(admin("reviewPublisherReplacement",review,hold),{status:403});
  const failed=await controller("reviewPublisherReplacement",review,hold);
  assert.equal(failed.state,"REPLACEMENT_REJECTED");
  const resend={receipt:review.receipt,reference:"EX-RESEND",checked:true};
  await assert.rejects(warehouse("resendPublisherReplacement",{...resend,reference:"ship99"},failed),{code:"NEW_DISPATCH_REQUIRED"});
  const again=await warehouse("resendPublisherReplacement",{...resend,receipt:resend.receipt.toUpperCase()},failed);
  assert.equal(again.claim.transit,3);
  assert.equal(again.claim.checking,0);
  await assert.rejects(receipt(parcel,again),{status:409});
  const second=await receipt({...parcel,quantity:2,reference:"EX-PARCEL2"},again);
  const good={...review,receipt:second.claim.replacements.at(-1).id,approved:true,reason:"Edition, quantity and binding checked"};
  const races=await Promise.allSettled([1,2].map(()=>controller("reviewPublisherReplacement",good,second)));
  assert.equal(races.filter(r=>r.status==="fulfilled").length,1);
  const released=races.find(r=>r.status==="fulfilled").value;
  assert.equal(released.claim.replaced,2);
  assert.equal(released.claim.transit,1);
  assert.equal(released.claim.accounts.balancePaise,21000);
  assert.equal((await order()).returnPending,true);
  await assert.rejects(controller("verifyCredit",{...credit,quantity:2,creditPaise:14000},released),{code:"EXCESS_CREDIT"});
  await assert.rejects(admin("negotiateCredit",{...credit,quantity:2},released),{code:"EXCESS_CREDIT"});
  const final=await controller("verifyCredit",credit,released);
  assert.equal(final.state,"SETTLED");
  assert.equal(final.claim.accounts.balancePaise,14000);
  assert.equal(final.claim.accounts.notes.length,1);
  assert.equal((await order()).returnPending,false);
  await assert.rejects(receipt(parcel,final),{code:"DISPATCH_REQUIRED"});
  const single=await initiate(1,"EX-AGAIN");
  await db.query("update products set barcode='978-0-306-40615-7' where sku=$1",[skuId]);
  await assert.rejects(receipt({...parcel,barcode:"9780306406158",reference:"EX-PARCEL3"},single),{code:"WRONG_BOOK"});
  const last=await receipt({...parcel,barcode:"9780306406157",reference:"EX-PARCEL3"},single);
  const complete=await controller("reviewPublisherReplacement",{...good,receipt:last.claim.replacements[0].id},last);
  assert.equal(complete.state,"REPLACED");
  assert.equal(complete.claim.accounts.balancePaise,14000);
  assert.equal((await order()).returnPending,false);
  const m=await db.query("select units from stock where loc=$1 and sku=$2",["publisher:"+single.id,skuId]);
  assert.equal(m.rows[0].units,0);
  const evidence=await db.query("select count(*)::int n from journal where source like '%EXCHANGE:%'");
  assert.equal(evidence.rows[0].n,0);
  const statement=await admin("partyStatement",{}, {query:{kind:"SUPPLIER",code:"P31"}});
  const desk=await admin("supplierDesk");
  const total=rows=>rows.filter(o=>o.publisher==="P31").reduce((n,o)=>n+o.balancePaise,0);
  assert.equal(statement.expected,statement.closing);
  assert.equal(statement.closing,total(desk.orders)-total(desk.advances));
  assert.ok(statement.entries.some(e=>e.activity==="Supplier credit"));
  const parcelHistory=statement.history.filter(e=>e.source==="EX-CLAIM" &&
    (e.event.startsWith("Replacement ") || e.event==="Return dispatched"));
  assert.deepEqual(parcelHistory.map(e=>[e.event,e.reference,e.quantity]),[
    ["Replacement released","EX-PARCEL2",2],
    ["Replacement received","EX-PARCEL2",2],
    ["Replacement sent back","EX-RESEND",1],
    ["Replacement rejected","EX-PARCEL",1],
    ["Replacement received","EX-PARCEL",1],
    ["Return dispatched","SEND-EX-CLAIM",3],
  ]);
  assert.ok(parcelHistory.every(e=>e.sku===skuId));
  assert.ok(statement.history.some(e=>e.event==="Refused copies received" && e.reference==="BACK99B" && e.quantity===1));
  const rates=statement.history.filter(e=>e.event==="RATE approved" && e.source==="PO98");
  assert.deepEqual(rates.map(r=>[r.previousPaise,r.unitPaise]),[[6500,7200],[7000,6500]]);
  assert.ok(statement.history.some(e=>e.reference==="AMEND98" && e.event==="RATE declined"));
  assert.equal(statement.history.filter(e=>e.event==="Goods received" && e.source==="PO98")
    .reduce((s,e)=>s+e.quantity,0),4);
  assert.equal(statement.entries.at(-1).balance,statement.closing);
});

test("Active inspections survive the history limit without crossing locations",async()=>{
  await db.query("begin");
  try {
    await db.query(`insert into inspection_cases(id,reference,loc,sku,quantity,cost,origin,reported_by,reason,created)
      select gen_random_uuid(),'QUEUE-'||i,case when i=0 then 'warehouse' else 'shop' end,
        'BK1',1,7000,'LOOSE','warehouse','Queue test',now()-i*interval '1 day'
      from generate_series(0,201) i`);
    const reader={all:async(sql,...params)=>(await db.query(sql,params)).rows};
    const result=await inspection(reader,"inspectionCases",{role:"WAREHOUSE",loc:"shop"});
    const queue=result.items.filter(x=>x.reference.startsWith("QUEUE-"));
    assert.equal(queue.length,201);
    assert.ok(queue.every(x=>x.loc==="shop"&&x.valuePaise===undefined));
    assert.ok(queue.some(x=>x.reference==="QUEUE-201"));
  } finally {
    await db.query("rollback");
  }
});
