import {verifyPacked,verifyDispatch} from "./openings.mjs";
import Excel from "exceljs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import fs from "node:fs";
import { call } from "../packages/api-client/index.ts";
import { randomUUID as uuid } from "node:crypto";
import { spawnSync } from "node:child_process";
if (process.env.APP_ENV !== "test") throw Error("test only");
const base = "http://127.0.0.1:4100",
  db = new pg.Client({ connectionString: process.env.DATABASE_URL });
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
const [admin, controller, buyer, warehouse, bags, cashier, manager, guest] =
  await Promise.all(
    [
      "admin",
      "controller",
      "buyer",
      "warehouse",
      "bags",
      "cashier",
      "manager",
      "school",
    ].map(login),
  );
const input={eventId:"A",previous:null,academicYear:"2026-27",classLabel:"9",section:"Red",
  language2:"Hindi",language3:"French",kind:"COMBINED",reason:"School confirmation received",
  items:[{skuId:"BK3",quantity:2,edition:"2026",optional:false},{skuId:"BK4",quantity:3,edition:"A4",optional:true}]};
const approve={approve:true,reason:"Checked publisher and school list"};
test("Curriculum rejects duplicate items, unapproved publication, bad variants and self-review",async()=>{
  await assert.rejects(warehouse("curriculum"),{status:403});
  for(const patch of [{academicYear:"2026-32"},{language2:null},{kind:"BOOKS"},
    {items:[input.items[0],input.items[0]]},{items:[{...input.items[0],skuId:"UNKNOWN"}]}])
    await assert.rejects(admin("proposeRecipe",{...input,...patch}),{status:422});
  const first=await admin("proposeRecipe",input);
  const browse = async (q="") => (await call("findBooklists", {
    base, query: {school:"A", grade:"9", q},
  })).items;
  assert.equal((await browse()).some(x=>x.recipeId===first.id),false);
  const catalogue=async()=> (await admin("catalogue",{},{id:"A"})).items;
  assert.equal((await catalogue()).some(x=>x.recipeId===first.id),false);
  await assert.rejects(admin("decideRecipe",approve,first),{status:403});
  await controller("decideRecipe",approve,{...first,id:first.id.toUpperCase()});
  const found = (await browse("2026 A4 Hindi")).find(x=>x.recipeId===first.id);
  assert.equal(found.requiredPaise,60000);
  assert.equal(found.optionalPaise,60000);
  assert.equal(found.copies,5);
  assert.equal(found.optionalCopies,3);
  assert.equal(found.recipeVersion,1);
  await assert.rejects(controller("decideRecipe",approve,first),{status:412});
  assert.equal((await catalogue()).find(x=>x.recipeId===first.id).items[1].quantity,3);
  await assert.rejects(admin("proposeRecipe",input),{status:409});
  const {token}=await call("guestSession",{base});
  const guest=(op,body,row={})=>call(op,{base,token,body,id:row.id,version:row.version});
  const order=await guest("draft",{eventId:"A"});
  const estimate=await guest("estimate",{recipeId:first.id,exclude:[]},order);
  assert.equal(estimate.totalPaise,120000);
  await bags("seal",{recipeId:first.id,bagId:"C96BAG"});
  await verifyPacked(admin,"C96BAG");
  const edit={...input,previous:first.id,items:[{...input.items[0],quantity:1,edition:"Revised 2026"}]};
  const a=await admin("proposeRecipe",edit),b=await admin("proposeRecipe",edit);
  const settled=await Promise.allSettled([a,b].map(d=>controller("decideRecipe",approve,d)));
  assert.equal(settled.filter(x=>x.status==="fulfilled").length,1);
  const published=settled.find(x=>x.status==="fulfilled").value;
  assert.equal(published.detail.recipeVersion,2);
  assert.equal((await browse()).some(x=>x.recipeId===first.id),false);
  assert.equal((await browse("Revised")).find(x=>x.recipeId===published.id).requiredPaise,30000);
  const stale=published.id===a.id?b:a;
  await controller("decideRecipe",{approve:false,reason:"Replaced by approved list"},stale);
  assert.equal((await catalogue()).some(x=>x.recipeId===first.id),false);
  await assert.rejects(guest("submit",{quoteId:estimate.quoteId},estimate),{status:412});
  const fresh=await guest("estimate",{recipeId:published.id,exclude:[]},estimate);
  assert.equal(fresh.totalPaise,30000);
  assert.equal(fresh.items[0].edition,"Revised 2026");
  const trace=(id,actor=admin,query={})=>actor("editionHistory",{},{id,query});
  const versions=(await trace("BK3")).items;
  const old=versions.find(x=>x.recipe===first.id),current=versions.find(x=>x.recipe===published.id);
  assert.equal(old.edition,"2026");
  const facts={recipe:old.recipe,title:old.title,edition:old.edition,copyEdition:"2026",
    quantity:old.quantity,pricePaise:old.pricePaise,listRef:"ARCHIVE-001",copyRef:"STAMP-12"};
  const observe=(values,key)=>admin("observeEdition",values,{id:"BK3"},key);
  const approveCopy={accepted:true,reason:"Checked original page and copy marking"};
  await assert.rejects(warehouse("observeEdition",facts,{id:"BK3"}),{status:403});
  await assert.rejects(observe({...facts,recipe:stale.id}),{status:404});
  const retry=uuid(),match=await observe(facts,retry);
  const replay=await observe(facts,retry);
  assert.equal(replay.id,match.id);
  assert.equal(replay.status,match.status);
  assert.equal((await db.query("select count(*)::int n from edition_observations where sku='BK3' and evidence->>'copyRef'='STAMP-12'")).rows[0].n,1);
  assert.equal(match.status,"MATCH");
  await assert.rejects(admin("reviewEdition",approveCopy,match),{code:"INDEPENDENT_REVIEW"});
  assert.equal((await controller("reviewEdition",approveCopy,match)).status,"VERIFIED");
  await assert.rejects(controller("reviewEdition",approveCopy,match),{code:"ALREADY_REVIEWED"});
  const mismatch=await observe({...facts,copyEdition:"2027",pricePaise:old.pricePaise+1,copyRef:"STAMP-13"});
  assert.equal(mismatch.status,"MISMATCH");
  await assert.rejects(controller("reviewEdition",approveCopy,mismatch),{code:"EDITION_NOT_MATCHED"});
  const pending=await controller("editionChecks",{},{query:{skuId:"BK3"}});
  assert.deepEqual(pending.items.find(r=>r.id===mismatch.id).differences,["pricePaise","copyEdition"]);
  assert.ok(!pending.items.some(r=>r.id===match.id));
  await controller("reviewEdition",{accepted:false,reason:"Recheck supplier print run"},mismatch);
  const legacy=versions.find(x=>x.recipe==="A-5-Hindi");
  const missing=await observe({...facts,recipe:legacy.recipe,title:legacy.title,quantity:legacy.quantity,pricePaise:legacy.pricePaise});
  assert.equal(missing.status,"INCOMPLETE");
  await assert.rejects(controller("reviewEdition",approveCopy,missing),{code:"EDITION_NOT_MATCHED"});
  const checkHistory=await admin("editionChecks",{},{query:{scope:"all",skuId:"BK3"}});
  assert.equal(checkHistory.items.find(r=>r.id===match.id).accepted,true);
  assert.equal(checkHistory.items.find(r=>r.id===mismatch.id).accepted,false);
  await assert.rejects(db.query("delete from edition_observations where id=$1",[missing.id]));
  await assert.rejects(db.query("delete from edition_decisions where observation=$1",[match.id]));
  assert.deepEqual((await trace("BK3")).items,versions);
  assert.equal(old.successor,published.id);
  assert.equal(old.nextQuantity,1);
  assert.equal(old.nextEdition,"Revised 2026");
  assert.equal(old.replaced,current.published);
  assert.equal(current.pricePaise,30000);
  assert.equal(current.successor,null);
  assert.equal(versions.some(x=>x.recipe===stale.id),false);
  assert.equal(versions.find(x=>x.recipe==="A-5-Hindi").edition,null);
  const removed=(await trace("BK4")).items.find(x=>x.recipe===first.id);
  assert.equal(removed.successor,published.id);
  assert.equal(removed.nextQuantity,null);
  const following=await trace("BK3",admin,{cursor:versions[0].recipe});
  assert.deepEqual(following.items,versions.slice(1));
  await assert.rejects(trace("BK3",warehouse),{status:403});
  await assert.rejects(trace("BK3",admin,{cursor:""}),{status:422});
  await assert.rejects(trace("BAD-NO-SKU"),{status:404});
  await assert.rejects(bags("seal",{recipeId:first.id,bagId:"INVALID96"}),{status:409});
  assert.equal((await bags("bag",{},{id:"C96BAG"})).items[0].quantity,2);
  const history=await admin("curriculum");
  assert.equal(history.recipes.find(x=>x.id===first.id).successor,published.id);
  await assert.rejects(db.query("update recipes set detail='{}' where id=$1",[first.id]));
});

