import { countedDrawer } from "../scripts/count-fixture.mjs";
import {verifyPacked,verifyDispatch} from "./openings.mjs";
import {spawnSync} from "node:child_process";
import {deliver,bounce} from "../scripts/invitation-delivery.mjs";
import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID,randomBytes,createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import pg from "pg";
import {call} from "../packages/api-client/index.ts";
import {allocationStatus,matchesReservation,prepareCash,reconnectLedger,refreshAllocation,startReturn,confirmOfflineReceipt,confirmOfflineReturn} from "../packages/offline.ts";
import {otp} from "../dist/apps/api/identity.js";
import {target} from "../database/target.mjs";
assert.equal(process.env.APP_ENV,"test");
const base="http://127.0.0.1:4100";
const users=JSON.parse(readFileSync(".local/test/users.json"));
const db=new pg.Client(target().config);
const q=async (s,...args)=>(await db.query(s,args)).rows[0];
const login=async userId=>(await call("login",{base,body:{userId,password:users[userId]}})).token;
const post=(token,op,body,id,key,version)=>call(op,{base,token,body,id,key,version});
const seed="GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const code=(offset=0)=>otp(seed,Math.floor(Date.now()/30000)+offset);
const digest=s=>createHash("sha256").update(s).digest("hex");
const userId="paired",password=randomBytes(24).toString("hex"),deviceSecret=randomBytes(32).toString("hex");
let admin,token,shiftId,grant,invite,recoveredQueue;
test.before(async()=>{await db.connect();admin=await login("admin")});
test.after(async()=>{await db.end()});
test("bootstrap, delivery timeout, bounce, invalidation and session-specific step-up",async()=>{
  const operator=(...args)=>spawnSync(process.execPath,["scripts/staff-invites.mjs",...args],{encoding:"utf8"});
  const args=["bootstrap","newadmin","newadmin@example.invalid","A"];
  for (const invalid of [
    ["bootstrap","admin",args[2],"A"], // occupied seed ID without an enrolled identity
    ["bootstrap",args[1],"first..last@example.invalid","A"],
    ["bootstrap",args[1],"a".repeat(245)+"@example.invalid","A"],
  ]) assert.equal(operator(...invalid).status,1);
  assert.equal((await q("select count(*) n from staff_invites")).n,"0");
  const first=operator(...args);
  assert.equal(first.status,0,first.stderr);
  const id=first.stdout.trim();
  assert.notEqual(operator(...args).status,0);
  assert.notEqual(operator("send",id).status,0);
  const settings={sender:"sender@example.invalid",host:"staff.example.invalid"};
  await assert.rejects(deliver(db,id,settings,async()=>{throw Error("timeout")}),/Unconfirmed delivery/);
  assert.equal((await q("select status from staff_invites where id=$1",id)).status,"FAILED");
  process.env.APPROVED_INVITE=id;
  try{assert.equal(operator("retry-bootstrap",id).status,0)}finally{delete process.env.APPROVED_INVITE}
  const links=[];
  const send=()=>deliver(db,id,settings,async msg=>{
    assert.deepEqual(msg.Destination.ToAddresses,["newadmin@example.invalid"]);
    links.push(msg.Message.Body.Text.Data.split("#invite=")[1]);
    return {MessageId:"mock-"+links.length};
  });
  const receipt=await send();
  await assert.rejects(send());
  await assert.rejects(bounce(db,id,"different"));
  await bounce(db,id,receipt);
  assert.equal((await q("select token_hash from staff_invites where id=$1",id)).token_hash,null);
  const activate=invitation=>post(null,"activate",{invitation,password,seed,otp:code(-1)});
  await assert.rejects(activate(links[0]),{status:401});
  const requeue=()=>post(admin,"manageStaff",{action:"RESEND",reason:"Correct mailbox confirmed"},id);
  await requeue();
  await assert.rejects(deliver(db,id,settings,async()=>{await requeue();return {MessageId:"late"}}),/superseded/);
  await send();
  assert.equal((await activate(links[1])).activated,true);
  const loginCode=code(); // Replay the exact login value even across a TOTP time step.
  const account=await post(null,"login",{userId:"newadmin",password,otp:loginCode});
  await q("update staff_sessions set authenticated=now()-interval '6 minutes' where hash=$1",digest(account.token));
  const invite=()=>post(account.token,"inviteStaff",{userId:"review3",email:"review3@example.invalid",role:"REVIEWER",locationId:"A"});
  await assert.rejects(invite(),{code:"FRESH_MFA_REQUIRED"});
  await assert.rejects(post(account.token,"stepUp",{otp:loginCode}),{status:401});
  const fresh=code(1);
  assert.equal((await post(account.token,"stepUp",{otp:fresh})).verified,true);
  await assert.rejects(post(account.token,"stepUp",{otp:fresh}),{status:401});
  assert.equal((await invite()).status,"QUEUED");
  assert.equal((await q("select count(*) n from invitation_events where invitation=$1",id)).n,"9");
});
test("TOTP reference and invitation-only access",async()=>{
  assert.equal(otp(seed,1),"287082");
  const body={userId,email:"paired@example.invalid",locationId:"A",role:"CASHIER"};
  await assert.rejects(post(await login("cashier"),"inviteStaff",body),{status:403});
  invite=await post(admin,"inviteStaff",body);
  const listing = (await call("staffAccess", { base, token: admin })).items.find(row => row.id === invite.id);
  assert.equal(listing.userId, userId);
  assert.equal(listing.paired, false);
  assert.deepEqual(Object.keys(listing).sort(), ["id", "locationId", "paired", "role", "status", "userId"]);
  await assert.rejects(post(admin,"inviteStaff",{...body,userId:"paired2",email:"PAIRED@example.invalid"}),{status:409});
  const deliver=async()=>{
    const link=randomBytes(32).toString("hex");
    await q("update staff_invites set status='SENT',token_hash=$1,expires=now()+interval '30 minutes' where id=$2",digest(link),invite.id);
    return link;
  };
  const old=await deliver();
  await post(admin,"manageStaff",{action:"RESEND",reason:"Mailbox verified"},invite.id);
  const invitation=await deliver();
  const activate=link=>post(null,"activate",{invitation:link,password,seed,otp:code(-1)});
  await assert.rejects(activate(old),{status:401});
  const results=await Promise.allSettled([activate(invitation),activate(invitation)]);
  assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
  const row=await q("select * from staff_identity where uid=$1",userId);
  assert(!row.factor.includes(seed));
  assert.equal((await q("select token_hash from staff_invites where id=$1",invite.id)).token_hash,null);
});
test("newer history cannot hide active accounts or resurrect superseded invitations",async()=>{
  const old=randomUUID();
  await q("insert into staff_invites(id,uid,email,role,loc,issuer,status) values($1,$2,'prior@example.invalid','CASHIER','A','admin','FAILED')",old,userId);
  await assert.rejects(post(admin,"manageStaff",{action:"RESEND",reason:"Mailbox confirmed"},old),{code:"ACCOUNT_EXISTS"});
  await q(`insert into staff_invites(id,uid,email,role,loc,issuer,status)
    select gen_random_uuid(),'old-'||n,'old-'||n||'@example.invalid','PACKER','A','admin','REVOKED' from generate_series(1,201) n`);
  const directory=await call("staffAccess",{base,token:admin,query:{scope:"active"}});
  assert.ok(directory.items.some(x=>x.id===invite.id&&x.status==="USED"));
  const history=await call("staffAccess",{base,token:admin,query:{scope:"all",q:userId}});
  assert.ok(history.items.some(x=>x.id===old&&x.status==="FAILED"));
  assert.ok(history.items.some(x=>x.id===invite.id&&x.status==="USED"));
});
test("MFA replay refused and second device rejected",async()=>{
  await assert.rejects(post(null,"login",{userId,password}),{status:401});
  const body={userId,password,deviceSecret,otp:code()};
  const me=await post(null,"login",body);
  token=me.token;
  await assert.rejects(post(null,"login",body),{status:401});
  await assert.rejects(post(null,"login",{...body,deviceSecret:"b".repeat(64),otp:code(1)}),{status:403});
  shiftId=(await post(token,"openShift",{locationId:"A",deviceId:me.deviceId,openingCashPaise:0})).shiftId;
  await assert.rejects(post(await login("cashier"),"allocateOffline",{shiftId,skuId:"BK6",quantity:1}),{status:403});
});
test("exclusive allocation, gap, clock, quantity and tender checks",async()=>{
  const body={shiftId,skuId:"BK6",quantity:4};
  const key=randomUUID();
  grant=await post(token,"allocateOffline",body,undefined,key);
  assert.equal((await post(token,"allocateOffline",body,undefined,key)).id,grant.id);
  await checkClaim(grant);
  assert.equal((await q("select held from stock where loc='A' and sku='BK6'")).held,4);
  await assert.rejects(post(token,"closeShift",countedDrawer(0),shiftId,undefined,1),{status:409});
  for(const change of [{sequence:2},{quantity:5},{totalPaise:1},{tenderPaise:0},{soldAt:"2000-01-01T00:00:00.000Z"}])
    await assert.rejects(post(token,"syncOffline",{...sale(),...change},grant.id),e=>[409,422].includes(e.status));
  assert.equal((await q("select count(*) n from offline_sales")).n,"0");
});
function sale(){return {shiftId,sequence:1,quantity:2,totalPaise:20000,tenderPaise:25000,
  handoverConfirmed:true,saleIntentId:randomUUID(),soldAt:new Date().toISOString()}}
