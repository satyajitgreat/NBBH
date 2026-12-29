import Excel from "exceljs";
import { suppliers } from "../dist/apps/api/suppliers.js";
import { stockDesk } from "../dist/apps/api/stock.js";
import { sealCounts } from "../dist/apps/api/sealCounts.js";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { target } from "../database/target.mjs";
import fs from "node:fs";
import { call } from "../packages/api-client/index.ts";
import { randomUUID as uuid } from "node:crypto";
import { spawnSync } from "node:child_process";
if (process.env.APP_ENV !== "test") throw Error("test only");
const base = "http://127.0.0.1:4100",
  db = new pg.Client(target().config);
await db.connect();
after(() => db.end());
const users = JSON.parse(fs.readFileSync(".local/test/users.json"));
const login = async (userId) => {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body = {}, row = {}, key = uuid()) =>
    call(op, { base, token, body, id: row.id, version: row.version, key, query:row.query });
};
const [admin, controller, buyer, warehouse, bags, manager] =
  await Promise.all(
    [
      "admin",
      "controller",
      "buyer",
      "warehouse",
      "bags",
      "manager",
    ].map(login),
  );
const expectedAt = new Date(Date.now() + 86400000).toISOString();
const read = async (sql, ...p) => (await db.query(sql, p)).rows[0];
const units = async (loc, sku = "BK20") =>
  Number(
    (await read("select units from stock where loc=$1 and sku=$2", loc, sku))
      ?.units ?? 0,
  );
