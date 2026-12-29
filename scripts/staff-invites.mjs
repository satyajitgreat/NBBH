import {writeFileSync} from "node:fs";
import pg from "pg";
import {z} from "zod";
import { randomUUID } from "node:crypto";
import {deliver,bounce} from "./invitation-delivery.mjs";
import {sendSes} from "./ses-transport.mjs";
import { target } from "../database/target.mjs";
import assert from "node:assert/strict";
const {config,hosted}=target();
const [action,id,email,location]=process.argv.slice(2);
assert(!hosted || process.env.DB_ROLE==="app");
const db=new pg.Client(config);
await db.connect();
try {
  const handoff=hosted && process.env.DB_PROVIDER==="gce-socket";
  const lightsail=hosted && process.env.APP_ENV==="production" && process.env.DB_PROVIDER==="lightsail";
  const ecsBootstrap=hosted && process.env.DB_PROVIDER==="ecs" && process.env.SERVICE==="api" &&
    ["bootstrap","retry-bootstrap"].includes(action);
  assert(process.env.APP_ENV!=="production" || handoff || lightsail || ecsBootstrap);
  if(action==="bootstrap" || action==="retry-bootstrap") {
    await db.query("begin");
    if(action==="retry-bootstrap"){
      assert(process.env.APPROVED_INVITE===id);
      await db.query("select pg_advisory_xact_lock(87003)");
      const updated=await db.query(`update staff_invites set status='QUEUED',token_hash=null,expires=null,attempt=null,delivery_id=null,attempted_at=null
        where id=$1 and issuer='operator' and role='ADMIN' and not exists(select from staff_identity)
          and not exists(select from users u where u.uid=staff_invites.uid)
          and (status in ('FAILED','BOUNCED') or (status='SENT' and expires<=now()) or
            (status='SENDING' and attempted_at<now()-interval '5 minutes'))`,[id]);
      assert.equal(updated.rowCount,1);
    }else{
      assert(/^[\w.-]{1,100}$/.test(id??"") && /^[\w.-]{1,100}$/.test(location??"") && z.email().max(254).safeParse(email).success);
      await db.query("select pg_advisory_xact_lock(87003)");
      assert.equal((await db.query("select 1 from staff_identity union all select 1 from staff_invites where status<>'REVOKED' limit 1")).rowCount,0);
      // Activation inserts a new user. A legacy ID collision would strand the only invitation.
      assert.equal((await db.query("select 1 from users where uid=$1",[id])).rowCount,0);
      const invite=randomUUID();
      await db.query("insert into staff_invites(id,uid,email,role,loc,issuer,status) values($1,$2,$3,'ADMIN',$4,'operator','QUEUED')",[invite,id,email.toLowerCase(),location]);
      await db.query("insert into audit(actor,op,ref,outcome) values('operator','invite-bootstrap',$1,'OK')",[invite]);
      await db.query("commit");
      console.log(invite);
    }
    if(action==="retry-bootstrap"){
      await db.query("insert into audit(actor,op,ref,outcome) values('operator','invite-retry-bootstrap',$1,'OK')",[id]);
      await db.query("commit");
    }
  } else if(action==="handoff") {
    assert(handoff && id && id===process.env.APPROVED_INVITE);
    const delivery=await deliver(db,id,{sender:"operator@nbbh.shop",host:process.env.STAFF_HOST},async message=>{
      const ref=randomUUID();
      writeFileSync("/handoff/"+ref+".txt",message.Destination.ToAddresses[0]+"\n"+message.Message.Body.Text.Data+"\n",{flag:"wx",mode:0o600});
      return {MessageId:ref};
    });
    console.log(delivery);
  } else if(action==="bounce") {
    await bounce(db,id,email);
  } else {
    assert(action==="send" && hosted && (process.env.APP_ENV==="staging" || lightsail));
    if(lightsail) assert(/^[\w.+-]+@nbbh\.shop$/.test(process.env.SES_SENDER ?? ""));
    assert(id && process.env.APPROVED_INVITE===id);
    const delivery=await deliver(db,id,{sender:process.env.SES_SENDER,host:process.env.STAFF_HOST},
      sendSes);
    console.log(delivery);
  }
} catch {
  await db.query("rollback");
  console.error("Invitation operation refused or failed. Check the delivery record before retry.");
  process.exitCode=1;
} finally { await db.end(); }
