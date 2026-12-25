import {type DB,check,uuid} from "./core.js";
export const sealOps=new Set(["sealCounts","beginSeals","countSeals","abandonSeals"]);

function present(c:any){
  const {id,loc,reference,counter,created,reviewer,state,version,reason}=c;
  const row={id,loc,reference,counter,created,reviewer,state,version,reason:state==="RECOUNT"?null:reason};
  // Neither observer receives the expected list or the other observation before review.
  if(!["MATCHED","INVESTIGATE"].includes(state))return row;
  const expected=new Set<string>(c.expected);
  function comparison(values:string[]){
    const found=new Set(values);
    return {count:found.size,missing:[...expected].filter(x=>!found.has(x)),unexpected:values.filter(x=>!expected.has(x))};
  }
  return {...row,expected:expected.size,first:comparison(c.initial),second:comparison(c.verification)};
}

export async function sealCounts(db:DB,op:string,a:any,b:any,id:string,v:number){
  const {one,all}=db,admin=a.role==="ADMIN";
  if(op==="sealCounts")return {items:(await all(`select * from seal_status where $1 or loc=$2
    order by (state in ('OPEN','RECOUNT')) desc,created desc limit 100`,admin,a.loc)).map(present)};
  async function snapshot(loc:string){
    return one(`select array(select id from bags where loc=$1 and consumed is null order by id) expected,
      (select coalesce(max(id),0) from moves where starts_with(loc,$1||'#') and loc<>$1||'#inspection') cutoff`,loc);
  }
  if(op==="beginSeals"){
    await one("select pg_advisory_xact_lock(hashtext('seal-count:'||$1))",a.loc);
    check(!await one("select from seal_status where loc=$1 and state in ('OPEN','RECOUNT')",a.loc),"COUNT_IN_PROGRESS");
    const s=await snapshot(a.loc);
    check(s.expected.length<=10000,"COUNT_LIMIT",422);
    id=uuid();
    await all("insert into seal_counts(id,loc,reference,counter,expected,cutoff) values($1,$2,$3,$4,$5,$6)",
      id,a.loc,b.reference.toUpperCase(),a.uid,s.expected,s.cutoff);
  }else{
    check(await one("select id from seal_counts where id=$1 and ($2 or loc=$3) for update",id,admin,a.loc),"FORBIDDEN",403);
    const c=await one("select * from seal_status where id=$1",id);
    check(c.version===v&&["OPEN","RECOUNT"].includes(c.state),"STALE_VERSION",412);
    let outcome="ABANDONED";
    if(op==="countSeals"){
      if(v===1)check(a.uid===c.counter&&a.loc===c.loc,"COUNT_OWNER",403);
      else check(a.uid!==c.counter,"INDEPENDENT_REVIEW",403);
      const ids=new Set<string>(b.scanned);
      check(ids.size===b.scanned.length,"DUPLICATE_SEAL",422);
      const s=await snapshot(c.loc);
      const same=(list:string[])=>list.length===ids.size&&list.every(x=>ids.has(x));
      if(c.cutoff!==s.cutoff||JSON.stringify(c.expected)!==JSON.stringify(s.expected))outcome="STALE";
      else if(v===1)outcome="RECOUNT";
      else outcome=same(c.expected)&&same(c.initial)?"MATCHED":"INVESTIGATE";
    }
    await all("insert into seal_readings(count_id,pass,actor,scanned,outcome,reason) values($1,$2,$3,$4,$5,$6)",
      id,v,a.uid,b.scanned??[],outcome,b.reason);
  }
  return present(await one("select * from seal_status where id=$1",id));
}

