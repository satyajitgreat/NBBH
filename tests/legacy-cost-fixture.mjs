import { randomUUID } from "node:crypto";
export async function historicalSale(db, missing = false) {
  if (process.env.APP_ENV !== "test") throw Error("test only");
  if ((await db.query("select current_database() name")).rows[0].name !== "nbbh_test")
    throw Error("Synthetic historical sale requires nbbh_test");
  const invoice = randomUUID(),
    rid = randomUUID();
  const items = [
    {
      groupId: "old",
      items: [
        {
          skuId: "BK3",
          quantity: 1,
          pricePaise: 30000,
          disposition: "HAND_OVER",
        },
        {
          skuId: "BK4",
          quantity: 1,
          pricePaise: 20000,
          disposition: "HAND_OVER",
        },
      ],
    },
  ];
  await db.query(
    "insert into invoices(id,intent,loc,uid,total,items) values($1,$2,'A','school',50000,$3)",
    [invoice, invoice, JSON.stringify(items)],
  );
  await db.query(
    "insert into receipts(id,intent,loc,uid,amount,tender) values($1,$2,'A','school',50000,50000)",
    [rid, invoice],
  );
  await db.query("insert into receipt_tenders values($1,1,'CASH',50000,null)", [
    rid,
  ]);
  await db.query(
    missing
      ? "insert into journal(loc,source,debit,credit,amount) values('A',$1,'Cash','Sales',50000)"
      : "insert into journal(loc,source,debit,credit,amount) values('A',$1,'Cash','Sales',50000),('A',$1,'COGS','Inventory',39000)",
    [invoice],
  );
  await db.query(
    missing==="partial"?"with changed as (update stock set units=units-1 where loc='A' and sku='BK3' returning sku) insert into moves(loc,sku,units,held,source) select 'A',sku,-1,0,$1 from changed":"with changed as (update stock set units=units-1 where loc='A' and sku in ('BK3','BK4') returning sku) insert into moves(loc,sku,units,held,source) select 'A',sku,-1,0,$1 from changed",
    [invoice],
  );
  if (missing === "lines")
    await db.query(
      "insert into cost_history(invoice,source,sku,units,unit_cost,basis) values($1,$1::uuid::text,'BK3',1,24000,'TEST'),($1,$1::uuid::text,'BK4',1,15000,'TEST')",
      [invoice],
    );
  return invoice;
}