test("Joint packing shares loose copies, replays original labels, and repacks without reusing IDs",async()=>{
  const desk=await bags("packingDesk");
  const a=desk.recipes.find(x=>x.id==="A-5-Hindi"),b=desk.recipes.find(x=>x.id==="A-5-Bengali");
  const item=(recipe,quantity)=>({recipeId:recipe.id,quantity});
  const reason="Contents verified at bench",checked=true;
  assert.ok(a.buildable>1);
  const total=await db.query("select sum(units) n from stock where sku='BK3'");
  const held=await bags("bulkPack",{reason,checked,plans:[item(a,1),item(b,1)]});
  assert.equal(held.items.length,2);
  const key=uuid(),body={reason,checked,plans:[item(a,1)]};
  const pack=await bags("bulkPack",body,{},key);
  assert.deepEqual((await bags("bulkPack",body,{},key)).items,pack.items);
  const original=pack.items[0];
  await verifyPacked(admin,original.id,...held.items.map(x=>x.id));
  await assert.rejects(warehouse("packingHistory",{},{id:original.id}),{status:404});
  await assert.rejects(bags("breakBag",{reason,checked,recipeId:"B-5-Hindi"},original),{status:422});
  const next=await bags("breakBag",{reason,checked,recipeId:b.id},original);
  await verifyPacked(admin,next.items[0].id);
  assert.notEqual(next.items[0].id,original.id);
  const history=await bags("packingHistory",{},original);
  assert.equal(history.events.at(-1).replacement,next.items[0].id);
  assert.equal(history.used,true);
  await assert.rejects(bags("breakBag",{reason,checked,recipeId:null},original),{status:409});
  for(const x of [...held.items,...next.items])await bags("breakBag",{reason,checked,recipeId:null},x);
  assert.equal((await db.query("select sum(units) n from stock where sku='BK3'")).rows[0].n,total.rows[0].n);
  const need={...input,classLabel:"Only one set",kind:"BOOKS",items:[{...input.items[0],quantity:60}]};
  const ids=[];
  for(const language2 of ["Hindi","Bengali"]){
    const proposal=await admin("proposeRecipe",{...need,language2});
    await controller("decideRecipe",approve,proposal);ids.push(proposal.id);
  }
  await assert.rejects(bags("bulkPack",{reason,checked,plans:ids.map(recipeId=>({recipeId,quantity:1}))}),{code:"STOCK_CONFLICT"});
  assert.equal((await bags("packingDesk")).recipes.filter(x=>ids.includes(x.id)&&x.buildable===1).length,2);
});

