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
    await all(
      "insert into stock(loc,sku) values($1,$2) on conflict do nothing",
      loc,
      sku,
    );
    check(
      await one(
        "update stock set units=units+$3,held=held+$4 where loc=$1 and sku=$2 and units+$3>=held+$4 and held+$4>=0 returning sku",
        loc,
        sku,
        units,
        held,
      ),
      "STOCK_CONFLICT",
    );
    await all(
      "insert into moves(loc,sku,units,held,source) values($1,$2,$3,$4,$5)",
      loc,
      sku,
      units,
      held,
      source,
    );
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
export async function releaseHolds(db: DB, o: any) {
  if (o.state === "APPROVED")
    for (const i of o.detail.items.sort(sort))
      // A family can amend, re-approve and release the same title more than once.
      await db.move(o.event, i.skuId, 0, -i.quantity, o.id + ":" + o.version);
}
