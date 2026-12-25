import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";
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
