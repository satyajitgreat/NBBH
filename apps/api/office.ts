import { returnValue } from "../../packages/discount.js";
import { registerData, addRegisters } from "./register.js";
import {bankTotals} from "./bank.js";
import { type DB, digest, uuid, check } from "./core.js";
import { parse } from "csv-parse/sync";
import Excel from "exceljs";
import PDFDocument from "pdfkit";
import type { Response } from "express";
export async function office(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  const { all, one, move, post } = db;
  if (op === "report" || op === "excel") {
    const summary =
      await one(`select coalesce((select json_agg(x) from (select number::text "invoiceNumber",total::float8 "totalPaise",loc "locationId",at "postedAt",case when p.cancelled then 'Cancelled' when p.complete then 'Issued' when p.partial then 'Partial' when p.invoice is not null then 'Reserved' else null end as "separatePickup" from invoices i left join pickup_balances p on p.invoice=i.id order by at desc)x),'[]') items,
(select coalesce(sum(outstanding),0)::float8 from pickup_balances) "reservedPickupPaise",
coalesce(sum(case when credit='Sales'  then amount when debit='Sales' then -amount end),0)::float8 "salesPaise",
coalesce(sum(case when debit='Cash' then amount when credit='Cash' then -amount end),0)::float8 "cashPaise",
coalesce(sum(case when debit='COGS' then amount when credit='COGS' then -amount end),0)::float8 "costPaise",
coalesce((select sum(card) from receipts),0)::float8 "cardPaise",
coalesce((select json_agg(y) from (select id,loc,uid cashier,closed,counted::float8, (opening+coalesce((select sum(amount-card) from receipts r where r.shift=s.id),0)-coalesce((select sum(f.amount) from return_drawers f where f.refund_shift=s.id and f.approved is not null),0)-coalesce((select sum(c.amount) from pos_cancellations c where c.shift=s.id),0)-counted)::float8 shortage from shifts s where counted is not null order by s.closed desc,s.id)y),'[]') counts from journal`);
    summary.bank=await bankTotals(db);
    summary.physical=await one("select * from physical_control");
    summary.supplier=await one(`select coalesce(sum(greatest(balance,0)),0)::float8 "payablePaise",
      coalesce(sum(greatest(-balance,0)),0)::float8 "creditPaise",
      (select coalesce(sum(balance),0)::float8 from available_advances) "advancePaise" from purchase_balances`);
    if (op === "excel") summary.register = await registerData(db);
    return summary;
  }
  if (op === "economics")
    return {
      items:
        await all(`with results as (select loc, sum(case when credit='Sales' then amount when debit='Sales' then -amount else 0 end)::float8 sales,sum(case when debit='COGS' then amount when credit='COGS' then -amount else 0 end)::float8 cost,sum(case when debit='Expense' then amount else 0 end)::float8 expense,sum(case when debit='Commission' then amount else 0 end)::float8 commission from journal join events e on e.id=loc group by loc)
select *,sales-cost-commission-expense contribution,case when sales>0 then round(((sales-cost-commission-expense)*100/sales)::numeric,2)::float8 end margin from results`),
    };
  if (op === "audit")
    return {
      items: await all(
        "select actor,role,op,ref,outcome,at from audit order by id desc limit 100",
      ),
    };
  let batch;
  if (["reviseImport","importHistory","publish"].includes(op)) {
    batch = await one("select uid,posted from imports where id=$1 for update",id);
    check(batch && (batch.uid === a.uid || a.role === "ADMIN"),"FORBIDDEN",403);
    if (op === "importHistory")
      return {id, posted: !!batch.posted, items: await all(
        "select version,author,hash,original,reason from import_revisions where batch=$1 order by version desc", id)};
    const latest = await one("select version,items from import_revisions where batch=$1 order by version desc limit 1",id);
    check(!batch.posted && latest.version === v,"STALE_VERSION",412);
    batch.items = latest.items;
  }
  if (op === "stage" || op === "reviseImport") {
    let rows: any[];
    try {
      rows = parse(b.csv, {
        columns: (names: string[]) => {
          if (JSON.stringify(names) !== JSON.stringify(["skuId","title","pricePaise","publisher"])) throw Error();
          return names;
        },
        bom: true,
        trim: true,
        skip_empty_lines: true,
        max_record_size: 1024,
      });
    } catch {
      throw Object.assign(Error(), { status: 422, code: "CSV_INVALID" });
    }
    check(
      rows.length > 0 &&
        rows.length <= 5000 &&
        rows.every(
          (x) =>
            /^[\w-]{1,60}$/.test(x.skuId || "") &&
            x.title?.length <= 200 &&
            x.title.length > 0 &&
            /^[1-9]\d{0,8}$/.test(x.pricePaise) &&
            /^[\w-]+$/.test(x.publisher || ""),
        ) &&
        new Set(rows.map((x) => x.skuId)).size === rows.length,
      "CHECK_ROWS",
      422,
    );
    const key = op === "stage" ? uuid() : id;
    const values = [key,a.uid,digest(b.csv),b.csv,JSON.stringify(rows)];
    if (op === "stage")
      await all("insert into imports(id,uid,hash,original,items) values($1,$2,$3,$4,$5)", ...values);
    return one(
      "insert into import_revisions(batch,author,hash,original,items,version,reason) values($1,$2,$3,$4,$5,$6,$7) returning batch id,version",
      ...values, op === "stage" ? 1 : v+1, b.reason ?? "Initial submission");
  }
  if (op === "imports")
    return {items:await all(`select distinct on(i.id) i.id,i.uid,r.hash,r.items,r.version
      from imports i join import_revisions r on i.id=r.batch where i.posted is null
      and (i.uid=$1 or $2) order by i.id,r.version desc`, a.uid,a.role==="ADMIN")};
  if (op === "publish") {
    check(!(await one("select 1 from import_revisions where batch=$1 and author=$2",id,a.uid)), "REVIEW_REQUIRED");
    check(!(await one(`select 1 from jsonb_array_elements($1::jsonb) x
      where not exists(select from publishers where id=x->>'publisher') limit 1`,JSON.stringify(batch.items))),"UNKNOWN_PUBLISHER",422);
    await all(
      `insert into products(sku,title,price,publisher,category) select "skuId",title,"pricePaise"::bigint,publisher,'books' from jsonb_to_recordset($1) as t("skuId" text,title text,"pricePaise" text,publisher text)`,
      JSON.stringify(batch.items),
    );
    await all("update imports set posted=$2 where id=$1", id, a.uid);
    return { id, posted: batch.items.length };
  }
  if (op === "refund") {
    const i = await one(
      "select * from invoices where id=$1 and uid=$2 and loc=$3",
      b.invoiceId,
      a.uid,
      a.loc,
    );
    check(a.shift,"SHIFT_CLOSED");
    check(i && i.items[0].items, "FORBIDDEN", 403);
    check(
      !(await one(
        "select 1 from pos_pickups p left join pos_issues s using(invoice) where p.invoice=$1 and s.invoice is null",
        i.id,
      )),
      "PICKUP_PENDING",
    );
    const lines = i.items
      .flatMap((g: any) => g.items)
      .filter((x: any) => x.skuId === b.skuId && x.disposition !== "EXCLUDE");
    const prior = await one(
      "select coalesce(sum(qty),0)::int n from refunds where invoice=$1 and sku=$2 and approved is not null",
      b.invoiceId,
      b.skuId,
    );
    const amount = returnValue(lines, prior.n, b.quantity);
    check(
      lines.reduce((s: number, x: any) => s + x.quantity, 0) >=
        prior.n + b.quantity && amount > 0,
      "OVER_RETURN",
    );
    check(Number((await one("select refund_capacity($1,null,null) available",a.shift)).available)>=amount,"INSUFFICIENT_DRAWER_CASH");
    return one(
      "insert into refunds(id,uid,invoice,sku,qty,reason,amount,expires,paying_shift) values($1,$2,$3,$4,$5,$6,$7,now()+interval '15 min',$8) returning id,1 version",
      uuid(),
      a.uid,
      b.invoiceId,
      b.skuId,
      b.quantity,
      b.reason,
      amount,a.shift,
    );
  }
  if (op === "requests")
    return {
      items: await all(
        "select *,1 version from return_drawers where approved is null and expires>now()",
      ),
    };
  const f = await one("select * from refunds where id=$1 for update", id);
  check(
    f && f.uid !== a.uid && !f.approved && f.expires > Date.now() && v === 1,
    "APPROVAL_INVALID",
  );
  const i = await one(
    "select i.* from invoices i join shifts s on s.id=coalesce($2::uuid,i.shift) and s.uid=i.uid and s.loc=i.loc where i.id=$1 and i.uid=$3 and s.closed is null for update of s",
    f.invoice,f.paying_shift,f.uid,
  );
  check(i, "SHIFT_CLOSED");
  check(f.expires>Date.now(),"APPROVAL_INVALID");
  check(Number((await one("select refund_capacity($1,null,$2) available",f.paying_shift??i.shift,id)).available)>=Number(f.amount),"INSUFFICIENT_DRAWER_CASH");
  const sold = i.items
    .flatMap((g: any) => g.items)
    .filter((x: any) => x.skuId === f.sku && x.disposition !== "EXCLUDE")
    .reduce((s: number, x: any) => s + x.quantity, 0);
  const prior = await one(
    "select coalesce(sum(qty),0)::int n from refunds where invoice=$1 and sku=$2 and approved is not null",
    f.invoice,
    f.sku,
  );
  check(prior.n + f.qty <= sold, "OVER_RETURN");
  const refunded = i.items
    .flatMap((g: any) => g.items)
    .filter((x: any) => x.skuId === f.sku && x.disposition !== "EXCLUDE");
  check(
    returnValue(refunded, prior.n, f.qty) === Number(f.amount),
    "REFUND_CHANGED",
  );
  await move(i.loc + "#inspection", f.sku, f.qty, 0, id);
  await post(i.loc, id, "Sales", "Cash", Number(f.amount));
  await post(
    i.loc,
    id,
    "Inventory",
    "COGS",
    f.qty *
      Number((await one("select cost from products where sku=$1", f.sku)).cost),
  );
  await all("update refunds set approved=$2 where id=$1", id, a.uid);
  return { id, state: "REFUNDED" };
}
export async function sendFile(op: string, result: any, res: Response) {
  if(op==="purchasePdf"||op==="purchaseExcel"){
    const valued=result.totalCostPaise!==undefined;
    const title=result.closure?"CLOSED DRAFT • NOT PLACED":!result.approver?"DRAFT • NOT PLACED":valued?"Purchase order • Internal copy":"Warehouse receiving list";
    const heading=[title,result.reference,result.publisher,result.destination,result.state];
    const columns=["SKU","Ordered","Received","Open",...(valued?["Unit INR","Line INR","Invoice units","Invoice unit INR"]:[])];
    const rows=result.lines.map((x:any)=>[x.skuId,x.quantity,x.received,x.remaining,
      ...(valued?[x.unitCostPaise/100,x.unitCostPaise*x.quantity/100,x.invoiced,x.invoiceCostPaise==null?null:x.invoiceCostPaise/100]:[])]);
    const notes=result.receipts.map((x:any)=>[x.reference,x.at.toISOString(),x.sku,x.quantity,x.receiver]);
    const invoices=(result.splits??[]).flatMap((s:any)=>s.lines.map((x:any)=>[s.reference,s.invoiceDate,x.skuId,x.quantity,x.unitPaise/100,s.matched?"Matched":"Waiting"]));
    const reviews=result.corrections.map((x:any)=>[x.document,x.proposer,x.reason,x.reviewer,x.approved==null?"Pending":x.approved?"Approved":"Declined",x.decision]);
    const info=["Arrival "+new Date(result.expectedAt).toISOString(),"Revision "+result.version,
      ...(result.closure?[result.closure.actor,result.closure.closedAt,result.closure.reason]:[]),
      ...(valued?["Total INR "+(result.totalCostPaise/100).toFixed(2),"Invoice "+(result.invoice??(invoices.length?"split":"pending"))]:[])];
    res.set("Cache-Control","private, no-store");
    if(op==="purchaseExcel"){
      const book=new Excel.Workbook();
      for(const [name,data] of [["Order",[heading,info,columns,...rows]],
        ["Goods receipts",[["Reference","UTC","SKU","Units","Receiver"],...notes]],
        ...(valued?[["Split invoices",[["Reference","Date","SKU","Units","Unit INR","Status"],...invoices]],["Invoice reviews",[["Document","Proposer","Reason","Reviewer","Decision","Reason"],...reviews]]]:[])] as [string,any[][]][]){
        const sheet=book.addWorksheet(name);
        sheet.addRows(data);
        sheet.columns.forEach(c=>c.width=28);
      }
      res.attachment(result.reference+".xlsx");
      res.send(await book.xlsx.writeBuffer());
    }else{
      const doc=new PDFDocument({margin:36});
      res.type("application/pdf").set("Content-Disposition",'inline; filename="'+result.reference+'.pdf"');
      doc.pipe(res);
      doc.fontSize(16).text("Navin Bharati Book House").text(title);
      doc.fontSize(11).text(heading.slice(1).join("  /  ")).text(info.join("  /  ")).moveDown();
      for(const row of [columns,...rows,["Goods receipts"],["Reference","UTC","SKU","Units","Receiver"],...notes,...invoices,...reviews]){
        if(doc.y>700){doc.addPage();doc.fontSize(12).text(title+" / "+result.reference)}
        doc.fontSize(10).text(row.join("  |  ")).moveDown(.35);
      }
      doc.end();
    }
    return;
  }
  if (op === "pdf") {
    const doc = new PDFDocument();
    res.type("application/pdf");
    doc.pipe(res);
    doc
      .fontSize(18)
      .text("NAVIN BHARATI BOOK HOUSE")
      .fontSize(12)
      .text("Synthetic cash receipt / " + result.invoiceNumber)
      .text(result.receiptId);
    if (result.fulfilmentStatus === "CANCELLED")
      doc.text("Uncollected items cancelled. Cash refund INR " + (result.refundPaise / 100).toFixed(2) + ". No further pickup.");
    if (result.fulfilmentStatus === "PART_RELEASED")
      doc.text(
        "Part collected. Still reserved INR " +
          (result.pendingPaise / 100).toFixed(2) +
          ". No payment due.",
      );
    if (result.fulfilmentStatus === "RESERVED")
      doc.text("Paid and reserved. Await separate handover. No payment due.");
    if (result.outstandingLines?.length) {
      doc.text("Awaiting collection");
      for (const item of result.outstandingLines)
        doc.text(
          item.units +
            " x " +
            item.skuId +
            " - " +
            item.location +
            " - Ready " +
            item.ready +
            ", waiting " +
            item.waiting,
        );
      doc.text("Original purchase");
    }
    for (const g of result.groups)
      for (const x of g.items ?? [g])
        doc.text(
          [
            x.skuId,
            x.title,
            x.quantity,
            "x INR",
            (x.pricePaise / 100).toFixed(2),
            x.disposition,
            x.discountPaise
              ? "Discount INR " +
                (x.discountPaise / 100).toFixed(2) +
                " Net INR " +
                (x.netPaise / 100).toFixed(2)
              : "",
          ].join(" "),
        );
    for (const t of result.tenders ?? [])
      doc.text(
        "Paid " +
          t.kind +
          " INR " +
          (t.amountPaise / 100).toFixed(2) +
          (t.reference ? " Ref " + t.reference : ""),
      );
    doc.text("Total INR " + (result.totalPaise / 100).toFixed(2));
    doc.end();
  } else {
    const wb = new Excel.Workbook(),
      sheet = wb.addWorksheet("Invoices");
    sheet.addRow([
      "Number",
      "Location",
      "Posted",
      "Invoice paise",
      "Separate pickup",
    ]);
    for (const x of result.items)
      sheet.addRow([
        x.invoiceNumber,
        x.locationId,
        x.postedAt,
        x.totalPaise,
        x.separatePickup,
      ]);
    const controls = wb.addWorksheet("Control");
    for (const k of [
      "cashPaise",
      "cardPaise",
      "salesPaise",
      "costPaise",
      "reservedPickupPaise",
    ])
      controls.addRow([k, result[k]]);
    for (const [key,value] of Object.entries(result.supplier)) controls.addRow(["supplier."+key,value]);
    for (const [key,value] of Object.entries(result.bank)) controls.addRow(["bank."+key,value]);
    for (const [key,value] of Object.entries(result.physical)) controls.addRow(["physical."+key,value]);
    addRegisters(wb, result.register);
    res.attachment("controls.xlsx");
    res.send(await wb.xlsx.writeBuffer());
  }
}