const report = () => {
  const r = spawnSync(process.execPath, ["scripts/reconcile.mjs"], {
    encoding: "utf8",
  });
  return JSON.parse(r.stdout);
};
const lines=[{skuId:"BK30",quantity:4},{skuId:"BK135",quantity:7}];
const draft={reference:"PO-GROUP",destination:"shop",publisher:"P31",expectedAt,lines};
test("Pending approvals and open orders remain visible beyond 200 entries",async()=>{
  await db.query("begin");
  try {
    await db.query(`insert into supplier_entries(id,reference,publisher,kind,amount,proposer,reason,loc)
      select gen_random_uuid(),'QUEUE-'||i,'P31','ADVANCE',100,'admin','Queue test','shop'
      from generate_series(1,201) i`);
    await db.query(`insert into procurement(id,reference,sku,publisher,destination,expected_at,creator,quantity,unit_cost,valuation_cost)
      select gen_random_uuid(),'QUEUE-'||i,'BK1','P31','shop',now(),'admin',1,7000,7000
      from generate_series(1,201) i`);
    await db.query(`insert into consignments(id,reference,sku,origin,destination,expected_at,sender,quantity)
      select gen_random_uuid(),'QUEUE-'||i,'BK1','shop','A',now(),'warehouse',1 from generate_series(1,201) i`);
    await db.query(`insert into physical_counts(id,loc,sku,counter,cutoff,expected,state,counted)
      select gen_random_uuid(),'COUNT-'||i,'BK1','warehouse',0,7,'REVIEW',2 from generate_series(1,201) i`);
    await db.query(`insert into seal_counts(id,loc,reference,counter,expected,cutoff,witnesses)
      select gen_random_uuid(),'COUNT-'||i,'QUEUE-'||i,'warehouse','{}',0,'[]' from generate_series(1,201) i`);
    const reader={all:async(sql,...params)=>(await db.query(sql,params)).rows};
    const inQueue=x=>x.reference.startsWith("QUEUE-");
    const manager={role:"ADMIN",loc:"shop"};
    const filters={transferQuery:"QUEUE-",purchaseQuery:"QUEUE-",countQuery:"COUNT-"};
    const first=await stockDesk(reader,"stockDesk",manager,filters);
    const next=await stockDesk(reader,"stockDesk",manager,{
      ...filters,transferPage:"2",purchasePage:"2",countPage:"2",
    });
    for(const list of ["checks","transfers","purchases"]){
      assert.deepEqual(first.pages[list],{page:1,hasMore:true});
      assert.deepEqual(next.pages[list],{page:2,hasMore:false});
      assert.equal(first[list].length,200);
      assert.equal(next[list].length,1);
      const results=[...first[list],...next[list]];
      const refs=results.map(x=>list==="checks"?x.loc:x.reference);
      assert.equal(new Set(refs).size,201);
      if(list==="checks"){
        assert(results.every(x=>x.loc.startsWith("COUNT-")&&x.expected===null&&x.counted===null));
      }else assert(results.every(inQueue));
    }
    assert.equal((await sealCounts(reader,"sealCounts",manager)).items.filter(inQueue).length,201);
    const local={role:"WAREHOUSE",loc:"COUNT-1"};
    const isolated=await stockDesk(reader,"stockDesk",local,{});
    assert.equal(isolated.checks.length,1);
    assert.equal(isolated.transfers.length,0);
    assert.equal((await sealCounts(reader,"sealCounts",local)).items.length,1);
    const warehouse=await stockDesk(reader,"stockDesk",{role:"WAREHOUSE",loc:"shop"},filters);
    assert.equal(warehouse.purchases.length,0);
    const entries=page=>suppliers(reader,"supplierDesk",manager,{},undefined,undefined,{page,q:"QUEUE-"});
    const suppliersFirst=await entries("1"),suppliersNext=await entries("2");
    assert.equal(suppliersFirst.hasMore,true);
    assert.equal(suppliersNext.hasMore,false);
    assert.equal(suppliersFirst.entries.length,200);
    assert.equal(suppliersNext.entries.length,1);
    const pending=[...suppliersFirst.entries,...suppliersNext.entries];
    assert.equal(new Set(pending.map(x=>x.reference)).size,201);
    assert(pending.every(x=>inQueue(x)&&x.state==="PENDING"));
  } finally {
    await db.query("rollback");
  }
});
test("Multi-line PO keeps costs private and rejects partial or duplicate invoice coverage",async()=>{
  await assert.rejects(admin("purchase",{...draft,lines:[lines[0],lines[0]]}),{status:422});
  await assert.rejects(admin("purchase",{...draft,lines:[lines[0],{skuId:"BK31",quantity:1}]}),{status:422});
  const po=await admin("purchase",draft);
  assert.equal(po.totalCostPaise,77000);
  assert.equal(po.lines.length,2);
  await assert.rejects(admin("signPurchase",{},po),{status:403});
  const approved=await controller("signPurchase",{},po);
  const child=await read("select id from procurement where parent_id=$1",po.id);
  await assert.rejects(warehouse("acceptGoods",{quantity:1,reference:"INVALID"},{...child,version:2}),{status:403});
  const visible=(await warehouse("stockDesk")).purchases.find(x=>x.id===po.id);
  assert.equal(visible.lines.length,2);
  assert.doesNotMatch(JSON.stringify(visible),/cost|invoice|paise/i);
  assert.equal((await buyer("stockDesk")).purchases.some(p=>p.id===po.id),false);
  const bill={reference:"INV-GROUP",invoiceDate:"2026-12-01",lines:lines.map(x=>({...x,unitPaise:7000}))};
  await assert.rejects(admin("matchInvoice",{...bill,lines:bill.lines.slice(0,1)},approved),{status:422});
  // Each line fits independently. The total of the disputed bill would prevent reversal.
  const oversized=lines.map(x=>({...x,quantity:5000,unitPaise:1_000_000_000_000}));
  await assert.rejects(admin("matchInvoice",{...bill,lines:oversized},approved),{code:"BAD_AMOUNT",status:422});
  assert.equal((await read("select invoice from procurement where id=$1",po.id)).invoice,null);
  const invoice=await admin("matchInvoice",bill,approved);
  assert.equal(invoice.state,"DISPUTED");
  await assert.rejects(warehouse("acceptGoods",{reference:"OVER-G",lines:[{skuId:"BK135",quantity:2},{skuId:"BK30",quantity:5}]},invoice),{code:"EXCESS_RECEIPT"});
  assert.equal(await units("shop","BK135"),0);
  const gr={reference:"PART-G",lines:[lines[0],{skuId:"BK135",quantity:2}]};
  const partial=await warehouse("acceptGoods",gr,invoice);
  assert.equal(partial.remaining,5);
  assert.equal((await read("select count(*) n from receiving_notes where document_ref='PART-G'")).n,"2");
  assert.equal(await read("select 1 from journal where source=$1 and credit='Payable'",po.id),undefined);
  await assert.rejects(warehouse("acceptGoods",{reference:"LATE",lines:[lines[0]]},invoice),{status:412});
  const last={reference:"LAST-G",lines:[{skuId:"BK135",quantity:5}]},key=uuid();
  const [x,y]=await Promise.all([1,2].map(()=>warehouse("acceptGoods",last,partial,key)));
  assert.equal(x.state,"MATCHED");assert.equal(y.version,x.version);
  assert.equal(await units("shop","BK135"),7);
  assert.equal((await read("select sum(amount)::int n from journal where source in ($1,$2) and credit='Payable'",po.id,child.id)).n,77000);
  assert.equal(report().purchase_drift,"0");
});

