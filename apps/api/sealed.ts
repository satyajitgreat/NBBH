import {type DB,check,sort,uuid} from "./core.js";
import {authoriseRoute} from "./schoolRoutes.js";
const list=`select t.id,bag "bagId",reference,origin,destination,sender,expected_at "expectedAt",created,
 exists(select from replacement_dispatches where shipment=t.id) replacement,
 receipt,receiver,received from sealed_transfers t left join sealed_receipts r on r.transfer_id=t.id`;
export async function sealed(db:DB,op:string,a:any,b:any,id:string){
  const {one,all,move}=db,loc=a.loc;
  if(op==="bagTransfers"){
    const sites=await all("select distinct loc from users where role='WAREHOUSE' and active and loc<>$1 order by loc",loc);
    return {destinations:sites.map(s=>s.loc),items:await all(list+" where $1 in (origin,destination) and not exists(select from delivery_rejections where transfer_id=t.id) order by received nulls first,created desc",loc)};
  }
  const send=op==="sendBag";
  let replacement=false;
  if(send){
    check(Date.parse(b.expectedAt)>Date.now(),"ARRIVAL_IN_PAST",422);
    check(loc!==b.destination&&await one("select 1 from users where role='WAREHOUSE' and active and loc=$1",b.destination),"RECEIVER_REQUIRED",422);
    id=uuid();
  }else{
    const t=await one("select * from sealed_transfers where id=$1 and destination=$2 for update",id,loc);
    check(t&&t.sender!==a.uid,"FORBIDDEN",403);
    check(t.bag===b.bagId,"WRONG_SEAL");
    check(!await one("select from sealed_receipts where transfer_id=$1",id),"ALREADY_RECEIVED");
    check(!await one("select from delivery_rejections where transfer_id=$1",id),"DELIVERY_REJECTED");
    replacement=!!await one("select from replacement_dispatches where shipment=$1",id);
    check(!replacement||b.contentsChecked===true,"REPLACEMENT_COUNT_REQUIRED");
  }
  const transit="sealed:"+id,from=send?loc:transit,to=send?transit:loc;
  const bag=await one("select * from bags where id=$1 and loc=$2 and consumed is null for update",b.bagId,from);
  check(bag,"BAG_CONFLICT");
  const pending=send?await one("select * from pending_replacements where bag=$1",bag.id):null;
  if(pending)check(pending.origin===loc&&pending.destination===b.destination&&pending.expected_recipe===bag.recipe,"WRONG_REPLACEMENT_ROUTE");
  const bin=from+"#"+bag.id;
  const stock=await all("select * from stock where loc=$1 order by sku for update",bin);
  check(!stock.some(x=>x.held),"BAG_RESERVED");
  check(bag.items.length&&stock.filter(x=>x.units).length===bag.items.length&&
    bag.items.every((x:any)=>stock.some(y=>y.sku===x.skuId&&y.units===x.quantity)),"SEAL_VARIANCE");
  const sample=send?await one(`select id from blocked_seals where bag=$1 and requester=$2 and destination=$3
    and stage='DISPATCH' and state='PASSED' and recorded>clock_timestamp()-interval '24 hours'`,bag.id,a.uid,b.destination):null;
  if(send)check(sample,"DISPATCH_SAMPLE_REQUIRED");
  // The dispatch sample remains the source of truth even after the bag travels again.
  const witness=send?await one("select seal from sample_checks where sample=$1 and passed",sample.id):
    await one(`select t.seal_required,k.seal from sealed_transfers t
      left join sample_closures c on c.shipment=t.id
      left join sample_checks k on k.sample=c.sample and k.passed where t.id=$1`,id);
  const seal=b.seal.toUpperCase();
  check(witness?.seal?seal===witness.seal:!send&&witness?.seal_required===false,"WRONG_SECURITY_SEAL");
  check(seal!==bag.id.toUpperCase(),"WRONG_SECURITY_SEAL");
  const reference=b.reference.toUpperCase();
  if(send)await all(`insert into sealed_transfers(id,bag,reference,origin,destination,sender,expected_at,approved_route)
    values($1,$2,$3,$4,$5,$6,$7,$8)`,id,bag.id,reference,loc,b.destination,a.uid,b.expectedAt,
    await authoriseRoute(db,bag.recipe,loc,b.destination));
  else await all("insert into sealed_receipts(transfer_id,receipt,receiver) values($1,$2,$3)",id,reference,a.uid);
  if(pending)await all("insert into replacement_dispatches(transfer_id,shipment) values($1,$2)",pending.id,id);
  if(replacement)await all("insert into replacement_counts(shipment) values($1)",id);
  if(send)await all("insert into sample_closures(sample,actor,shipment,reason) values($1,$2,$3,$4)",sample.id,a.uid,id,reference);
  await all("insert into transfer_seal_checks(shipment,stage,actor,seal,matched) values($1,$2,$3,$4,$5)",
    id,send?"SEND":"RECEIVE",a.uid,seal,!!witness.seal);
  const source=(send?"SHIP-BAG:":"RECEIVE-BAG:")+id;
  for(const x of bag.items.sort(sort)){
    await move(bin,x.skuId,-x.quantity,0,source);
    await move(to+"#"+bag.id,x.skuId,x.quantity,0,source);
  }
  await all("update bags set loc=$2 where id=$1",bag.id,to);
  return one(list+" where t.id=$1",id);
}

