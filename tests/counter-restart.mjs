import {test} from "node:test";
import assert from "node:assert/strict";
import {counterKeys,rememberCounter,unlockCounter,forgetCounter,checkpoint} from "../packages/counter-store.ts";
import {prepareCash,refreshAllocation,acknowledge} from "../packages/offline.ts";

export function fixture(){
 const now=Date.now();
 const g={id:"grant-id",deviceId:"paired",shiftId:"counter",locationId:"A",skuId:"BK6",pricePaise:10000,
  issuedAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+3600000).toISOString(),
  quantity:4,remaining:4,nextSequence:1,state:"OPEN"};
 const book=prepareCash({grant:g,pending:[]},2,22000,now,"pending-sale-marker");
 const values=new Map();
 const biometrics={available:true,cancel:false,reads:0};
 const protectedKey=(key,options)=>{
   if(key==="offline_restart"){
     assert.equal(options.requireAuthentication,true);
     assert.equal(options.keychainService,"nbbh_restart_v1");
     if(biometrics.cancel)throw Error("Cancelled");
   }
 };
 const store={
   canUseBiometricAuthentication:()=>biometrics.available,
   async getItemAsync(key,opt){protectedKey(key,opt);return values.get(key)??null},
   async setItemAsync(key,value,opt){protectedKey(key,opt);values.set(key,value)},
   async deleteItemAsync(key,opt){protectedKey(key,opt);values.delete(key)}
 };
 const enable=()=>rememberCounter(store,"site","cashier",book);
 const resume=(user="cashier",origin="site",record=book)=>unlockCounter(store,origin,user,async owner=>{
   biometrics.reads++;
   assert.equal(owner,"site:cashier:paired");
   return record;
 });
 return {book,values,biometrics,store,enable,resume};
}

test("protected restart requires biometrics before ledger reads and never reconstructs a bearer session",async()=>{
 const {enable,resume,values,biometrics,book}=fixture();
 await enable();
 biometrics.available=false;
 await assert.rejects(resume(),/unavailable/);
 biometrics.available=true;biometrics.cancel=true;
 await assert.rejects(resume(),/Cancelled/);
 biometrics.cancel=false;
 await assert.rejects(resume("other"));
 await assert.rejects(resume("cashier","other"));
 assert.equal(biometrics.reads,0);
 const {saved,session}=await resume();
 assert.equal(session.local,true);
 assert(!("token" in session));
 assert.deepEqual(saved.pending,book.pending);
 assert(!values.get("offline_restart").includes("pending-sale-marker"));
 values.delete("offline_restart");
 await assert.rejects(resume());
 assert.equal(biometrics.reads,1);
});
test("interrupted enrolment, new cursor with old ledger, uncertain checkout and logout block restart",async()=>{
 const {enable,resume,biometrics,store,book}=fixture();
 await enable();
 biometrics.cancel=true;
 await assert.rejects(enable(),/Cancelled/);
 biometrics.cancel=false;
 await assert.rejects(resume());
 await enable();
 await assert.rejects(resume("cashier","site",null));
 const next=prepareCash(book,1,10000,Date.now(),"sale-2");
 await checkpoint(store,next);
 await assert.rejects(resume(),/mismatch/);
 assert.equal((await resume("cashier","site",next)).saved.pending.length,2);
 await forgetCounter(store);
 await assert.rejects(resume());
});

test("restart checks acknowledged prefixes, lease times, totals and tender before accepting more cash",async()=>{
 const {book,store,resume,enable}=fixture();
 await enable();
 const second=prepareCash(book,1,10000,Date.now(),"sale-2");
 await checkpoint(store,second);
 assert.throws(()=>prepareCash(second,1,10000,Date.now(),"SALE-2"));
 for(const edit of [
   {soldAt:"2001-01-01T00:00:00Z"},{soldAt:new Date(Date.now()+60000).toISOString()},
   {handoverConfirmed:false},{quantity:1},{totalPaise:100},{tenderPaise:19999},
   {saleIntentId:"SALE-2"},{quantities:[2]}
 ]){
   const damaged={...second,pending:[{...book.latest,...edit},second.latest]};
   await assert.rejects(resume("cashier","site",damaged),/mismatch/);
   const held=refreshAllocation(damaged,second.grant);
   assert.equal(held.grant.state,"QUARANTINED");
   assert.deepEqual(held.pending,damaged.pending);
 }
 assert.equal(refreshAllocation(second,{...second.grant,issuedAt:second.grant.expiresAt}).grant.state,"QUARANTINED");
 assert.equal(refreshAllocation(second,second.grant).grant.state,"OPEN");
});