test("Invoice dispute, separate correction approval, protected history and role-specific documents",async()=>{
  const order=await admin("purchase",{...draft,reference:"PO-CORRECT",lines:[{skuId:"BK240",quantity:2},{skuId:"BK345",quantity:1}]});
  const sheet=async(user,row)=>{
    const file=await user("purchaseExcel",{},row);
    const wb=new Excel.Workbook();
    await wb.xlsx.load(Buffer.from(await file.arrayBuffer()));
    return wb;
  };
  const preview=await sheet(admin,order);
  assert.match(preview.getWorksheet("Order").getCell("A1").value,/DRAFT.*NOT PLACED/);
  await assert.rejects(warehouse("purchasePdf",{},order),{status:403});
  const signed=await controller("signPurchase",{},order);
  const corrected=order.lines.map(x=>({skuId:x.skuId,quantity:x.quantity,unitPaise:x.unitCostPaise}));
  const bill={invoiceDate:"2026-12-01",reference:"INV-GROUP",lines:corrected};
  await assert.rejects(admin("matchInvoice",bill,signed),{status:409});
  const disputed=await admin("matchInvoice",{...bill,reference:"INV-CORRECT",lines:[{...corrected[0],unitPaise:9900},corrected[1]]},signed);
  const correction={reference:"DOC-1",reason:"Verified replacement from publisher",lines:corrected};
  const proposed=await admin("proposeCorrection",correction,disputed);
  const decision={correctionId:proposed.correction.id,approve:true,reason:"Original invoice and new rate checked"};
  await assert.rejects(admin("reviewCorrection",decision,proposed),{status:403});
  const declined=await controller("reviewCorrection",{...decision,approve:false},proposed);
  assert.equal(declined.state,"DISPUTED");
  const again=await admin("proposeCorrection",{...correction,reference:"DOC-2"},declined);
  const accepted=await controller("reviewCorrection",{...decision,correctionId:again.correction.id.toUpperCase()},again);
  assert.equal(accepted.state,"DISPUTED");
  assert.equal(await read("select 1 from journal where source=$1",order.id),undefined);
  const done=await warehouse("acceptGoods",{reference:"GR-CORRECT",lines:corrected.map(({skuId,quantity})=>({skuId,quantity}))},accepted);
  assert.equal(done.state,"MATCHED");
  assert.equal((await read("select original from invoice_corrections where id=$1",decision.correctionId)).original[0].unitPaise,9900);
  const pick=await sheet(warehouse,done);
  assert.equal(pick.getWorksheet("Order").getRow(3).cellCount,4);
  assert.equal(pick.getWorksheet("Goods receipts").rowCount,3);
  assert.equal(pick.getWorksheet("Invoice reviews"),undefined);
  assert.doesNotMatch(JSON.stringify(pick.getWorksheet("Order").getSheetValues()),/INR|INV-CORRECT|9900|7000/);
  assert.equal((await sheet(admin,done)).getWorksheet("Invoice reviews").rowCount,3);
  for(const [lang,title,tab] of [["hi","गोदाम प्राप्ति सूची","आदेश"],["bn","গুদামে গ্রহণের তালিকা","অর্ডার"]]){
    const row={...done,query:{lang}};
    const input=Buffer.from(await(await warehouse("purchasePdf",{},row)).arrayBuffer());
    const text=spawnSync("pdftotext",["-","-"],{input,encoding:"utf8"});
    assert.equal(text.status,0);
    assert.ok(text.stdout.includes(title),text.stdout);
    assert.doesNotMatch(text.stdout,/INR|INV-CORRECT|9900|7000/);
    const file=await sheet(warehouse,row);
    assert.equal(file.getWorksheet(tab).getCell("A1").value,title);
    assert.equal(file.worksheets.length,2);
  }
  await assert.rejects(warehouse("purchasePdf",{},{...done,query:{lang:"fr"}}),{status:422});
  const pdf=await warehouse("purchasePdf",{},done);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,4).toString(),"%PDF");
  await assert.rejects(buyer("purchaseExcel",{},done),{status:403});
  assert.equal(report().purchase_drift,"0");
});
async function discrepancy(quantity,recount=quantity){
  const opened=await warehouse("countStart",{skuId:"BK135"});
  const first=await warehouse("countSubmit",{quantity},opened);
  assert.equal(first.expected,undefined);
  return admin("countReview",{quantity:recount,reason:"Independent physical check"},first);
}
const decide={action:"ADJUST",reason:"Checked delivery and bin records"};
test("Variance requires independent approval, records both directions and preserves evidence",async()=>{
  for(const quantity of [5,7]){
    const review=await discrepancy(quantity);
    assert.equal(review.state,"INVESTIGATE");
    await assert.rejects(admin("resolveCount",decide,review),{status:403});
    await assert.rejects(manager("resolveCount",decide,review),{status:403});
    const key=uuid();
    const result=await controller("resolveCount",decide,{...review,id:review.id.toUpperCase()},key);
    assert.equal(result.delta,quantity===5?-2:2);
    assert.equal(result.state,"ADJUSTED");
    assert.equal((await controller("resolveCount",decide,{...review,id:review.id.toUpperCase()},key)).version,result.version);
    await assert.rejects(controller("resolveCount",decide,review),{status:412});
    assert.equal(await units("shop","BK135"),quantity);
    const j=await read("select debit,credit,amount::int n from journal where source=$1","COUNT:"+review.id);
    assert.equal(j.n,14000);assert.equal(j.debit,quantity===5?"StockVariance":"Inventory");
    await assert.rejects(read("update physical_counts set counted=42 where id=$1",review.id),{code:"P0001"});
    await assert.rejects(read("delete from count_decisions where count_id=$1",review.id),{code:"P0001"});
  }
  const control=report();
  assert.equal(control.inventory_value,control.inventory_ledger);
  assert.equal(control.variance_drift,"0");
});
test("Shortage cannot consume held copies or post a journal on failure",async()=>{
  await db.query("begin");
  await db.query("update stock set held=6 where sku='BK135' and loc='shop'");
  await db.query("insert into moves(loc,sku,units,held,source) values('shop','BK135',0,6,'test-reserve')");
  await db.query("commit");
  const review=await discrepancy(4);
  await assert.rejects(controller("resolveCount",decide,review),{code:"STOCK_CONFLICT"});
  assert.equal(await read("select 1 from journal where source=$1","COUNT:"+review.id),undefined);
  assert.equal(await read("select 1 from count_decisions where count_id=$1",review.id),undefined);
  assert.equal(await units("shop","BK135"),7);
  await db.query("begin");
  await db.query("update stock set held=0 where sku='BK135' and loc='shop'");
  await db.query("insert into moves(loc,sku,units,held,source) values('shop','BK135',0,-6,'test-release')");
  await db.query("commit");
  const decision=await controller("resolveCount",{...decide,action:"RECOUNT"},review);
  await warehouse("countSubmit",{quantity:7},{id:decision.replacement,version:1});
});
test("Disagreement and later movements force fresh blind counts",async()=>{
  for(const changed of [false,true]){
    const review=await discrepancy(4,changed?4:6);
    if(changed)await warehouse("receive",{reference:"AFTER-COUNT",skuId:"BK135",quantity:1});
    await assert.rejects(controller("resolveCount",decide,review),{code:changed?"COUNT_MOVED":"RECOUNT_REQUIRED"});
    const decision=await controller("resolveCount",{...decide,action:"RECOUNT"},review);
    assert.equal(decision.state,"RECOUNT");
    assert.equal(report().unresolved_counts,"1");
    const next=(await warehouse("stockDesk")).checks.find(x=>x.id===decision.replacement);
    assert.equal(next.expected,undefined);
    assert.equal((await warehouse("countSubmit",{quantity:changed?8:7},next)).state,"MATCHED");
  }
  assert.equal(report().unresolved_counts,"0");
});

