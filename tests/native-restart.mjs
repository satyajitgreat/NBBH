import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {mkdtempSync,readFileSync,readdirSync,unlinkSync,rmdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {spawnSync} from "node:child_process";
import {counterSchema,removeRefusal,recordReturn,saveReceipt,writeLedger} from "../packages/counter-store.ts";
import {acknowledge} from "../packages/offline.ts";
import {fixture} from "./counter-restart.mjs";

test("native SQLCipher upgrade, process death, protected resume and atomic acknowledgement",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"counter-test-"));
 const key=randomBytes(32).toString("hex");
 const {book,enable,resume}=fixture();
 book.eventCursor="encrypted-replay-anchor";
 const owner="site:cashier:paired",number="grant-id-1";
 const put=b=>[writeLedger,[owner,JSON.stringify(b)]];
 const receipt={commandId:"pending-sale-marker",offlineNumber:number,paymentStatus:"PAID",totalPaise:20000};
 const ack=[saveReceipt,[owner,number,JSON.stringify(receipt)]];
 function run(mode,statements=[],schema=counterSchema){
   const result=spawnSync("python3",["-I",resolve("tests/cipher-process.py")],{cwd:dir,encoding:"utf8",timeout:30000,
    input:JSON.stringify({key:mode==="wrong"?randomBytes(32).toString("hex"):key,mode,statements,schema}),
    env:{TEST_SQLCIPHER_LIB:process.env.TEST_SQLCIPHER_LIB,PATH:process.env.PATH}});
   assert.ifError(result.error);
   assert.equal(result.status,({crash:42,wrong:43,"killed-after-commit":44})[mode]??0,result.stderr);
   if(!result.status)return JSON.parse(result.stdout);
 }
 try{
   await enable();
   run("killed-after-commit",[[ "insert into pending(owner,request) values(?,?)",["different-user","unsent-online"]],put(book)],counterSchema.slice(0,2));
   const raw=readFileSync(join(dir,"counter.db"));
   assert(raw.length>0&&!raw.includes("SQLite format 3")&&!raw.includes("pending-sale-marker")&&!raw.includes("unsent-online")&&!raw.includes(book.eventCursor));
   run("wrong");
   const first=run("read");
   console.log("Native Linux SQLCipher",first.cipher);
   assert.deepEqual(first.online,[["different-user","unsent-online"]]);
   assert.equal(first.books[0][0],owner);
   assert.equal(JSON.parse(first.books[0][1]).eventCursor,book.eventCursor);
   const {saved}=await resume("cashier","site",JSON.parse(first.books[0][1]));
   const next=acknowledge(saved,receipt);
   run("crash",[ack,put(next)]);
   // Check durable data and any rollback journal before the recovery read.
   for (const name of readdirSync(dir)) {
     const bytes=readFileSync(join(dir,name));
     for(const marker of [owner,number,receipt.commandId,book.eventCursor,"unsent-online"])
       assert(!bytes.includes(marker), "Plaintext in "+name);
   }
   const retry=run("read");
   assert.deepEqual(retry.books,first.books);
   assert.equal(retry.receipts.length,0);
   run("killed-after-commit",[ack,put(next)]);
   const final=run("read",[ack]);
   assert.deepEqual(JSON.parse(final.books[0][1]),next);
   assert.deepEqual(final.receipts,[[owner,number,JSON.stringify(receipt)]]);
   assert.deepEqual(final.online,first.online);
   const declined=JSON.stringify({key:"retry-key",refusal:"QUOTE_EXPIRED"});
   run("killed-after-commit",[["insert into pending values(?,?)",[owner,declined]]]);
   const returned=[[removeRefusal,[owner,declined]],[recordReturn,[owner,"retry-key","QUOTE_EXPIRED",5000]]];
   run("crash",returned);
   const interrupted=run("read");
   assert.ok(interrupted.online.some(([id,r])=>id===owner&&r===declined));
   assert.deepEqual(interrupted.returns,[]);
   run("killed-after-commit",returned);
   const resolved=run("read");
   assert.deepEqual(resolved.online,first.online);
   assert.deepEqual(resolved.returns,[[owner,"retry-key","QUOTE_EXPIRED","5000"]]);
 }finally{
   for(const name of readdirSync(dir))if(/^counter\.db(?:-journal|-wal|-shm)?$/.test(name))unlinkSync(join(dir,name));
   rmdirSync(dir);
 }
});
