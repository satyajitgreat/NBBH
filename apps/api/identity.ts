import { staffQuery, staffPageSize } from "../../packages/contracts/staffQuery.js";
import { createHmac, createCipheriv, createDecipheriv, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { type DB, check, digest, hosted, uuid } from "./core.js";
import { lockSchoolCodes } from "./schoolSetup.js";

const keyHex = !hosted ? process.env.NBBH_TEST_MFA_KEY :
  process.env.DB_PROVIDER === "ecs" ? process.env.NBBH_ECS_MFA_KEY :
  readFileSync("/run/secrets/mfa_key","utf8").trim();
if (hosted && !/^[a-f0-9]{64}$/.test(keyHex || "")) throw Error("MFA encryption key missing");
function key() {
  check(keyHex && /^[a-f0-9]{64}$/.test(keyHex),"ENROLLMENT_DISABLED",503);
  return Buffer.from(keyHex!, "hex");
}
function seal(uid:string, seed:string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(uid));
  const data = Buffer.concat([cipher.update(seed), cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),data]).toString("base64");
}
function open(uid:string, factor:string) {
  const data = Buffer.from(factor,"base64");
  const decipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0,12));
  decipher.setAAD(Buffer.from(uid));
  decipher.setAuthTag(data.subarray(12,28));
  return Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString();
}
export function otp(seed:string, counter:number) {
  const bits = Array.from(seed, ch=>"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(ch).toString(2).padStart(5,"0")).join("");
  const bytes = Buffer.from(bits.match(/.{8}/g)!.map(b=>parseInt(b,2)));
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1",bytes).update(time).digest();
  return String((mac.readUInt32BE(mac[19]&15)&0x7fffffff)%1000000).padStart(6,"0");
}
function verify(seed:string, value:string, last:number) {
  const current = Math.floor(Date.now()/30000);
  const step = [current,current-1,current+1].find(n=>n>last && timingSafeEqual(Buffer.from(otp(seed,n)),Buffer.from(value || "------")));
  check(step !== undefined,"SIGN_IN_FAILED",401);
  return step!;
}
let inFlight = 0;
async function derive(password:string,salt:string) {
  check(inFlight < 3,"RATE_LIMIT",429);
  inFlight++;
  try {
    return await new Promise<Buffer>((resolve,reject)=>scrypt(password,salt,32,
      {N:131072,r:8,p:1,maxmem:160*1024*1024},(err,v)=>err?reject(err):resolve(v)));
  } finally { inFlight--; }
}
export async function throttle(db:DB, bucket:string, maximum=10, seconds=300) {
  const row=await db.one(`insert into auth_limits values($1,now(),1)
    on conflict(bucket) do update set
    attempts=case when auth_limits.started <= now()-make_interval(secs=>$2) then 1 else least(auth_limits.attempts+1,$3+1) end,
    started=case when auth_limits.started <= now()-make_interval(secs=>$2) then now() else auth_limits.started end
    returning attempts`,digest(bucket),seconds,maximum);
  check(row.attempts<=maximum,"RATE_LIMIT",429);
}
export async function activate(db:DB,b:any) {
  const i=await db.one("select * from staff_invites where token_hash=$1 and status='SENT' and expires>clock_timestamp() for update",digest(b.invitation));
  check(i,"INVITATION_INVALID",401);
  const step=verify(b.seed,b.otp,-1);
  const salt=randomBytes(24).toString("hex");
  const hash=(await derive(b.password,salt)).toString("hex");
  const device=uuid();
  await db.all("insert into users(uid,role,loc,device,password) values($1,$2,$3,$4,$5)",i.uid,i.role,i.loc,device,hash);
  await db.all("insert into staff_identity(uid,email,invitation,salt,factor,last_counter) values($1,$2,$3,$4,$5,$6)",i.uid,i.email,i.id,salt,seal(i.uid,b.seed),step);
  await db.all("update staff_invites set status='USED',used_at=now(),token_hash=null where id=$1",i.id);
  return {uid:i.uid,role:i.role,loc:i.loc,device};
}
export async function authenticate(db:DB,b:any) {
  const row=await db.one(`select u.*,i.factor,i.salt,i.last_counter,i.binding from users u
    join staff_identity i using(uid) where uid=$1 and active and i.revoked_at is null for update of i`,b.userId);
  if (!row && !hosted) return null;
  const password=await derive(b.password,row?.salt || digest(b.userId));
  check(row && timingSafeEqual(password,Buffer.from(row.password,"hex")),"SIGN_IN_FAILED",401);
  const step=verify(open(row.uid,row.factor),b.otp,Number(row.last_counter));
  const binding=b.deviceSecret ? digest(b.deviceSecret) : null;
  if (binding) check(row.role==="CASHIER" && (!row.binding || binding===row.binding),"DEVICE_DENIED",403);
  await db.all("update staff_identity set last_counter=$2,binding=coalesce(binding,$3) where uid=$1",row.uid,step,binding);
  return {...row,binding,verified:true};
}
export async function verifySession(db:DB,user:string,hash:string,value:string){
  const row=await db.one("select * from staff_identity where uid=$1 and revoked_at is null for update",user);
  check(row,"INVITATION_REQUIRED",403);
  const counter=verify(open(user,row.factor),value,Number(row.last_counter));
  await db.all("update staff_identity set last_counter=$2 where uid=$1",user,counter);
  check(await db.one("update staff_sessions set authenticated=clock_timestamp() where hash=$1 returning hash",hash),"SESSION_EXPIRED",401);
  return {verified:true};
}
// A delivery failure releases both unique invitation slots. Another invitation
// may have claimed the employee or the mailbox before a retry. Also check USED
// here so concurrent activation never opens a gap between those two checks.
async function checkAssignment(db:DB, uid:string, email:string, except:string|null=null) {
  check(!(await db.one(`select 1 from users where uid=$1
    union all select 1 from staff_invites where uid=$1 and id is distinct from $2::uuid
    and status in ('QUEUED','SENDING','SENT','USED')`,uid,except)), "ACCOUNT_EXISTS");
  check(!(await db.one(`select 1 from staff_identity where lower(email)=lower($1)
    union all select 1 from staff_invites where lower(email)=lower($1) and id is distinct from $2::uuid
    and status in ('QUEUED','SENDING','SENT','USED')`,email,except)), "EMAIL_EXISTS");
}

export async function staff(db:DB,op:string,a:any,b:any,id:string,query:unknown={}) {
  check(a.role==="ADMIN","FORBIDDEN",403);
  if(op==="staffAccess") {
    const {scope,q,page:rawPage} = staffQuery.parse(query);
    const page = Number(rawPage);
    const items = await db.all(`
      with directory as (
        select i.id, i.uid as "userId", i.role, i.loc as "locationId", i.created,
          case when s.revoked_at is not null or (i.status='USED' and u.active=false) then 'DISABLED'
               when i.status='SENT' and i.expires<=now() then 'EXPIRED'
               else i.status end status,
          s.binding is not null as paired
        from staff_invites i
        left join staff_identity s on s.invitation=i.id
        left join users u on u.uid=i.uid
        where $1='' or strpos(lower(i.uid),lower($1))>0 or strpos(lower(i.loc),lower($1))>0
          or strpos(lower(i.role),lower($1))>0 or strpos(i.id::text,lower($1))>0
      )
      select id,"userId",role,"locationId",status,paired from directory
      where $2='all' or ($2='active' and status='USED')
        or ($2='closed' and status in ('DISABLED','REVOKED'))
        or ($2='pending' and status not in ('USED','DISABLED','REVOKED'))
      order by created desc,id desc limit $3 offset $4`,
      q,scope,staffPageSize+1,(page-1)*staffPageSize);
    return {items:items.slice(0,staffPageSize),page,hasMore:items.length>staffPageSize};
  }
  if(op==="inviteStaff") {
    await lockSchoolCodes(db);
    check(!(await db.one(`select from school_proposals p where p.code=upper($1)
      and not exists(select from school_decisions d where d.request=p.id)`,b.locationId)), "SCHOOL_REVIEW_PENDING");
    check(!(await db.one("select from registered_schools where code=upper($1) and code<>$1",b.locationId)),
      "USE_EXACT_SCHOOL_CODE",422);
    const email=b.email.toLowerCase();
    await checkAssignment(db,b.userId,email);
    const invite=uuid();
    await db.all("insert into staff_invites(id,uid,email,role,loc,issuer,status) values($1,$2,$3,$4,$5,$6,'QUEUED')",invite,b.userId,email,b.role,b.locationId,a.uid);
    return {id:invite,status:"QUEUED"};
  }
  if (b.action==="RESEND") await lockSchoolCodes(db);
  const i=await db.one("select * from staff_invites where id=$1 for update",id);
  check(i && i.uid!==a.uid,"FORBIDDEN",403);
  if(i.status==="USED") {
    check(b.action==="REVOKE","ALREADY_USED");
    const user = await db.one(`select u.active,s.revoked_at from staff_identity s join users u using(uid)
      where s.uid=$1 and s.invitation=$2 for update of s,u`,i.uid,id);
    check(user?.active && !user.revoked_at,"ACCOUNT_DISABLED");
    await db.all("update users set active=false where uid=$1",i.uid);
    await db.all("update staff_identity set revoked_at=now() where uid=$1",i.uid);
    await db.all("delete from sessions where uid=$1",i.uid);
    await db.all("update offline_grants set state='QUARANTINED' where uid=$1 and state='OPEN'",i.uid);
    return {id,status:"DISABLED"};
  }
  const status=b.action==="RESEND"?"QUEUED":"REVOKED";
  check(i.status!=="REVOKED","INVITATION_REVOKED");
  if (status==="QUEUED") await checkAssignment(db,i.uid,i.email,id);
  await db.all("update staff_invites set status=$2,token_hash=null,expires=null,delivery_id=null,attempt=null,attempted_at=null where id=$1",id,status);
  return {id,status};
}
