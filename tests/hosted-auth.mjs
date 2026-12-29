import {test} from "node:test";
import assert from "node:assert/strict";
import {request as http} from "node:http";
import {request as https} from "node:https";
const edge=process.env.TEST_EDGE==="yes",request=edge?https:http;
import {randomBytes,randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {lookup} from "node:dns/promises";
import pg from "pg";
import {target} from "../database/target.mjs";
import {deliver} from "../scripts/invitation-delivery.mjs";
import {otp} from "../dist/apps/api/identity.js";

test("hosted TLS database, invitation, origin isolation, secure session and logout",async()=>{
  const host=process.env.STAFF_HOST;
  assert.equal(process.env.DB_HOST,"fixture.ap-south-1.rds.amazonaws.com");
  assert.equal((await lookup(process.env.DB_HOST)).address,"127.0.0.1");
  const db=new pg.Client(target().config);
  await db.connect();
  try {
    assert.deepEqual((await db.query("select ssl,current_user from pg_stat_ssl where pid=pg_backend_pid()")).rows[0],{ssl:true,current_user:"nbbh_"+process.env.APP_ENV+"_app"});
    assert.equal((await db.query("select uid from users")).rowCount,0);
    let invitation;
    await deliver(db,readFileSync(".local/auth/id","utf8").trim(),{host,sender:"mail@example.invalid"},async msg=>{
      invitation=msg.Message.Body.Text.Data.split("#invite=")[1];
      return {MessageId:"test-delivery"};
    });
    const api=(path,body,headers={})=>new Promise((resolve,reject)=>{
      const req=request({hostname:edge?(headers.Host??host):"127.0.0.1",port:edge?443:4100,path:"/api/v1/"+path,method:body?"POST":"GET",
        headers:{Host:host,Origin:"https://"+host,"Content-Type":"application/json","X-Request-ID":randomUUID(),"Idempotency-Key":randomUUID(),...headers}},res=>{
        let data="";
        res.on("data",v=>data+=v);
        res.on("end",()=>resolve({status:res.statusCode,headers:res.headers,data:JSON.parse(data)}));
      });
      req.setTimeout(10000,()=>req.destroy(Error("Hosted fixture timeout")));
      req.on("error",reject);req.end(body?JSON.stringify(body):undefined);
    });
    const seed="GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",password=randomBytes(20).toString("hex");
    const code=n=>otp(seed,Math.floor(Date.now()/30000)+n);
    const remaining=30000-Date.now()%30000;
    if(remaining<5000)await new Promise(resolve=>setTimeout(resolve,remaining+50));
    const activation={invitation,password,seed,otp:code(-1)};
    assert.equal((await api("staff/activate",activation,{Host:process.env.GUEST_HOST})).status,403);
    assert.equal((await api("staff/activate",activation)).data.activated,true);
    const credentials={userId:"hostedadmin",password};
    assert.equal((await api("sessions",credentials)).status,401);
    const login=await api("sessions",{...credentials,otp:code(0)});
    assert.equal(login.status,200);assert.equal(login.data.token,undefined);
    const cookie=login.headers["set-cookie"][0];
    for(const flag of ["Secure","HttpOnly","SameSite=Strict","Path=/api/v1"])assert(cookie.includes(flag));
    const headers={Cookie:cookie.split(";")[0]};
    assert.equal((await api("me",null,headers)).data.role,"ADMIN");
    assert.equal((await api("logout",{},{...headers,Origin:"https://"+process.env.GUEST_HOST})).status,403);
    assert.equal((await api("logout",{},headers)).data.signedOut,true);
    assert.equal((await api("me",null,headers)).status,401);
  }finally{await db.end()}
});
