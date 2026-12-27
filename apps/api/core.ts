import pg from "pg";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { target } from "../../database/target.mjs";
const settings = target();
export const hosted = settings.hosted;
if (hosted && process.env.DB_ROLE !== "app") throw Error("Wrong DB role");
export const pool = new pg.Pool({
  ...settings.config,
  max: hosted ? (process.env.SERVICE === "worker" ? 2 : 10) : 16,
  connectionTimeoutMillis: 5000,
  statement_timeout: 8000,
  idle_in_transaction_session_timeout: 10000,
});
// An active transaction can lose its socket between two statements.
// pg emits a separate client error even when the failed query was caught.
// Install one listener per connection and discard it on release.
const disconnected = new WeakSet<pg.PoolClient>();
pool.on("connect",client=>{
  client.on("error",()=>{
    disconnected.add(client);
    console.error({event:"db_connection_lost"});
  });
});
export function releaseConnection(client:pg.PoolClient){
  client.release(disconnected.has(client));
}
// pg removes disconnected idle clients. Let the next checkout reconnect.
pool.on("error", () => console.error({ event: "db_idle_disconnect" }));
export const uuid = randomUUID,
  secret = () => randomBytes(24).toString("hex"),
  digest = (v: string) => createHash("sha256").update(v).digest("hex");
export function check(ok: unknown, code = "CONFLICT", status = 409) {
  if (!ok) throw Object.assign(Error(code), { status, code });
}
export function sql(c: pg.PoolClient) {
  const all = async (s: string, ...p: any[]) => (await c.query(s, p)).rows;
  const one = async (s: string, ...p: any[]) => (await all(s, ...p))[0];
  const move = async (
    loc: string,
    sku: string,
    units: number,
    held: number,
    source: string,
  ) => {
    // Negative deltas cannot create a valid empty stock row. For existing rows
    // record the evidence directly from the successful conditional update.
    if (units>=0 && held>=0)
      await all("insert into stock(loc,sku) values($1,$2) on conflict do nothing",loc,sku);
    check(await one(`with changed as (
      update stock set units=units+$3,held=held+$4
      where loc=$1 and sku=$2 and units+$3>=held+$4 and held+$4>=0 returning loc,sku
    ) insert into moves(loc,sku,units,held,source)
    select loc,sku,$3,$4,$5 from changed returning sku`,loc,sku,units,held,source),"STOCK_CONFLICT");
    if (units > held)
      await all("select allocate_prepaid($1,$2,$3)", loc, sku, source);
  };
  const post = async (
    loc: string,
    source: string,
    debit: string,
    credit: string,
    amount: number,
  ) => {
    check(Number.isSafeInteger(amount) && amount >= 0, "BAD_AMOUNT", 422);
    if (amount)
      await all(
        "insert into journal(loc,source,debit,credit,amount) values($1,$2,$3,$4,$5)",
        loc,
        source,
        debit,
        credit,
        amount,
      );
  };
  return { all, one, move, post };
}
export const total = (items: any[], price = "pricePaise") =>
  items.reduce((s, i) => s + i[price] * i.quantity, 0);
export const sort = (a: any, b: any) => a.skuId.localeCompare(b.skuId);
export type DB = ReturnType<typeof sql>;
export function remainingItems(d:any){
  return d.items.filter((x:any)=>!x.released).map((x:any)=>({...x,quantity:x.quantity-(x.issuedQuantity??0)-(x.refundedQuantity??0)})).filter((x:any)=>x.quantity>0);
}
export function outstandingChildren(d:any):number[]{
  return (d.childGroups??[]).map((_:any,i:number)=>i+1).filter((n:number)=>!d.collectedChildren?.includes(n)&&!d.refundedChildren?.includes(n));
}
export function looseChildren(d:any,children:number[]){
  const lines=new Map<string,any>();
  for(const n of children){
    if(d.childBags?.[n-1])continue;
    for(const line of d.childGroups[n-1].items){
      const previous=lines.get(line.skuId);
      lines.set(line.skuId,{...line,quantity:(previous?.quantity??0)+line.quantity});
    }
  }
  return [...lines.values()].sort(sort);
}
export async function releaseHolds(db: DB, o: any) {
  if(o.state!=="APPROVED")return;
  if(o.detail.seals){
    const d=o.detail;
    const children=outstandingChildren(d);
    if(d.childBags)for(const i of looseChildren(d,children))
      await db.move(o.event,i.skuId,0,-i.quantity,"release:"+o.id+":"+o.version);
    const seals=d.childBags?children.map(n=>d.childBags[n-1]).filter(Boolean):[...d.seals];
    for(const seal of seals.sort()){
      const bag=await db.one("select items from bags where id=$1 and loc=$2 and consumed is null for update",seal,o.event);
      check(bag,"BAG_CONFLICT");
      for(const i of bag.items.sort(sort))await db.move(o.event+"#"+seal,i.skuId,0,-i.quantity,"release:"+o.id+":"+o.version);
    }
    return;
  }
  for (const i of remainingItems(o.detail).sort(sort))
      await db.move(o.event, i.skuId, 0, -i.quantity, "release:" + o.id+":"+o.version);
}
