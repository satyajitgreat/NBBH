import {test} from "node:test";
import assert from "node:assert/strict";
import {rememberCounter,unlockCounter,forgetCounter,checkpoint} from "../packages/counter-store.ts";
import {prepareCash} from "../packages/offline.ts";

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