test("Stale assigned recount remains unresolved until a fresh count succeeds",async()=>{
  const decision=await controller("resolveCount",{...decide,action:"RECOUNT"},await discrepancy(4,6));
  await warehouse("receive",{reference:"AFTER-RECOUNT",skuId:"BK135",quantity:1});
  const replaced=await warehouse("countSubmit",{quantity:8},{id:decision.replacement,version:1});
  assert.equal(replaced.state,"STALE");
  assert.equal(report().unresolved_counts,"1");
  const fresh=await warehouse("countStart",{skuId:"BK135"});
  assert.equal(report().unresolved_counts,"1");
  assert.equal((await warehouse("countSubmit",{quantity:9},fresh)).state,"MATCHED");
  assert.equal(report().unresolved_counts,"0");
});

test("Isolate, release, damage loss, capped publisher dispatch and independent credit",async()=>{
  const isolate=(reference,quantity=1)=>warehouse("isolateStock",{reference,quantity,skuId:"BK30",reason:"Damaged cover",origin:"LOOSE"});
  const first=await isolate("COND-1");
  assert.equal(first.valuePaise,undefined);
  assert.equal(await units("shop","BK30"),3);
  assert.equal((await buyer("inspectionCases")).items.some(x=>x.id===first.id),false);
  await assert.rejects(buyer("dispatchReturn",{reference:"DIS-0"},first),{status:403});
  const decide=(row,outcome,extra={})=>admin("decideInspection",{outcome,reason:"Checked case against goods",...extra},row);
  await decide(first,"RESTOCK");
  assert.equal(await units("shop","BK30"),4);
  const damage=await isolate("COND-2");
  const loss=await decide(damage,"WRITE_OFF");
  assert.equal(loss.state,"WRITTEN_OFF");
  assert.equal((await read("select amount::int n from journal where source=$1 and debit='Damage'","DECISION:"+damage.id)).n,7000);
  const ret=await isolate("COND-3",3);
  await assert.rejects(decide(ret,"RETURN",{purchaseReference:"PO-CORRECT"}),{code:"MATCHED_PURCHASE_REQUIRED"});
  const queued=await admin("supplierEntry",{kind:"PAYMENT",reference:"PRE-RETURN",amountPaise:50000,purchaseReference:"PO-GROUP",reason:"Invoice evidence before return"});
  const approved=await decide(ret,"RETURN",{purchaseReference:"PO-GROUP"});
  await assert.rejects(controller("supplierDecision",{approve:true,verified:true,reason:"Investigate pending return"},queued),{code:"PUBLISHER_RETURN_PENDING"});
  assert.equal((await admin("supplierDesk")).orders.find(x=>x.reference==="PO-GROUP").returnPending,true);
  await controller("supplierDecision",{approve:false,verified:false,reason:"Await credit first"},queued);
  const credit={reference:"CN-1",creditPaise:21000,reason:"Supplier credit note verified"};
  await assert.rejects(controller("verifyCredit",credit,approved),{code:"DISPATCH_REQUIRED"});
  const sent=await warehouse("dispatchReturn",{reference:"SHIP-1"},approved);
  assert.equal(sent.state,"DISPATCHED");
  assert.equal(await units("publisher:"+sent.id,"BK30"),3);
  assert.equal(await read("select 1 from journal where source=$1","CREDIT:"+sent.id),undefined);
  await assert.rejects(admin("verifyCredit",credit,sent),{status:403});
  await assert.rejects(controller("verifyCredit",{...credit,creditPaise:20999},sent),{code:"CREDIT_MISMATCH"});
  const result=await Promise.allSettled([1,2].map(()=>controller("verifyCredit",credit,sent)));
  assert.equal(result.filter(x=>x.status==="fulfilled").length,1);
  assert.equal(result.find(x=>x.status==="rejected").reason.status,412);
  assert.equal(await units("publisher:"+sent.id,"BK30"),0);
  assert.equal((await read("select amount::int n from journal where source=$1 and debit='Payable'","CREDIT:"+sent.id)).n,21000);
  await warehouse("receive",{reference:"EXTRA-30",skuId:"BK30",quantity:2});
  const excess=await isolate("COND-4",2);
  await assert.rejects(decide(excess,"RETURN",{purchaseReference:"PO-GROUP"}),{code:"EXCESS_RETURN"});
  await decide(excess,"RESTOCK");
  const r=report();
  const history=await admin("stockHistory",{},{id:"BK30"});
  assert.ok(history.balances.every(b=>b.units===b.rebuilt&&b.held===b.rebuiltHeld));
  assert.ok(history.balances.some(b=>b.condition==="Publisher return"&&b.units===0));
  assert.ok(history.movements.some(m=>m.source==="CREDIT:"+sent.id&&m.units===-3));
  await assert.rejects(warehouse("stockHistory",{},{id:"BK30"}),{status:403});
  await assert.rejects(bags("seal",{bagId:"inspection",recipeId:"A-5-Hindi"}),{status:422});
  assert.equal(r.inspection_drift,"0");
  assert.equal(r.pending_inspections,"0");
  assert.equal(r.inventory_value,r.inventory_ledger);
});

