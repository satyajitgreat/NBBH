import {type DB,check,uuid} from "./core.js";
export const curriculumOps=new Set(["curriculum","proposeRecipe","decideRecipe"]);
const readDraft=`select d.id,d.event "eventId",d.previous,d.proposer,d.reason,d.detail,d.created,
 x.reviewer,x.reason decision,x.approved,case when x.draft is null then 1 else 2 end version
 from curriculum_drafts d left join curriculum_decisions x on x.draft=d.id`;
export async function curriculum(db:DB,op:string,a:any,b:any,id:string,v:number){
  const {one,all}=db;
  if(op==="curriculum")return {
    recipes:await all(`select r.id,r.event "eventId",r.detail,n.successor from recipes r
      left join recipe_replacements n on n.previous=r.id order by r.event,r.id`),
    proposals:await all(readDraft+" order by (x.draft is null) desc,d.created desc")
  };
  async function materialize(items:any[]){
    const products=await all("select sku,title,category,price,cost from products where sku=any($1) order by sku for share",items.map(x=>x.skuId));
    check(products.length===items.length,"CHECK_RECIPE_SKUS",422);
    check(products.every(p=>p.cost!=null),"CATALOGUE_COST_MISSING",422);
    const bySku=new Map(products.map(p=>[p.sku,p]));
    return items.map(({skuId,quantity,edition,optional})=>{
      const p=bySku.get(skuId)!;
      return {skuId,quantity,edition,optional,title:p.title,category:p.category,pricePaise:Number(p.price)};
    });
  }
  async function validate(event:string,previous:string|null,d:any){
    const active=await all("select id,detail from published_recipes where event=$1",event);
    const prior=active.find(x=>x.id===previous);
    check(!previous||prior,"RECIPE_REPLACED",412);
    const norm=(x:string)=>String(x??"").normalize("NFKC").trim().toLowerCase();
    const variant=(x:any)=>[x.academicYear,x.classLabel,x.section,x.kind??"COMBINED",x.language2,x.language3].map(norm);
    const target=JSON.stringify(variant(d));
    check(!active.some(x=>x.id!==previous&&JSON.stringify(variant(x.detail))===target),"VARIANT_EXISTS");
    check(!d.language3||d.language2&&norm(d.language2)!==norm(d.language3),"INVALID_LANGUAGES",422);
    check(d.kind==="COMBINED"||d.items.every((x:any)=>d.kind==="BOOKS"?x.category==="books":x.category!=="books"),"CATEGORY_MISMATCH",422);
    check(Number.isSafeInteger(d.items.reduce((n:number,x:any)=>n+x.quantity*x.pricePaise,0)),"BAD_AMOUNT",422);
    return prior?(prior.detail.recipeVersion??1)+1:1;
  }
  if(op==="proposeRecipe"){
    const {eventId,previous,reason,items,...fields}=b;
    check(await one("select id from events where id=$1 for share",eventId),"UNKNOWN_EVENT",422);
    id=uuid();
    const detail={...fields,recipeId:id,items:await materialize(items)};
    detail.recipeVersion=await validate(eventId,previous,detail);
    detail.items=detail.items.map((item:any)=>({...item,recipeVersion:detail.recipeVersion}));
    await all("insert into curriculum_drafts(id,event,previous,proposer,reason,detail) values($1,$2,$3,$4,$5,$6)",id,eventId,previous,a.uid,reason,detail);
  }else{
    const draft=await one("select * from curriculum_drafts where id=$1 for update",id);
    check(draft,"NOT_FOUND",404);
    // Draft keys are UUIDs but published recipe keys are case-sensitive text.
    id=draft.id;
    check(v===1&&!(await one("select 1 from curriculum_decisions where draft=$1",id)),"STALE_VERSION",412);
    check(draft.proposer!==a.uid,"INDEPENDENT_REVIEW",403);
    if(b.approve){
      await one("select id from events where id=$1 for update",draft.event);
      const d=draft.detail;
      await validate(draft.event,draft.previous,d);
      const fresh=await materialize(d.items);
      check(fresh.every((x:any,i:number)=>["pricePaise","category","title"].every(k=>x[k]===d.items[i][k])),"CATALOGUE_CHANGED",412);
      await all("insert into recipes(id,event,detail) values($1,$2,$3)",id,draft.event,d);
      if(draft.previous)await all("insert into recipe_replacements(previous,successor) values($1,$2)",draft.previous,id);
    }
    await all("insert into curriculum_decisions(draft,reviewer,approved,reason) values($1,$2,$3,$4)",id,a.uid,b.approve,b.reason);
  }
  return one(readDraft+" where d.id=$1",id);
}
