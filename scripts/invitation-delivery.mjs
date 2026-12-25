import {createHash,randomBytes,randomUUID} from "node:crypto";
import assert from "node:assert/strict";

async function transaction(db,work){
  await db.query("begin");
  try {
    const result=await work();
    await db.query("commit");
    return result;
  }catch(e){await db.query("rollback");throw e}
}
async function record(db,id,attempt,status,delivery=null){
  await db.query("insert into invitation_events(invitation,attempt,status,delivery_id) values($1,$2,$3,$4)",[id,attempt,status,delivery]);
  await db.query("insert into audit(actor,op,ref,outcome) values('operator',$1,$2,$3)",["invite-"+status.toLowerCase(),id,status==="FAILED"?"DENIED":"OK"]);
}

// Persist the claim before talking to the provider. Never automatically resend
// after a timeout. A superseded attempt cannot restore an invalidated link.
export async function deliver(db,id,settings,transport){
  const {sender,host}=settings;
  assert(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sender??"") && /^[a-z0-9.-]+\.[a-z]+$/.test(host??""));
  const attempt=randomUUID();
  const row=await transaction(db,async()=>{
    const {rows}=await db.query(`update staff_invites set status='SENDING',attempt=$2,attempted_at=now(),
      delivery_id=null,token_hash=null,expires=null where id=$1 and status='QUEUED' returning uid,email`,[id,attempt]);
    assert(rows[0],"Invitation is not queued");
    await record(db,id,attempt,"SENDING");
    return rows[0];
  });
  const token=randomBytes(32).toString("hex");
  const message={Source:sender,Destination:{ToAddresses:[row.email]},Message:{
    Subject:{Data:"NBBH staff invitation"},Body:{Text:{Data:"Your staff ID is "+row.uid+". Open this link within 30 minutes on the staff website to set up your password and authenticator. https://"+host+"/#invite="+token}}}};
  let delivery;
  try {
    delivery=(await transport(message)).MessageId;
    assert(typeof delivery==="string" && /^[\w.-]{1,256}$/.test(delivery));
  }catch{
    await transaction(db,async()=>{
      await db.query("update staff_invites set status='FAILED' where id=$1 and attempt=$2 and status='SENDING'",[id,attempt]);
      await record(db,id,attempt,"FAILED");
    });
    throw Error("Unconfirmed delivery. Check provider records before requeue.");
  }
  const sent=await transaction(db,async()=>{
    const result=await db.query(`update staff_invites set status='SENT',delivery_id=$3,token_hash=$4,
      expires=clock_timestamp()+interval '30 minutes' where id=$1 and attempt=$2 and status='SENDING'`,
      [id,attempt,delivery,createHash("sha256").update(token).digest("hex")]);
    await record(db,id,attempt,"SENT",delivery);
    return result.rowCount===1;
  });
  assert(sent,"Invitation was superseded during delivery");
  return delivery;
}

export async function bounce(db,id,delivery){
  assert(delivery);
  await transaction(db,async()=>{
    const {rows}=await db.query(`update staff_invites set status='BOUNCED',token_hash=null,expires=null
      where id=$1 and delivery_id=$2 and status='SENT' returning attempt`,[id,delivery]);
    assert(rows[0],"No matching delivery");
    await record(db,id,rows[0].attempt??randomUUID(),"BOUNCED",delivery);
  });
}