test("Publisher advance and payment evidence, outstanding credit and concurrent allocation",async()=>{
  const verified={approve:true,verified:true,reason:"Independent statement check"};
  const draft={kind:"ADVANCE",publisher:"P31",reference:"BANK-95",amountPaise:15000,reason:"Test debit voucher"};
  await assert.rejects(warehouse("supplierDesk"),{status:403});
  await assert.rejects(warehouse("supplierEntry",draft),{status:403});
  const entry=await admin("supplierEntry",draft);
  assert.equal(entry.state,"PENDING");
  await assert.rejects(admin("supplierDecision",verified,entry),{status:403});
  await assert.rejects(controller("supplierDecision",{...verified,verified:false},entry),{status:422});
  assert.equal((await admin("supplierDesk")).advances.length,0);
  const key=uuid();
  for(let i=0;i<2;i++)assert.equal((await controller("supplierDecision",verified,{...entry,id:entry.id.toUpperCase()},key)).state,"POSTED");
  await assert.rejects(admin("supplierEntry",draft),{status:409});
  const group=(await admin("supplierDesk")).orders.find(o=>o.reference==="PO-GROUP");
  assert.equal(group.creditedPaise,21000);
  assert.equal(group.balancePaise,56000);
  const apply={kind:"ALLOCATE",amountPaise:12000,advanceReference:entry.reference,reason:"Apply deposit"};
  const candidates=await Promise.all(["PO-GROUP","PO-CORRECT"].map(purchaseReference=>
    admin("supplierEntry",{...apply,purchaseReference,reference:"ALLOC-"+purchaseReference})));
  const decisions=await Promise.allSettled(candidates.map(row=>controller("supplierDecision",verified,row)));
  assert.equal(decisions.filter(x=>x.status==="fulfilled").length,1);
  const failed=decisions.findIndex(x=>x.status==="rejected");
  assert.equal(decisions[failed].reason.code,"ADVANCE_UNAVAILABLE");
  await controller("supplierDecision",{...verified,approve:false,reason:"Already applied elsewhere"},candidates[failed]);
  const current=await admin("supplierDesk");
  assert.equal(current.advances[0].balancePaise,3000);
  const pay={kind:"PAYMENT",purchaseReference:"PO-GROUP",reference:"BANK-96",
    amountPaise:current.orders.find(o=>o.reference==="PO-GROUP").balancePaise,reason:"Verified bank debit"};
  await assert.rejects(admin("supplierEntry",{...pay,amountPaise:pay.amountPaise+1}),{code:"EXCEEDS_PAYABLE"});
  const entries=await Promise.all([pay,{...pay,reference:"BANK-97"}].map(b=>admin("supplierEntry",b)));
  const payments=await Promise.allSettled(entries.map(row=>controller("supplierDecision",verified,row)));
  assert.equal(payments.filter(x=>x.status==="fulfilled").length,1);
  const rejected=payments.findIndex(x=>x.status==="rejected");
  assert.equal(payments[rejected].reason.code,"EXCEEDS_PAYABLE");
  await controller("supplierDecision",{...verified,approve:false},entries[rejected]);
  assert.equal((await admin("supplierDesk")).orders.find(o=>o.reference==="PO-GROUP").balancePaise,0);
  const control=report();
  assert.equal(control.supplier_ledger,"3000");assert.equal(control.supplier_advances,"3000");
  assert.equal(control.supplier_drift,"0");
});