test("Publishing a new edition stops pending approvals, preserves holds and allows a fresh family quote", async () => {
  const reviewer = await login("reviewer");
  const proposal = { ...input, classLabel: "Edition check" };
  const first = await admin("proposeRecipe", proposal);
  await controller("decideRecipe", approve, first);
  const family = async () => {
    const {token} = await call("guestSession", {base});
    return (op, body, row={}) => call(op, {base, token, body, id:row.id, version:row.version});
  };
  const guest = await family(), sibling = await family();
  const request = {recipeId:first.id, exclude:[]};
  const submit = async f => {
    const draft = await f("draft", {eventId:"A"});
    const quote = await f("estimate", request, draft);
    return f("submit", {quoteId:quote.quoteId}, quote);
  };
  const held = await reviewer("approve", {}, await reviewer("claim", {}, await submit(sibling)));
  const submitted = await submit(guest);
  const review = await reviewer("claim", {}, await submit(guest));
  const stable = await admin("proposeRecipe",{...proposal,classLabel:"Unchanged sibling",language2:"Bengali"});
  await controller("decideRecipe",approve,stable);
  const combined = await sibling("estimate",{recipeId:stable.id,exclude:[],siblings:[request]},
    await sibling("draft",{eventId:"A"}));
  const pair = await reviewer("claim",{},await sibling("submit",{quoteId:combined.quoteId},combined));
  const query = {grade:proposal.classLabel,q:"Hindi"};
  const bySibling = await reviewer("queue",{}, {id:"A",query});
  assert.ok(bySibling.grades.includes(proposal.classLabel));
  assert.ok(bySibling.items.some(x=>x.id===pair.id && x.action==="REVIEW"));
  assert.ok((await admin("familyRegister",{}, {id:"A",query})).rows.some(x=>x.id===pair.id));
  const correction = {remove:["BK4"], reason:"Optional copies unavailable"};
  const revised = await reviewer("revise", correction, await reviewer("claim", {}, await submit(guest)));
  assert.equal(revised.omittedItems[0].quantity, 3);
  await assert.rejects(guest("estimate", request, review), {code:"INVALID_STATE"});
  const next = await admin("proposeRecipe", {
    ...proposal, previous:first.id, language3:null,
    items:[{...input.items[0], edition:"New printing"},input.items[1]],
  });
  await controller("decideRecipe", approve, next);
  const conflict = {code:"RECIPE_REPLACED",status:412};
  await assert.rejects(reviewer("approve",{},pair),conflict);
  assert.equal((await sibling("track",{},pair)).listReplaced,true);
  const stale = (await reviewer("queue",{},{id:"A",query})).items.find(x=>x.id===pair.id);
  assert.equal(stale.action,"WAIT");
  assert.equal(stale.listReplaced,true);
  const refreshed = await sibling("estimate",{recipeId:stable.id,exclude:[],siblings:[{recipeId:next.id,exclude:["BK3"]}]},pair);
  assert.equal(refreshed.childGroups[1].recipeId,next.id);
  // The other child's edition can change while the parent edits the refreshed basket.
  const replacedFirst=await admin("proposeRecipe",{...proposal,previous:stable.id,
    classLabel:"Unchanged sibling",language2:"Bengali",
    items:[{...input.items[0],edition:"Second printing"},input.items[1]]});
  await controller("decideRecipe",approve,replacedFirst);
  await assert.rejects(sibling("submit",{quoteId:refreshed.quoteId},refreshed),conflict);
  const updated=await sibling("estimate",{recipeId:replacedFirst.id,exclude:["BK4"],
    siblings:[{recipeId:next.id,exclude:["BK3"]}]},refreshed);
  assert.deepEqual(updated.childGroups.map(g=>g.items.map(i=>i.skuId)),[["BK3"],["BK4"]]);
  assert.equal(updated.childGroups[0].items[0].edition,"Second printing");
  assert.equal(updated.childGroups[1].items[0].quantity,3);
  await assert.rejects(sibling("submit",{quoteId:refreshed.quoteId},refreshed),{status:412});
  const current=await reviewer("claim",{},await sibling("submit",{quoteId:updated.quoteId},updated));
  assert.equal(current.id,pair.id);
  await sibling("withdraw",{reason:"Combined revision checked"},current);
  await assert.rejects(reviewer("claim", {}, submitted), conflict);
  await assert.rejects(reviewer("approve", {}, review), conflict);
  await assert.rejects(reviewer("revise", correction, review), conflict);
  await assert.rejects(guest("submit", {quoteId:revised.quoteId}, revised), conflict);
  await assert.rejects(guest("estimate", request, review), conflict);
  await assert.rejects(sibling("amend", {remove:["BK4"]}, held), conflict);
  assert.equal((await guest("track", {}, review)).listReplaced, true);
  const queue = (await reviewer("queue", {}, {id:"A"})).items;
  for (const row of [submitted, review, revised, held]) {
    const found = queue.find(o=>o.id===row.id);
    assert.equal(found.listReplaced, true);
    assert.equal(found.action, "WAIT");
  }
  const withdraw = {reason:"End of family order rehearsal"};
  const tendered = await sibling("tender", {}, held);
  assert.equal(tendered.cashDue, true);
  await sibling("withdraw", withdraw, tendered);
  for (const row of [submitted, review, revised]) {
    const quote = await guest("estimate", {recipeId:next.id,exclude:["BK4"]}, row);
    assert.equal(quote.id, row.id);
    assert.equal(quote.state, "DRAFT");
    assert.equal(quote.previous, undefined);
    assert.equal(quote.expiresAt, null);
    assert.equal(quote.language3, null);
    assert.equal(quote.omittedItems.length, 1);
    assert.equal(quote.items[0].edition, "New printing");
    assert.equal(quote.totalPaise, 60000);
    await assert.rejects(guest("submit", {quoteId:row.quoteId}, quote), {code:"REPRICE_REQUIRED"});
    const sent = await guest("submit", {quoteId:quote.quoteId}, quote);
    const reserved = await reviewer("approve", {}, await reviewer("claim", {}, sent));
    assert.equal(reserved.state, "APPROVED");
    const consents = await db.query("select quote from quote_consents where order_id=$1", [row.id]);
    assert.equal(consents.rowCount, 2);
    await guest("withdraw", withdraw, reserved);
  }
});