test("simultaneous same-key sync only posts once and unused units return",async()=>{
  assert.equal((await q("select unit_cost from offline_costs where grant_id=$1 and sku='BK6'",grant.id)).unit_cost,"7000");
  assert.equal(JSON.stringify(grant).includes("unit_cost"),false);
  await q("update products set cost=7200 where sku='BK6'");
  const body=sale(), key=randomUUID();
  body.saleIntentId=body.saleIntentId.toUpperCase();
  const [x,y]=await Promise.all([1,2].map(()=>post(token,"syncOffline",body,grant.id.toUpperCase(),key)));
  assert.equal((await q("select intent from invoices where id=$1",x.invoiceId)).intent,body.saleIntentId.toLowerCase());
  assert.equal(x.invoiceId,y.invoiceId);
  assert.equal(x.changePaise,5000);
  assert.equal((await q("select amount from journal where source=$1 and debit='COGS'",x.invoiceId)).amount,"14000");
  assert.equal((await q("select amount from journal where source=$1 and debit='CostVariance'","COST:"+x.invoiceId)).amount,"400");
  await q("update products set cost=7000 where sku='BK6'");
  await q("insert into journal(loc,source,debit,credit,amount) values('A','reset-test-valuation','Inventory','CostVariance',400)");
  assert.equal(x.offlineNumber,grant.id+"-1");
  await assert.rejects(post(token,"syncOffline",body,grant.id),{status:409});
  await assert.rejects(post(token,"syncOffline",{...body,tenderPaise:26000},grant.id,key),{status:409});
  const row=await q("select * from stock where sku='BK6' and loc='A'");
  assert.equal(row.units,98);assert.equal(row.held,2);
  const close={shiftId,sequence:2,remaining:2,countConfirmed:true};
  await assert.rejects(post(token,"returnOffline",{...close,remaining:1},grant.id),{status:409});
  const inbox=async()=> (await call("offlineReview",{base,token:admin})).conflicts;
  await assert.rejects(call("offlineReview",{base,token}),{status:403});
  const mismatch=(await inbox()).find(c=>c.grantId===grant.id && c.code==="COUNT_MISMATCH");
  const resolution={reason:"Recount verified against returned allocation"};
  await assert.rejects(post(admin,"resolveOffline",resolution,mismatch.id),{status:409});
  await assert.rejects(post(token,"returnOffline",{...close,remaining:1},grant.id),{status:409});
  assert.equal((await inbox()).filter(c=>c.grantId===grant.id && c.code==="COUNT_MISMATCH").length,1);
  const posted=(await inbox()).find(c=>c.intent===body.saleIntentId.toLowerCase());
  assert.equal(posted.invoiceId,x.invoiceId);
  const independent=await login("controller");
  const escalation={reason:"Missing signed allocation return count"};
  const escalate=()=>post(admin,"escalateOffline",escalation,mismatch.id,"raise-"+mismatch.id);
  await assert.rejects(post(token,"escalateOffline",escalation,mismatch.id),{status:403});
  assert.equal((await escalate()).status,"ESCALATED");
  assert.equal((await escalate()).status,"ESCALATED");
  await assert.rejects(post(independent,"escalateOffline",escalation,mismatch.id),{code:"ALREADY_ESCALATED"});
  await assert.rejects(post(independent,"resolveOffline",resolution,mismatch.id),{code:"RECONCILIATION_REQUIRED"});
  assert.equal((await inbox()).find(c=>c.id===mismatch.id).escalation.reason,escalation.reason);
  await post(admin,"resolveOffline",resolution,posted.id);
  await assert.rejects(post(admin,"escalateOffline",escalation,posted.id),{code:"ALREADY_RESOLVED"});
  await post(token,"returnOffline",close,grant.id);
  await assert.rejects(post(token,"resolveOffline",resolution,mismatch.id),{status:403});
  await assert.rejects(post(admin,"resolveOffline",resolution,mismatch.id),{code:"INDEPENDENT_REVIEW"});
  const resolve=()=>post(independent,"resolveOffline",resolution,mismatch.id,mismatch.id);
  assert.equal((await resolve()).status,"RESOLVED");
  assert.equal((await resolve()).status,"RESOLVED");
  await assert.rejects(post(independent,"resolveOffline",resolution,mismatch.id),{status:409});
  await assert.rejects(q("delete from offline_escalations where conflict=$1",mismatch.id));
  assert.equal((await inbox()).find(c=>c.id===mismatch.id).reason,resolution.reason);
  await assert.rejects(q("delete from offline_resolutions where conflict=$1",mismatch.id));
  assert.equal((await q("select held from stock where loc='A' and sku='BK6'")).held,0);
  assert.equal((await q("select count(*) n from receipts")).n,"1");
});
test("last copy sync, immutable evidence and zero-count closure survive lost replies",async()=>{
  const g=await post(token,"allocateOffline",{shiftId,skuId:"BK6",quantity:1});
  const body={...sale(),soldAt:g.issuedAt,quantity:1,totalPaise:10000,tenderPaise:10000};
  assert.equal((await q(`select issued=$2::timestamptz and expires=issued+interval '2 hours' exact
    from offline_grants where id=$1`,g.id,g.issuedAt)).exact,true);
  await assert.rejects(post(token,"syncOffline",{...body,soldAt:new Date(Date.parse(g.issuedAt)-1).toISOString()},g.id),
    {code:"CLOCK_OR_LEASE_INVALID"});
  const result=await post(token,"syncOffline",body,g.id,body.saleIntentId);
  assert.equal(result.offlineNumber,g.id+"-1");
  assert.equal((await call("offlineStatus",{base,token})).grant.remaining,0);
  await assert.rejects(q("delete from offline_sales where grant_id=$1",g.id),/Posted evidence/);
  const close={shiftId,sequence:2,remaining:0,countConfirmed:true};
  const key=randomUUID();
  await post(token,"returnOffline",close,g.id,key);
  assert.equal((await post(token,"returnOffline",close,g.id,key)).status,"CLOSED");
  assert.equal((await call("offlineStatus",{base,token})).grant,null);
});
test("concurrent invitations cannot claim one mailbox twice",async()=>{
  const attempts=await Promise.allSettled(["a","b"].map(userId=>post(admin,"inviteStaff",{
    userId:"race-"+userId,email:"race@example.invalid",role:"CASHIER",locationId:"A"
  })));
  assert.equal(attempts.filter(x=>x.status==="fulfilled").length,1);
  assert.equal(attempts.find(x=>x.status==="rejected").reason.status,409);
});
test("mixed allocation, bag break, frozen prices, exact counts and retry",async()=>{
  const wh=await login("bags");
  const draft=await post(admin,"proposePrice",{recipeId:"A-5-Hindi",rateBps:500,reason:"Offline full set",previous:null});
  await post(await login("controller"),"decidePrice",{approve:true},draft.id,undefined,draft.version);
  const bagIds=["OF-01","OF-02","OF-03"];
  for(const bagId of bagIds) await post(wh,"seal",{recipeId:"A-5-Hindi",bagId});
  const loose=[{skuId:"BK2",quantity:2},{skuId:"BK7",quantity:1}];
  await assert.rejects(post(token,"allocateOffline",{shiftId,loose,bagIds}),{code:"SAMPLE_PENDING"});
  await verifyPacked((op,body,row)=>call(op,{base,token:admin,body,id:row?.id,version:row?.version,key:randomUUID()}),...bagIds);
  await assert.rejects(post(token,"allocateOffline",{shiftId,loose,bagIds:["OF-01","OF-01"]}),{status:422});
  const g=await post(token,"allocateOffline",{shiftId,loose,bagIds});
  assert.ok(matchesReservation({shiftId,loose,bagIds},g,allocationStatus(await call("offlineStatus",{base,token}))));
  assert.equal((await post(null,"deviceCheck",{grantId:g.id,deviceSecret})).active,true);
  assert.equal((await post(null,"deviceCheck",{grantId:g.id,deviceSecret:"b".repeat(64)})).active,false);
  assert.equal(g.lines.length,11);
  assert.equal((await q("select held from stock where loc='A#OF-01' and sku='BK2'")).held,1);
  await q("update products set price=50100 where sku='BK2'");
  const first=prepareCash({grant:g,pending:[]},[1,1,1,0,0,1,1,1,0,0,0],220000,Date.parse(g.issuedAt),randomUUID());
  assert.equal(first.latest.totalPaise,205000);
  assert.equal(first.grant.lines[3].opened,true);
  assert.throws(()=>prepareCash(first,first.latest.quantities,220000,Date.now(),randomUUID()));
  const second=prepareCash(first,[0,0,0,1,0,0,0,0,0,0,0],30000,Date.parse(g.issuedAt)+1,randomUUID());
  const [a,b]=second.pending;
  const verifier=await login("controller");
  const change=async(who,action,row,extra={})=>post(who,"changeGate",{action,reason:"Device tally verified",evidence:randomUUID(),...extra},row.id,randomUUID(),row.version);
  const gate=await call("gateStatus",{base,token:admin});
  assert.ok(gate.devices.some(d=>d.id===g.id));
  const hold=await change(admin,"STOP",gate);
  assert.equal((await post(null,"deviceCheck",{grantId:g.id,deviceSecret})).active,false);
  await assert.rejects(post(token,"syncOffline",a,g.id,a.saleIntentId),{code:"SERVICE_PAUSED"});
  const restart=await change(admin,"REQUEST_OPEN",hold);
  await assert.rejects(change(verifier,"ACCEPT",restart,{reconciled:true}),{code:"INTEGRITY_REVIEW_REQUIRED"});
  await change(verifier,"ACCEPT",restart,{reconciled:true,devicesChecked:true});
  assert.equal((await post(null,"deviceCheck",{grantId:g.id,deviceSecret})).active,true);
  const status=()=>call("offlineStatus",{base,token});
  const expired=await call("updates",{base,token,query:{cursor:"legacy-123"}});
  assert.equal(expired.resetRequired,true);
  const recovered=await reconnectLedger({...second,eventCursor:"legacy-123"},async()=>expired,status);
  assert.deepEqual(recovered.pending,[a,b]);
  const repeated=await reconnectLedger(recovered,async()=>({items:[{eventId:"a"},{eventId:"a"}],nextCursor:"a",resetRequired:false}),status);
  assert.deepEqual(repeated.pending,[a,b]);
  assert.deepEqual(repeated.grant,second.grant);
  assert.equal(refreshAllocation(second,g).grant.state,"OPEN");
  assert.equal(refreshAllocation(second,{...g,lines:g.lines.map((x,i)=>i===0?{...x,remaining:1}:x)}).grant.state,"QUARANTINED");
  assert.equal(refreshAllocation(second,{...g,deviceId:"other"}).pending.length,2);
  const online={shiftId,cartRevision:1,saleIntentId:randomUUID(),fulfilmentMode:"SEPARATE",
    groups:[{groupId:"online",bagId:bagIds[0],items:g.lines.slice(2,5).map(x=>({skuId:x.skuId,quantity:1,disposition:"HAND_OVER"}))}]};
  await assert.rejects(post(token,"quote",online),{code:"STOCK_CONFLICT"});
  await assert.rejects(post(token,"syncOffline",{...a,totalPaise:1},g.id),{status:422});
  await assert.rejects(post(token,"syncOffline",b,g.id),{status:409});
  const receipt=await post(token,"syncOffline",a,g.id,a.saleIntentId);
  assert.equal(refreshAllocation(second,(await call("offlineStatus",{base,token})).grant).grant.state,"OPEN");
  assert.equal(receipt.groups.length,3);
  assert.equal(receipt.groups[2].pricing.discountPaise,5000);
  assert.equal(receipt.groups[1].pricing.discountPaise,0);
  assert.equal(receipt.groups[1].pricing.eligible,false);
  assert.equal(receipt.groups[2].pricing.eligible,true);
  assert.equal((await post(token,"syncOffline",a,g.id,a.saleIntentId)).invoiceId,receipt.invoiceId);
  assert.equal((await q("select held from stock where loc='A' and sku='BK3'")).held,1);
  const looseReceipt=await post(token,"syncOffline",b,g.id,b.saleIntentId);
  assert.equal(looseReceipt.groups[0].bagId,undefined);
  const changed=structuredClone(receipt);
  changed.groups[2].items[0].quantity++;
  assert.throws(()=>confirmOfflineReceipt(second,changed),/mismatch/);
  const tail=confirmOfflineReceipt(second,receipt);
  assert.deepEqual(tail.pending,[b]);
  const synced=confirmOfflineReceipt(tail,looseReceipt);
  assert.deepEqual(synced.pending,[]);
  const counts=second.grant.lines.map(x=>x.remaining);
  const reconciled=refreshAllocation(synced,(await call("offlineStatus",{base,token})).grant);
  assert.ok(matchesReservation({shiftId,loose,bagIds},g,allocationStatus({grant:reconciled.grant})));
  assert.equal(reconciled.grant.state,"OPEN");
  assert.throws(()=>startReturn(reconciled,5,"ret"));
  const seal=(await q("select seal from sample_status where selected='OF-03' and state='PASSED'")).seal;
  const returnedBags=[{bagId:"OF-03",seal,intact:true}];
  assert.throws(()=>startReturn(reconciled,counts,"ret"),/intact bag/);
  const ret=startReturn(reconciled,counts,"ret",returnedBags);
  assert.deepEqual(startReturn(ret,counts,"different"),ret);
  const close={shiftId,sequence:3,remaining:5,counts,countConfirmed:true,returnedBags};
  await assert.rejects(post(token,"returnOffline",{...close,counts:[...counts].reverse()},g.id),{status:409});
  for(const observed of [undefined,"OF-03","WRONG-SEAL"]){
    await assert.rejects(post(token,"returnOffline",{...close,returnedBags:[{bagId:"OF-03",intact:true,seal:observed}]},g.id),{code:"WRONG_SECURITY_SEAL"});
  }
  for(const observations of [[],[...returnedBags,...returnedBags],[{...returnedBags[0],bagId:"OF-01"}]]){
    await assert.rejects(post(token,"returnOffline",{...close,returnedBags:observations},g.id),{code:"CHECK_EVERY_INTACT_BAG"});
  }
  await assert.rejects(post(token,"returnOffline",{...close,returnedBags:[{...returnedBags[0],intact:false}]},g.id),{status:422});
  assert.equal((await q("select held from stock where loc='A#OF-03' and sku='BK2'")).held,1);
  assert.equal((await q("select count(*) n from offline_return_checks where grant_id=$1",g.id)).n,"0");
  const key=randomUUID();
  await post(token,"returnOffline",close,g.id,key);
  const closed=await post(token,"returnOffline",close,g.id,key);
  assert.equal(closed.status,"CLOSED");
  assert.equal(confirmOfflineReturn(ret,closed).grant.state,"CLOSED");
  assert.equal((await q("select count(*) n from offline_return_checks where grant_id=$1 and sample is not null",g.id)).n,"1");
  await assert.rejects(q("delete from offline_return_checks where grant_id=$1",g.id),/Posted evidence/);
  await q("update products set price=50000 where sku='BK2'");
  assert.equal((await q("select consumed from bags where id='OF-01'")).consumed,receipt.invoiceId);
  assert.equal((await q("select consumed from bags where id='OF-03'")).consumed,null);
  assert.equal((await q("select sum(held) h from stock where loc like 'A%'")).h,"0");
  await assert.rejects(post(token,"allocateOffline",{shiftId,loose:[],bagIds:["OF-01"]}),{status:409});
});
test("a new seal supersedes the old one even after a cancelled dispatch check",async()=>{
  const wh=await login("bags");
  const old=(await q("select seal from sample_status where selected='OF-03' and state='PASSED'")).seal;
  const destination=(await q("select loc from users where role='WAREHOUSE' and active and loc<>'A' limit 1")).loc;
  const checked=await verifyDispatch(
    (op,body,row)=>post(admin,op,body,row?.id,undefined,row?.version),
    (op,body)=>post(wh,op,body),"OF-03",destination);
  await post(wh,"cancelOpening",{reason:"Recount complete, no dispatch"},checked.id,undefined,checked.version);
  const g=await post(token,"allocateOffline",{shiftId,loose:[],bagIds:["OF-03"]});
  const close=seal=>post(token,"returnOffline",{shiftId,sequence:1,remaining:3,counts:[1,1,1],countConfirmed:true,
    returnedBags:[{bagId:"OF-03",seal,intact:true}]},g.id);
  await assert.rejects(close(old),{code:"WRONG_SECURITY_SEAL"});
  assert.equal((await close(checked.seal.toLowerCase())).status,"CLOSED");
  assert.equal((await q("select sample from offline_return_checks where grant_id=$1",g.id)).sample,checked.id);
});
test("batch sample witness is never credited to an unsampled neighbour",async()=>{
  const packed=await post(await login("bags"),"bulkPack",{reason:"Two-bag counter batch",checked:true,
    plans:[{recipeId:"A-5-Hindi",quantity:2}]});
  const ids=packed.items.map(b=>b.id);
  await verifyPacked((op,body,row)=>post(admin,op,body,row?.id,undefined,row?.version),...ids);
  const selected=await q("select selected,seal from sample_status where selected=any($1) and state='PASSED'",ids);
  const neighbour=ids.find(id=>id!==selected.selected);
  const g=await post(token,"allocateOffline",{shiftId,loose:[],bagIds:ids});
  const close=returnedBags=>post(token,"returnOffline",{shiftId,sequence:1,remaining:6,
    counts:[1,1,1,1,1,1],countConfirmed:true,returnedBags},g.id);
  const first={bagId:selected.selected,seal:selected.seal,intact:true};
  const second={bagId:neighbour,intact:true};
  await assert.rejects(close([first,{...second,seal:selected.seal}]),{code:"WRONG_SECURITY_SEAL"});
  await assert.rejects(close([first]),{code:"CHECK_EVERY_INTACT_BAG"});
  assert.equal((await close([first,second])).status,"CLOSED");
  assert.equal((await q("select sample from offline_return_checks where grant_id=$1 and bag=$2",g.id,neighbour)).sample,null);
  assert.equal((await q("select count(*) n from offline_return_drift")).n,"0");
});
test("revocation invalidates all sessions and quarantines physical stock",async()=>{
  await post(await login("bags"),"seal",{recipeId:"A-5-Hindi",bagId:"OF-04"});
  await verifyPacked((op,body,row)=>post(admin,op,body,row?.id,undefined,row?.version),"OF-04");
  const g=await post(token,"allocateOffline",{shiftId,loose:[{skuId:"BK6",quantity:1}],bagIds:["OF-03","OF-04"]});
  const local=prepareCash({grant:g,pending:[]},[0,1,0,0,0,0,0],50000,Date.parse(g.issuedAt),randomUUID());
  recoveredQueue=local.pending;
  await q("update recipes set detail=jsonb_set(detail,'{classLabel}','\"6\"') where id='A-5-Hindi'");
  await post(admin,"manageStaff",{action:"REVOKE",reason:"Lost handset"},invite.id);
  await assert.rejects(call("me",{base,token}),{status:401});
  await assert.rejects(post(token,"syncOffline",local.latest,g.id,local.latest.saleIntentId),{status:401});
  const blocked=(await call("offlineReview",{base,token:admin})).items.find(x=>x.id===g.id);
  assert.equal(blocked.state,"QUARANTINED");
  assert.equal(blocked.lines[1].bagId,"OF-03");
  assert.equal((await q("select held from stock where loc='A#OF-03' and sku='BK2'")).held,1);
  assert.deepEqual(refreshAllocation(local,blocked).pending,[local.latest]);
  assert.equal((await q("select state from offline_grants where id=$1",g.id)).state,"QUARANTINED");
  assert.equal((await q("select held from stock where loc='A' and sku='BK6'")).held,1);
});