test("Split invoices release only received coverage and partial credits keep remaining units blocked",async()=>{
  const items=[{skuId:"BK450",quantity:5},{skuId:"BK555",quantity:2}];
  const po=await admin("purchase",{...draft,reference:"PO96",lines:items});
  const signed=await controller("signPurchase",{},po);
  const bill=(reference,n)=>({reference,invoiceDate:"2026-12-02",lines:[{skuId:"BK450",quantity:n,unitPaise:7000}]});
  await assert.rejects(admin("splitInvoice",bill("INV-GROUP",2),signed),{status:409});
  const first=await admin("splitInvoice",bill("SPLIT1",2),signed);
  assert.equal(first.splits[0].matched,false);
  await assert.rejects(admin("splitInvoice",bill("BAD",4),first),{code:"EXCESS_INVOICE"});
  await assert.rejects(admin("matchInvoice",bill("OTHER",1),first),{code:"INVOICE_ALREADY_RECORDED"});
  const second=await admin("splitInvoice",{...bill("SPLIT2",3),lines:[...bill("SPLIT2",3).lines,{...items[1],unitPaise:7000}]},first);
  const part=await warehouse("acceptGoods",{reference:"GR96A",lines:[{skuId:"BK450",quantity:2}]},second);
  assert.equal(part.splits,undefined);
  const balance=async()=>(await admin("supplierDesk")).orders.find(o=>o.reference==="PO96");
  assert.equal((await balance()).balancePaise,14000);
  const more=await warehouse("acceptGoods",{reference:"GR96B",lines:[{skuId:"BK450",quantity:3}]},part);
  assert.equal((await balance()).balancePaise,14000);
  const key=uuid(),finish=()=>warehouse("acceptGoods",{reference:"GR96C",lines:[items[1]]},more,key);
  assert.equal((await finish()).state,"MATCHED");await finish();
  assert.equal((await balance()).balancePaise,49000);
  const isolated=await warehouse("isolateStock",{reference:"RET96",skuId:"BK450",quantity:4,origin:"LOOSE",reason:"Cover damage"});
  const approved=await admin("decideInspection",{outcome:"RETURN",reason:"Publisher accepted",purchaseReference:"PO96"},isolated);
  const sent=await warehouse("dispatchReturn",{reference:"SHIP96"},approved);
  const credit={reference:"NOTE96A",quantity:1,creditPaise:7000,reason:"Partial credit note verified"};
  const partial=await controller("verifyCredit",credit,sent);
  assert.equal(partial.credited,1);
  assert.equal(partial.state,"DISPATCHED");
  assert.equal(await units("publisher:"+sent.id,"BK450"),3);
  assert.equal((await balance()).balancePaise,42000);
  assert.equal((await balance()).returnPending,true);
  assert.equal(report().inspection_drift,"0");
  await assert.rejects(controller("verifyCredit",credit,partial),{status:409});
  await assert.rejects(controller("verifyCredit",{...credit,quantity:4},partial),{code:"EXCESS_CREDIT"});
  const final=await controller("verifyCredit",{...credit,quantity:3,reference:"NOTE96B",creditPaise:21000},partial);
  assert.equal(final.state,"CREDITED");
  assert.equal(final.history.length,2);
  assert.equal((await balance()).returnPending,false);
  assert.equal((await balance()).balancePaise,21000);
  const r=report();assert.equal(r.inspection_drift,"0");assert.equal(r.split_drift,"0");assert.equal(r.purchase_drift,"0");
});

