import {randomInt} from "node:crypto";
import {authoriseRoute} from "./schoolRoutes.js";
import {type DB,check,uuid} from "./core.js";
export const sampleOps=new Set(["sampleDesk","requestOpening","checkOpening","cancelOpening"]);

export async function queuePacking(db:DB,loc:string,actor:string,ids:string[]){
  const id=uuid();
  await db.all("insert into bag_samples(id,stage,loc,selected,requester) values($1,'PACK',$2,$3,$4)",
    id,loc,ids[randomInt(ids.length)],actor);
  await db.all("insert into sample_members select $1,unnest($2::text[])",id,ids);
}
// Call with the bag row locked. Empty historical bin rows are harmless.
export async function lockBagContents(db:DB,bin:string,items:{skuId:string,quantity:number}[],heldError="BAG_RESERVED"){
  const rows=await db.all("select sku,units,held from stock where loc=$1 order by sku for update",bin);
  check(!rows.some(x=>x.held),heldError);
  const units=new Map(rows.filter(x=>x.units).map(x=>[x.sku,x.units]));
  check(items.length&&units.size===items.length&&items.every(x=>
    units.get(x.skuId)===x.quantity&&units.delete(x.skuId)),"SEAL_VARIANCE");
}
// Lock the bag before re-reading holds so checkout and dispatch cannot both win.
export async function availableBag(db:DB,bag:string,loc:string,dispatchTo?:string,heldError="STOCK_CONFLICT"){
  const row=await db.one("select * from bags where id=$1 and loc=$2 and consumed is null for update",bag,loc);
  check(row,"BAG_CONFLICT");
  check(!await db.one("select from blocked_seals where bag=$1",bag),"SAMPLE_PENDING");
  const pending=await db.one("select destination from pending_replacements where bag=$1",bag);
  check(!pending||dispatchTo===pending.destination,"WRONG_REPLACEMENT_ROUTE");
  await lockBagContents(db,loc+"#"+bag,row.items,heldError);
  return row;
}
// A warehouse user must scan the physical seal. Keep the same projection on
// the register and on command responses, including cancellation after review.
export const mayReadSampleSeal = (role: string) => role === "ADMIN" || role === "MANAGER";
const listing=(role: string)=>`select s.id,s.loc,s.stage,s.selected "bagId",s.requester,s.destination,s.state,s.version,s.created,
 s.reviewer,s.recorded,${mayReadSampleSeal(role) ? "s.seal" : "null::text"} as seal,s.reason,s.observed,b.items,b.recipe "recipeId",
 (select array_agg(bag order by bag) from sample_members where sample=s.id) members
 from sample_status s join bags b on b.id=s.selected`;

export async function samples(db:DB,op:string,a:any,b:any,id:string,v:number){
  const {one,all}=db,admin=a.role==="ADMIN";
  if(op==="sampleDesk")return {items:await all(listing(a.role)+` where $1 or s.loc=$2
    order by (s.state in ('PENDING','INVESTIGATE') or (stage='DISPATCH' and state='PASSED')) desc,s.created desc`,admin,a.loc)};
  if(op==="requestOpening"){
    const bag=await availableBag(db,b.bagId,a.loc,b.destination,"BAG_RESERVED");
    check(b.destination!==a.loc&&await one("select from users where active and role='WAREHOUSE' and loc=$1",b.destination),"RECEIVER_REQUIRED",422);
    await authoriseRoute(db,bag.recipe,a.loc,b.destination);
    id=uuid();
    await all("insert into bag_samples(id,stage,loc,selected,requester,destination) values($1,'DISPATCH',$2,$3,$4,$5)",id,a.loc,bag.id,a.uid,b.destination);
    await all("insert into sample_members values($1,$2)",id,bag.id);
  }else{
    const plan=await one("select * from bag_samples where id=$1 and ($2 or loc=$3)",id,admin,a.loc);
    check(plan,"FORBIDDEN",403);
    const bag=await one("select * from bags where id=$1 and loc=$2 and consumed is null for update",plan.selected,plan.loc);
    check(bag,"BAG_CONFLICT");
    const row=await one("select * from sample_status where id=$1",id);
    check(row.version===v&&!["SENT","CANCELLED"].includes(row.state),"STALE_VERSION",412);
    if(op==="cancelOpening"){
      check(plan.stage==="DISPATCH"&&row.state!=="INVESTIGATE","CHECK_FAILED");
      check(admin||plan.requester===a.uid,"FORBIDDEN",403);
      await all("insert into sample_closures(sample,actor,reason) values($1,$2,$3)",id,a.uid,b.reason);
    }else{
      check(row.state!=="PASSED","ALREADY_VERIFIED");
      check(a.uid!==plan.requester&&a.uid!==row.reviewer&&!await one("select from packing_history where bag=$1 and action='PACK' and actor=$2",bag.id,a.uid),"INDEPENDENT_REVIEW",403);
      check(b.bagId===bag.id,"WRONG_SEAL");
      check(!await one("select from stock where loc=$1 and held>0",plan.loc+"#"+bag.id),"BAG_RESERVED");
      const counts=new Map(b.observed.map((x:any)=>[x.skuId,x.quantity]));
      check(counts.size===b.observed.length&&bag.items.every((x:any)=>counts.has(x.skuId)),"COUNT_EVERY_LINE",422);
      const passed=b.intact&&counts.size===bag.items.length&&bag.items.every((x:any)=>counts.get(x.skuId)===x.quantity);
      check(!passed||b.seal&&b.seal.toUpperCase()!==bag.id.toUpperCase(),"NEW_SEAL_REQUIRED",422);
      await all(`insert into sample_checks(sample,attempt,reviewer,observed,intact,passed,seal,reason)
        values($1,$2,$3,$4,$5,$6,$7,$8)`,id,v,a.uid,JSON.stringify(b.observed),b.intact,passed,passed?b.seal.toUpperCase():null,b.reason);
    }
  }
  return one(listing(a.role)+" where s.id=$1",id);
}