test("Sealed bag custody requires a matching scan at destination and prevents duplicate movement",async()=>{
  const reason="Physical seal checked",checked=true;
  const bag=(await bags("bulkPack",{reason,checked,plans:[{recipeId:"A-5-Hindi",quantity:1}]})).items[0];
  const ship={bagId:bag.id,destination:"shop",reference:"BAG97",checked,expectedAt:new Date(Date.now()+3600000).toISOString()};
  await verifyPacked(admin,bag.id);
  ship.seal=(await verifyDispatch(admin,bags,bag.id,"shop")).seal;
  const key=uuid(),sent=await bags("sendBag",ship,{},key);
  assert.equal((await bags("sendBag",ship,{},key)).id,sent.id);
  await assert.rejects(bags("sendBag",{...ship,reference:"DUP97"}),{code:"BAG_CONFLICT"});
  await assert.rejects(bags("breakBag",{reason,checked,recipeId:null},bag),{code:"BAG_CONFLICT"});
  const receive={seal:ship.seal,bagId:bag.id,reference:"IN97",checked};
  assert.ok((await warehouse("bagTransfers")).items.some(x=>x.id===sent.id));
  await assert.rejects(bags("receiveBag",receive,sent),{status:403});
  await assert.rejects(warehouse("receiveBag",{...receive,bagId:"wrong"},sent),{code:"WRONG_SEAL"});
  assert.equal((await warehouse("receiveBag",receive,sent)).receiver,"warehouse");
  await assert.rejects(warehouse("receiveBag",receive,sent),{code:"ALREADY_RECEIVED"});
  const {seal}=await verifyDispatch(admin,warehouse,bag.id,"A");
  const back=await warehouse("sendBag",{...ship,seal,destination:"A",reference:"BACK97"});
  await bags("receiveBag",{...receive,seal,reference:"HOME97"},back);
  await bags("breakBag",{reason,checked,recipeId:null},bag);
});
