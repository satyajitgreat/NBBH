import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
if(process.env.APP_ENV!=='local') throw Error('Local test accounts only');
const local=process.env.COMPOSE_LOCAL!=='yes';
const staff=local?'http://127.0.0.1:4101':'http://admin:4101';
const guest=local?'http://127.0.0.1:4102':'http://customer:4102';
const opts=()=>({signal:AbortSignal.timeout(5000),redirect:'error',headers:{'X-Request-ID':randomUUID()}});
for (const site of [staff,guest]){
 let ready=false;
 for(let i=0;i<45&&!ready;i++){
   try{const r=await fetch(site,opts());ready=r.ok&&(await r.text()).includes('__NEXT_DATA__')}catch{}
   if(!ready)await wait(1000);
 }
 if(!ready)throw Error('Website did not become ready: '+site);
}
const events=await fetch(guest+'/api/v1/public/events',opts());
if(!events.ok||!Array.isArray((await events.json()).items))throw Error('Guest API route failed');
const users=JSON.parse(readFileSync('.local/local/users.json','utf8'));
const password=users.cashier;
const drill=!local && process.env.NBBH_DRILL==='disposable';
const dock=staff+'/api/v1/dock/warehouse/desk';
const post=async(path,body,token)=> {
 const options=opts();
 return fetch(staff+'/api/v1/'+path,{...options,method:'POST',headers:{...options.headers,'Content-Type':'application/json','Idempotency-Key':randomUUID(),...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
};
const login=await post('sessions',{userId:'cashier',password});
if(!login.ok)throw Error('Staff sign-in failed');
const {token}=await login.json();
if(!token)throw Error('No local session');
try{
 const o=opts();o.headers.Authorization='Bearer '+token;
 const r=await fetch(staff+'/api/v1/me',o);
 if(!r.ok||(await r.json()).role!=='CASHIER')throw Error('Staff scope failed');
 const restricted=await fetch(staff+'/api/v1/reports/shift-control',o);
 if(restricted.status!==403)throw Error('Cashier should not have report access');
 if(drill && (await fetch(dock,o)).status!==403)throw Error('Cashier should not have carton access');
}finally{if(!(await post('logout',{},token)).ok)throw Error('Logout failed')}
console.log('PASS staff and guest websites, event discovery, sign-in, cashier restrictions and logout');
if(drill){
 const session=await post('sessions',{userId:'buyer',password:users.buyer});
 if(!session.ok)throw Error('Warehouse sign-in failed');
 const {token}=await session.json();
 if(!token)throw Error('No warehouse session');
 try{
  const o=opts();o.headers.Authorization='Bearer '+token;
  const response=await fetch(dock,o);
  if(!response.ok)throw Error('Carton sorting unavailable');
  const desk=await response.json();
  if(desk.location!=='warehouse'||!Array.isArray(desk.cartons)||!Array.isArray(desk.bins))
    throw Error('Unexpected carton desk');
 }finally{if(!(await post('logout',{},token)).ok)throw Error('Warehouse logout failed')}
}
// Both Compose launchers reconcile immediately after the smoke test.
// Wait for logout events without acknowledging any work on the worker's behalf.
if(!local){
 const {default:pg}=await import('pg');
 const {target}=await import('../database/target.mjs');
 const db=new pg.Client({...target().config,connectionTimeoutMillis:5000,statement_timeout:3000});
 await db.connect();
 try{
  for(let attempt=0; ;attempt++){
   const pending=await db.query('select 1 from outbox where done is null limit 1');
   if(!pending.rowCount)break;
   if(attempt>=40)throw Error('Worker did not finish processing desktop checks');
   await wait(500);
  }
 }finally{await db.end()}
 console.log(drill?'PASS warehouse carton access, cashier restriction and worker processing':'PASS desktop worker processing');
}