test("Independent whole and split reversals retain receipts and support replacement invoices",async()=>{
  const lines=[{skuId:"BK450",quantity:3}];
  const po=await admin("purchase",{...draft,reference:"PO97",lines});
  const signed=await controller("signPurchase",{},po);
  const receipt=await warehouse("acceptGoods",{reference:"GR97",lines},signed);
  const invoice=(reference,quantity=3)=>({reference,invoiceDate:"2026-12-02",lines:[{...lines[0],quantity,unitPaise:7000}]});
  const whole=await admin("matchInvoice",invoice("WHOLE97"),receipt);
  const reason="Cancelled by publisher",reverse={reason,splitId:null},approve={reason,approve:true};
  const payment=await admin("supplierEntry",{kind:"PAYMENT",purchaseReference:"PO97",reference:"PENDING97",amountPaise:100,reason});
  await assert.rejects(admin("reverseInvoice",reverse,whole),{code:"RESOLVE_PAYMENTS_FIRST"});
  await controller("supplierDecision",{reason,approve:false,verified:false},payment);
  const request=await admin("reverseInvoice",reverse,whole);
  await assert.rejects(admin("reviewChange",approve,request),{code:"INDEPENDENT_REVIEW"});
  const key=uuid();
  for(let i=0;i<2;i++)assert.equal((await controller("reviewChange",approve,request,key)).state,"POSTED");
  await assert.rejects(controller("reviewChange",approve,request),{status:412});
  const refresh=async()=>({...whole,version:(await read("select version from procurement where id=$1",whole.id)).version});
  await assert.rejects(admin("matchInvoice",invoice("WHOLE97"),await refresh()),{status:409});
  const again=await admin("matchInvoice",invoice("WHOLE97B"),await refresh());
  assert.equal(again.received,3);
  assert.equal(report().purchase_drift,"0");
  await controller("reviewChange",approve,await admin("reverseInvoice",reverse,again));
  const first=await admin("splitInvoice",invoice("S97A",1),await refresh());
  const second=await admin("splitInvoice",invoice("S97B",2),first);
  const undo=i=>admin("reverseInvoice",{reason,splitId:second.splits[i].id},second);
  await assert.rejects(undo(0),{code:"REVERSE_LATER_LINES_FIRST"});
  const decline=await controller("reviewChange",{reason,approve:false},await undo(1));
  assert.equal(decline.state,"DECLINED");
  const pending=await undo(1);
  await controller("reviewChange",approve,pending);
  const balance=async()=>(await admin("supplierDesk")).orders.find(o=>o.reference==="PO97");
  assert.equal((await balance()).balancePaise,7000);
  const final=await admin("splitInvoice",invoice("S97C",2),await refresh());
  assert.equal(final.state,"MATCHED");assert.equal(final.splits.length,2);
  assert.equal((await balance()).balancePaise,21000);
  const isolated=await warehouse("isolateStock",{reference:"RET97",skuId:"BK450",quantity:3,origin:"LOOSE",reason});
  const accepted=await admin("decideInspection",{outcome:"RETURN",reason,purchaseReference:"PO97"},isolated);
  const sent=await warehouse("dispatchReturn",{reference:"SHIP97"},accepted);
  await assert.rejects(admin("reverseInvoice",{reason,splitId:final.splits[1].id},final),{code:"LINKED_RETURN"});
  const claim={reference:"CN97",quantity:2,creditPaise:11500,reason:"Publisher agreed reduced credit"};
  const proposal=await admin("negotiateCredit",claim,sent);
  await assert.rejects(warehouse("supplierChanges"),{status:403});
  await assert.rejects(admin("reviewChange",approve,proposal),{status:403});
  const stale=await admin("negotiateCredit",{...claim,reference:"OTHER97"},sent);
  await controller("reviewChange",approve,proposal);
  await assert.rejects(controller("reviewChange",approve,stale),{status:412});
  await controller("reviewChange",{reason,approve:false},stale);
  assert.equal((await balance()).balancePaise,9500);
  assert.equal((await balance()).returnPending,true);
  const extra=await admin("negotiateCredit",{...claim,reference:"PREM97",quantity:1,creditPaise:7100},{...sent,version:4});
  await controller("reviewChange",approve,extra);
  assert.equal((await balance()).returnPending,false);assert.equal((await balance()).balancePaise,2400);
  const history=await admin("partyStatement",{}, {query:{kind:"SUPPLIER",code:"P31"}});
  assert.equal(history.expected,history.closing);
  assert.deepEqual(history.entries.filter(e=>e.activity==="Purchase invoice" && e.reference.startsWith("WHOLE97"))
    .map(e=>e.reference),["WHOLE97","WHOLE97B"]);
  for(const activity of ["ADVANCE","ALLOCATE","PAYMENT","Split invoice","Invoice reversal","Supplier credit"])
    assert.ok(history.entries.some(e=>e.activity===activity),activity);
  assert.equal(history.entries.filter(e=>e.reference==="PREM97").reduce((n,e)=>n+e.change,0),-7100);
  const drain=spawnSync(process.execPath,["scripts/wait-test-outbox.mjs"],{encoding:"utf8"});
  assert.equal(drain.status,0,drain.stderr);
  const result=report();
  assert.equal(result.ok,true,JSON.stringify(result));
});

test("amended inventory valuation must stay exact even with a low negotiated rate",async()=>{
  const {adjustments}=await import("../dist/apps/api/adjustments.js");
  const {sql}=await import("../dist/apps/api/core.js");
  await db.query("begin");
  try {
    const {id}=await read(`insert into procurement(id,reference,sku,publisher,destination,expected_at,creator,approver,quantity,unit_cost,valuation_cost)
      values(gen_random_uuid(),'VALUE-SAFETY','BK30','P31','shop',now(),'admin','controller',1,100,1000000000000) returning id`);
    const amend=quantity=>adjustments(sql(db),"amendPurchase",{uid:"admin"},{
      reference:"AMEND-VALUE",reason:"Checked valuation",expectedAt,cancel:false,lines:[{skuId:"BK30",quantity}]
    },id,1);
    await assert.rejects(amend(9008),{code:"BAD_AMOUNT",status:422});
    assert.equal((await read("select count(*) n from supplier_changes where purchase_id=$1",id)).n,"0");
    assert.equal((await amend(9007)).snapshot.valuePaise,900700);
  } finally { await db.query("rollback"); }
});
