import pg from "pg";
import fs from "node:fs";
import { randomBytes, scryptSync, createHash } from "node:crypto";
const env = process.env.APP_ENV,
  dir = ".local/" + env;
import { target } from "./target.mjs";
const { hosted, config } = target();
if (hosted && (process.env.DB_ROLE !== "migrate" || process.argv.includes("--seed") || env === "production"))
  throw Error("Unapproved migration");
const db = new pg.Client(config);
await db.connect();
const q = async (s, p = []) => (await db.query(s, p)).rows;
try {
  if ((await q("select current_database() db"))[0].db !== "nbbh_" + env)
    throw Error("Database mismatch");
  await q("begin");
  await q(
    "set local lock_timeout='3s'; set local statement_timeout='30s'; select pg_advisory_xact_lock(87001)",
  );
  await q(
    "create table if not exists migrations(name text primary key,hash text)",
  );
  // The school workflow branch used 039-042 independently. Only move exact
  // matches to their new slots, under the same transaction and advisory lock.
  for (let n=39;n<=42;n++){
    const oldName="0"+n+".sql",newName="0"+(n+23)+".sql";
    const digest=createHash("sha256").update(fs.readFileSync("database/"+newName)).digest("hex");
    await q("update migrations set name=$1 where name=$2 and hash=$3",[newName,oldName,digest]);
  }
  for (const file of fs
    .readdirSync("database")
    .filter((x) => x.endsWith(".sql"))
    .sort()) {
    const sql = fs.readFileSync("database/" + file, "utf8"),
      hash = createHash("sha256").update(sql).digest("hex");
    const [prior] = await q("select hash from migrations where name=$1", [
      file,
    ]);
    if (prior && prior.hash !== hash) throw Error("Migration changed");
    if (!prior) {
      await q(sql);
      await q("insert into migrations values($1,$2)", [file, hash]);
    }
  }
  if (
    process.argv.includes("--seed") &&
    env !== "recovery" &&
    !(await q("select 1 from users limit 1")).length
  ) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const accounts = {};
    await q(
      "insert into debtors values('School-A',50000000,'SCHOOL'),('Bookseller-A',50000000,'WHOLESALE')",
    );
    for (const [uid, role, loc] of [
      ["cashier", "CASHIER", "shop"],
      ["second", "CASHIER", "shop"],
      ["warehouse", "WAREHOUSE", "shop"],
      ["buyer", "WAREHOUSE", "warehouse"],
      ["manager", "MANAGER", "shop"],
      ["admin", "ADMIN", "shop"],
      ["controller", "ADMIN", "shop"],
      ["school", "CASHIER", "A"],
      ["reviewer", "REVIEWER", "A"],
      ["other", "REVIEWER", "A"],
      ["packer", "PACKER", "A"],
      ["bags", "WAREHOUSE", "A"],
      ...Array.from("ABCD", (x) => ["staff" + x, "CASHIER", x]),
    ]) {
      const password = (accounts[uid] = randomBytes(18).toString("hex"));
      await q("insert into users values($1,$2,$3,$4,$5)", [
        uid,
        role,
        loc,
        uid + "-device",
        scryptSync(password, uid, 32).toString("hex"),
      ]);
    }
    fs.writeFileSync(dir + "/users.json", JSON.stringify(accounts), {
      mode: 0o600,
    });
    await q(`insert into publishers select 'P'||i from generate_series(1,105)i;
insert into products select 'BK'||i,case i when 1 then 'Reading primer' when 2 then 'Maths' when 3 then 'Geography' when 4 then 'Notebook' else 'Practice title '||i end,case when i=4 then 'notebooks' else 'books' end,case i when 2 then 50000 when 3 then 30000 when 4 then 20000 else 10000 end,case i when 2 then 35000 when 3 then 24000 when 4 then 15000 else 7000 end,'P'||(1+i%105),lpad(i::text,12,'0') from generate_series(1,5000)i;
insert into events select chr(i),'School '||chr(i),i<69,1000,3000 from generate_series(65,74)i;
insert into stock values ('shop','BK1',2,0),('shop','BK5',1,0),('warehouse','BK5',13,0);
insert into stock select id,sku,100,0 from events cross join products where active and sku in ('BK2','BK3','BK4','BK6','BK7','BK8','BK9');
insert into moves(loc,sku,units,held,source) select loc,sku,units,0,'opening' from stock;
insert into journal(loc,source,debit,credit,amount) select loc,'opening:'||loc,'Inventory','Opening',sum(units*cost) from stock join products using(sku) group by loc;
insert into policy select loc,sku,20,case when sku='BK5' then 6 else 1 end,5,0 from stock;
insert into policy values('shop','BK10',null);`);
    for (const event of "ABCD")
      for (const classLabel of ["5", "6"])
        for (const language2 of ["Hindi", "Bengali"])
          for (const language3 of classLabel === "5"
            ? [null]
            : ["Sanskrit", "French"]) {
            const recipeId = [event, classLabel, language2, language3]
              .filter(Boolean)
              .join("-");
            const items = await q(
              'select sku "skuId",title,1 quantity,price::int "pricePaise",category from products where sku=any($1) order by sku',
              [
                [
                  "BK2",
                  "BK3",
                  "BK4",
                  ...(classLabel === "6"
                    ? [
                        language2 === "Hindi" ? "BK6" : "BK7",
                        language3 === "French" ? "BK8" : "BK9",
                      ]
                    : []),
                ],
              ],
            );
            await q("insert into recipes values($1,$2,$3)", [
              recipeId,
              event,
              { recipeId, classLabel, language2, language3, items },
            ]);
          }
  }
  await q("commit");
  console.log(JSON.stringify({ env, migrated: true }));
} finally {
  await db.end();
}