test("independent review preserves quarantine on discrepancies and reconciles the recovered queue once",async()=>{
  const controller=await login("controller");
  const g=(await call("offlineReview",{base,token:admin})).items.find(x=>x.userId===userId);
  const entries=recoveredQueue.map(x=>({...x,shiftId:x.shiftId.toUpperCase()}));
  const seal=(await q("select seal from sample_status where selected='OF-04' and state='PASSED'")).seal;
  const returnedBags=[{bagId:"OF-04",seal,intact:true}];
  const data={entries,sequence:1,counts:[1,0,1,1,1,1,1],returnedBags,cashPaise:315000,pieces:[{valuePaise:50000,quantity:6},{valuePaise:10000,quantity:1},{valuePaise:5000,quantity:1}],deviceSecured:true,verified:true,reason:"Seal log and drawer sheet inspected"};
  await assert.rejects(post(admin,"requestRecovery",{...data,returnedBags:[]},g.id),{code:"CHECK_EVERY_INTACT_BAG"});
  await assert.rejects(post(admin,"requestRecovery",{...data,returnedBags:[{...returnedBags[0],seal:"OF-04"}]},g.id),{code:"WRONG_SECURITY_SEAL"});
  assert.equal((await post(null,"deviceCheck",{grantId:g.id,deviceSecret})).active,false);
  for(const change of [{deviceSecured:false},{entries:[]},{cashPaise:0},{counts:[0,1,1,1]},{sequence:2}]){
    await assert.rejects(post(admin,"requestRecovery",{...data,...change},g.id),{status:409});
  }
  // Emulate a historical lease issued between handset milliseconds. A
  // proposal that cannot be replayed must not enter the approval queue.
  await q("update offline_grants set issued=issued+interval '1 microsecond' where id=$1",g.id);
  try {
    await assert.rejects(post(admin,"requestRecovery",data,g.id),{code:"INVALID_RECOVERY_RECEIPT"});
    assert.equal((await q("select count(*) n from active_recoveries where grant_id=$1",g.id)).n,"0");
  } finally {
    await q("update offline_grants set issued=issued-interval '1 microsecond' where id=$1",g.id);
  }
  const draft=await post(admin,"requestRecovery",data,g.id);
  const approve={approve:true,reason:"Independently matched counter sheet"};
  await assert.rejects(post(admin,"decideRecovery",approve,draft.id),{status:403});
  await assert.rejects(post(controller,"requestRecovery",data,g.id),{status:409});
  assert.equal((await post(controller,"decideRecovery",{...approve,approve:false},draft.id)).status,"DECLINED");
  assert.equal((await q("select state from offline_grants where id=$1",g.id)).state,"QUARANTINED");
  assert.equal((await q("select count(*) n from invoices")).n,"4");
  const next=await post(admin,"requestRecovery",data,g.id);
  const pending=(await call("offlineReview",{base,token:controller})).items.find(x=>x.id===g.id);
  assert.equal(pending.recovery.proposer,"admin");
  assert.equal(pending.recovery.evidence.checks[0].bagId,"OF-04");
  assert(!JSON.stringify(pending.recovery.evidence).includes(seal));
  const finish=()=>post(controller,"decideRecovery",approve,next.id.toUpperCase(),next.id);
  const both=await Promise.all([finish(),finish()]);
  assert(both.every(x=>x.status==="RECONCILED"));
  assert.equal((await q("select count(*) n from invoices")).n,"5");
  assert.equal((await q("select count(*) n from offline_return_checks where grant_id=$1 and recovery=$2",g.id,next.id)).n,"1");
  assert.equal((await q("select count(*) n from offline_return_drift")).n,"0");
  assert.equal((await q("select sum(held) n from stock where loc like 'A%'")).n,"0");
  assert.equal((await q("select counted from shifts where id=$1",shiftId)).counted,"315000");
  assert.equal((await q("select active from users where uid=$1",userId)).active,false);
  assert.equal((await q("select state from offline_grants where id=$1",g.id)).state,"CLOSED");
  const drawer=await q("select version,status from shift_control where id=$1",shiftId);
  assert.equal(drawer.status,"READY");
  const sign=()=>post(controller,"signShift",{proof:"CASH-RECOVERY",reason:"Checked recovered drawer",verified:true,variancePaise:0},shiftId,undefined,drawer.version);
  await assert.rejects(sign(),{code:"OFFLINE_REVIEW_REQUIRED"});
  const open=(await call("offlineReview",{base,token:admin})).conflicts.filter(c=>c.shiftId===shiftId && !c.resolved);
  assert.ok(open.length>0);
  for(const conflict of open){
    await post(admin,"resolveOffline",{reason:"Compared restored receipt ledger and verified physical stock"},conflict.id);
  }
  await sign();
  assert.equal((await q("select status from shift_control where id=$1",shiftId)).status,"SIGNED");
  await assert.rejects(q("delete from recovery_requests where id=$1",next.id),/Posted evidence/);
});