test("a partial bag and its later loose sale replay after a lost acknowledgement",async()=>{
 const {book,store,resume}=fixture();
 const lines=["B","C"].map(skuId=>({skuId,bagId:"bag",title:skuId,pricePaise:500,quantity:2,remaining:2,opened:false,rateBps:500}));
 const initial={grant:{...book.grant,lines,pricePaise:0,nextSequence:1,remaining:4},pending:[]};
 const first=prepareCash(initial,[1,0],500,Date.now(),"one");
 const second=prepareCash(first,[1,1],1000,Date.now(),"two");
 await rememberCounter(store,"site","cashier",second);
 const tail=acknowledge(second,{commandId:"one",offlineNumber:"grant-id-1",totalPaise:500,paymentStatus:"PAID"});
 for(const valid of [second,tail]){
   assert.equal((await resume("cashier","site",valid)).saved.grant.remaining,1);
   assert.equal(refreshAllocation(valid,first.grant).grant.state,"OPEN");
 }
 for(const lines of [
   second.grant.lines.map((x,i)=>({...x,remaining:i===0?2:-1})),
   second.grant.lines.map(x=>({...x,opened:false})),
   second.grant.lines.map(x=>({...x,pricePaise:400}))
 ]){
   await assert.rejects(resume("cashier","site",{...second,grant:{...second.grant,lines}}),/mismatch/);
 }
});

test("initial setup resumes without replacing keys and never resets a preexisting ledger",async()=>{
 const {store,values}=fixture();
 const empty={exists:false,size:0,sidecar:false},existing={exists:true,size:4096,sidecar:false};
 let n=0;
 const generate=async()=>String(++n).repeat(64);
 await assert.rejects(counterKeys(store,empty,true,generate),/recovery/);
 await assert.rejects(counterKeys(store,existing,false,generate),/recovery/);
 await assert.rejects(counterKeys(store,{...empty,sidecar:true},false,generate),/recovery/);
 assert.equal(n,0);
 const first=await counterKeys(store,empty,false,generate);
 assert.equal(n,2);
 assert.deepEqual(await counterKeys(store,empty,false,generate),first);
 assert.deepEqual(await counterKeys(store,{...existing,size:0},false,generate),first);
 values.set("counter_storage","ready");
 for(const files of [empty,{...existing,size:0},{...empty,sidecar:true}]){
   await assert.rejects(counterKeys(store,files,false,generate),/recovery/);
 }
 for(const name of ["device_secret","db_key"]){
   const before=values.get(name);
   for(const invalid of [null,"","bogus"]){
     values.set(name,invalid);
     for(const restarting of [true,false])await assert.rejects(counterKeys(store,existing,restarting,generate),/recovery/);
   }
   values.set(name,before);
 }
 values.delete("counter_storage");
 assert.deepEqual(await counterKeys(store,existing,true,generate),first);
 await assert.rejects(counterKeys(store,empty,false,generate),/recovery/);
 assert.equal(n,2);
});

test("failed cursor removal still attempts to revoke biometric restart",async()=>{
 const {store,enable,resume,values}=fixture();
 await enable();
 const remove=store.deleteItemAsync;
 store.deleteItemAsync=async(key,options)=>{
   if(key==="offline_cursor")throw Error("write failed");
   await remove(key,options);
 };
 await assert.rejects(forgetCounter(store),/write failed/);
 assert(!values.has("offline_restart"));
 await assert.rejects(resume());
});
