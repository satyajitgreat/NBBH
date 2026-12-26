import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";
// Synthetic physical labels for test observers. Never provide this list to a client.
export async function fixtureSerials(db,ids){
  assert.equal(process.env.APP_ENV,"test");
  const rows=await db.query(`select distinct on (s.selected) s.selected,k.seal
    from bag_samples s join sample_checks k on k.sample=s.id
    where s.selected=any($1::text[]) and k.passed order by s.selected,k.recorded desc,k.sample desc`,[ids]);
  const labels=new Map(rows.rows.map(r=>[r.selected,r.seal]));
  return ids.map(id=>labels.get(id)??null);
}
export const evidence=row=>({bagId:row.bagId,opened:true,intact:true,seal:randomUUID(),
  observed:row.items.map(({skuId,quantity})=>({skuId,quantity})),reason:"Independent fixture opening"});
export async function verifyPacked(admin,...ids){
  const tasks=(await admin("sampleDesk")).items.filter(t=>t.stage==="PACK"&&t.state==="PENDING"&&t.members.some(id=>ids.includes(id)));
  assert.ok(tasks.length);
  for(const task of tasks)assert.equal((await admin("checkOpening",evidence(task),task)).state,"PASSED");
}
export async function verifyDispatch(admin,wh,bagId,destination){
  const task=await wh("requestOpening",{bagId,destination});
  const checked=await admin("checkOpening",evidence(task),task);
  assert.equal(checked.state,"PASSED");
  return checked;
}