async function checkClaim(g){
 const claimId=randomUUID(),entry={claimId,shiftId,observed:new Date().toISOString(),reference:"000123456789",amountPaise:10000,noHandover:true};
 const before=await q("select next_seq,remaining from offline_grants where id=$1",g.id);
 const submit=b=>post(token,"recordClaim",b,g.id,b.claimId);
 await assert.rejects(submit({...entry,noHandover:false}),{status:422});
 await assert.rejects(submit({...entry,reference:"not-a-number"}),{status:422});
 for(const observed of [g.expiresAt,new Date(Date.parse(g.issuedAt)-1).toISOString()]){
   await assert.rejects(submit({...entry,observed,claimId:randomUUID()}),{code:"CLOCK_OR_LEASE_INVALID"});
 }
 const row=await submit(entry);
 assert.equal(row.state,"UNVERIFIED");
 assert.equal((await submit(entry)).id,row.id);
 await assert.rejects(submit({...entry,amountPaise:500}),{status:409});
 await assert.rejects(call("claimDesk",{base,token}),{status:403});
 const first=await login("admin"),second=await login("controller");
 const read=async id=>(await call("claimDesk",{base,token:first})).items.find(x=>x.id===id);
 const reason="Verified with independent statement evidence";
 const propose=(id,version,action,proof,related)=>post(first,"proposeClaim",{action,proof,reason,related},id,randomUUID(),version);
 const check=(actor,x,approve)=>post(actor,"decideClaim",{approve,reason},x.id,randomUUID(),x.version);
 const draft=await propose(row.id,1,"NO_DEBIT","REF-A");
 await assert.rejects(check(first,draft,true),{status:403});
 const rejected=await check(second,draft,false);
 assert.equal((await read(row.id)).history.length,1);
 const corrected=await propose(row.id,rejected.version,"RETURNED","REF-B");
 await assert.rejects(check(second,draft,true),{status:412});
 await check(second,corrected,true);
 const other=await submit({...entry,claimId:randomUUID()});
 assert.equal((await read(other.id)).reports,2);
 const duplicate=await propose(other.id,1,"NO_DEBIT","REF-C");
 await assert.rejects(check(second,duplicate,true),{code:"CLAIM_EVIDENCE_USED"});
 const review=await check(second,duplicate,false);
 await check(second,await propose(other.id,review.version,"DUPLICATE","REF-D",row.id),true);
 assert.deepEqual(await q("select next_seq,remaining from offline_grants where id=$1",g.id),before);
 assert.equal((await q("select count(*) n from receipts where intent=$1",claimId)).n,"0");
}
