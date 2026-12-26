import {type DB,check,uuid,sort} from "./core.js";
import {availableBag,queuePacking} from "./samples.js";
import {sealed} from "./sealed.js";
import {dispatchPolicy} from "./schoolRoutes.js";
export const packingOps=new Set(["bagTransfers","sendBag","receiveBag","packingDesk","bulkPack","breakBag","packingHistory"]);
export async function packing(db:DB,op:string,a:any,b:any,id:string,replacementFor?:string){
  if(["bagTransfers","sendBag","receiveBag"].includes(op))return sealed(db,op,a,b,id);
  const {one,all,move}=db,loc=a.loc;
  if(op==="packingHistory"){
    const bag=await one('select id,recipe "recipeId",items,consumed is not null used from bags where id=$1 and loc=$2',id,loc);
    check(bag,"NOT_FOUND",404);
    const origin=await one("select event from recipes where id=$1",bag.recipeId);
    return {...bag,...(origin?.event===loc?await dispatchPolicy(db,loc):{}),events:await all("select action,replacement,actor,reason,created from packing_history where bag=$1 order by created",id)};
  }
  if(op==="packingDesk"){
    const recipes=await all(`select r.id,r.detail,
      (select count(*)::int from bags b where b.recipe=r.id and b.loc=$1 and b.consumed is null and not exists(select from blocked_seals where bag=b.id)
        and not exists(select from pending_replacements where bag=b.id)
        and not exists(select from stock where loc=$1||'#'||b.id and held>0)) sealed
      from published_recipes r where event=$1 order by r.id`,loc);
    const stock=await all(`select sku,units-held free from stock where loc=$1 and sku in
      (select x->>'skuId' from published_recipes r,jsonb_array_elements(r.detail->'items') x where event=$1)`,loc);
    const free=new Map(stock.map(x=>[x.sku,x.free]));
    return {recipes:recipes.map(r=>({...r,buildable:Math.min(...r.detail.items.map((x:any)=>Math.floor((free.get(x.skuId)??0)/x.quantity)))})),stock};
  }
  await one("select id from events where id=$1 for share",loc);
  const created:any[]=[];
  let plans=b.plans??[];
  if(op==="breakBag"){
    const prior=await availableBag(db,id,loc);
    check(prior,"BAG_CONFLICT");
    const active=await one("select 1 from stock where loc=$1 and held>0",loc+"#"+id);
    check(!active,"BAG_RESERVED");
    await all("update bags set consumed=$2 where id=$1",id,"unpacked:"+uuid());
    for(const x of prior.items.sort(sort)){
      await move(loc+"#"+id,x.skuId,-x.quantity,0,"break:"+id);
      await move(loc,x.skuId,x.quantity,0,"break:"+id);
    }
    plans=b.recipeId?[{recipeId:b.recipeId,quantity:1}]:[];
  }
  check(new Set(plans.map((x:any)=>x.recipeId)).size===plans.length,"DUPLICATE_RECIPE",422);
  check(plans.reduce((n:number,x:any)=>n+x.quantity,0)<=50,"PACK_LIMIT",422);
  const required=new Map<string,number>();
  for(const plan of plans){
    // Only the return service supplies a transfer ID. Keep the exact list approved for this claim.
    const recipe=replacementFor ? await one(
      "select r.detail from recipes r join delivery_rejections d on d.expected_recipe=r.id "+
      "join delivery_returns v on v.transfer_id=d.transfer_id join sealed_transfers t on t.id=d.transfer_id "+
      "where r.id=$1 and r.event=$2 and t.origin=$2 and d.transfer_id=$3 and $4 "+
      "and not exists(select from delivery_replacements p where p.transfer_id=d.transfer_id)",
      plan.recipeId,loc,replacementFor,op==="bulkPack"&&plans.length===1&&plan.quantity===1
    ) : await one("select detail from published_recipes where id=$1 and event=$2",plan.recipeId,loc);
    check(recipe,"INVALID_RECIPE",422);
    for(const x of recipe.detail.items)
      required.set(x.skuId,(required.get(x.skuId)??0)+x.quantity*plan.quantity);
    for(let i=0;i<plan.quantity;i++)created.push({id:uuid(),recipeId:plan.recipeId,items:recipe.detail.items});
  }
  for(const sku of [...required.keys()].sort()){
    const available=await one("select units-held free from stock where loc=$1 and sku=$2 for update",loc,sku);
    check(available&&available.free>=required.get(sku)!,"STOCK_CONFLICT");
  }
  for(const bag of created){
    await all("insert into bags(id,loc,recipe,items) values($1,$2,$3,$4)",bag.id,loc,bag.recipeId,JSON.stringify(bag.items));
    for(const x of bag.items){
      await move(loc,x.skuId,-x.quantity,0,"seal:"+bag.id);
      await move(loc+"#"+bag.id,x.skuId,x.quantity,0,"seal:"+bag.id);
    }
    await all("insert into packing_history(bag,action,actor,reason) values($1,'PACK',$2,$3)",bag.id,a.uid,b.reason);
  }
  for(const plan of plans)await queuePacking(db,loc,a.uid,created.filter(x=>x.recipeId===plan.recipeId).map(x=>x.id));
  if(op==="breakBag")await all("insert into packing_history(bag,action,replacement,actor,reason) values($1,$2,$3,$4,$5)",
    id,created.length?"REPACK":"UNPACK",created[0]?.id,a.uid,b.reason);
  return {items:created};
}
