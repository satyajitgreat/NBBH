import {returnCost} from "./costing.js";
import {booksWorkbook} from "./books.js";
import {reverseCommission} from "./accounting.js";
import { returnValue } from "../../packages/discount.js";
import { registerData, addRegisters } from "./register.js";
import {bankTotals} from "./bank.js";
import { type DB, digest, uuid, check } from "./core.js";
import { assess, parseTitles, publishTitles } from "./catalogue.js";
import Excel from "exceljs";
import PDFDocument from "pdfkit";
import { buffer } from "node:stream/consumers";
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
coalesce((select json_agg(y) from (select id,loc,uid cashier,closed,counted::float8, (expected-counted)::float8 shortage from drawer_control s where counted is not null order by closed desc,id)y),'[]') counts from journal`);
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
        await all("select * from event_cost_results order by loc"),
    };
  if (op === "audit")
    return {
      items: await all(
        "select actor,role,op,ref,outcome,at from audit order by id desc limit 100",
      ),
    };
  let batch;
  if (op === "publisherDirectory")
    return {items:await all(`select p.id,n.name,n.batch,n.reviewer,n.created,
      count(k.sku)::int titles,count(k.sku) filter(where k.cost is null or k.barcode is null)::int incomplete
      from publishers p left join publisher_profiles n on n.publisher=p.id
      left join products k on k.publisher=p.id group by p.id,n.publisher
      order by n.name nulls last,p.id`)};
  if (op === "checkImport") {
    const row=await one(`select r.version,r.items from imports i join import_revisions r on r.batch=i.id
      where i.id=$1 and i.posted is null order by r.version desc limit 1`,id);
    check(row,"STALE_VERSION",412);
    const {completed,...review}=await assess(db,row.items,row.version);
    return {...review,rows:row.items};
  }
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
    const rows = parseTitles(b.csv,a.role==="ADMIN",batch?.items);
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
    await publishTitles(db,batch.items,id,v,a.uid,b.reviewKey);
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
  await reverseCommission(db,i.loc,f);
  await post(i.loc, id, "Sales", "Cash", Number(f.amount));
  await returnCost(db,i.loc,f,prior.n);
  await all("update refunds set approved=$2 where id=$1", id, a.uid);
  return { id, state: "REFUNDED" };
}
export async function sendFile(op: string, result: any, res: Response) {
  if(op==="schoolExcel"||op==="profitExcel"){
    res.set("Cache-Control","no-store");
    res.attachment(op==="profitExcel"?"school-profit.xlsx":"school-register.xlsx");
    res.send(await result.xlsx.writeBuffer());return;
  }
  if(op==="financialExcel"){
    res.set("Cache-Control","no-store");
    res.attachment("financial-books.xlsx");
    res.send(await booksWorkbook(result).xlsx.writeBuffer());return;
  }
  if(op==="settlementExcel"){
    const x=result,title=x.kind==="NOTE"?"Customer credit note":x.kind==="RECEIPT"?"Payment receipt":"Balance allocation";
    const book=new Excel.Workbook(),sheet=book.addWorksheet(title);
    const applied=x.allocations.reduce((n:number,s:any)=>n+s.amountPaise,0);
    sheet.addRows([
      ["NAVIN BHARATI BOOK HOUSE",title,x.number],
      ["Customer",x.debtor],["Reference",x.reference],["Posted UTC",x.posted.toISOString()],
      ...(x.source?[["Original credit or payment",x.source]]:[]),
      ...(x.invoice?[["Adjusted invoice",x.invoice],["SKU","Credit INR"],...x.lines.map((l:any)=>[l.skuId,l.amountPaise/100])]:[]),
      ["Amount INR",x.amountPaise/100],
      ["Invoice","Applied INR"],...x.allocations.map((s:any)=>[s.reference,s.amountPaise/100]),
      ["Total applied INR",applied/100],
      ...(x.kind==="APPLY"?[]:[["Unapplied at issue INR",(x.amountPaise-applied)/100]]),
      ...(x.kind==="RECEIPT"&&x.principalPaise<x.amountPaise?[
        ["Principal reversed INR",(x.amountPaise-x.principalPaise)/100],
        ["Remaining principal INR",x.principalPaise/100],
        ["Currently unapplied INR",x.remainingPaise/100],
        ["Above allocations are as originally issued."],
      ]:[]),
      ...(x.kind==="NOTE"?[["Commercial adjustment only. No cash refund or goods receipt."]]:[])
    ]);
    sheet.columns.forEach(c=>{c.width=36;c.alignment={wrapText:true}});
    sheet.getRow(1).font={bold:true};
    sheet.pageSetup={fitToPage:true,fitToWidth:1,fitToHeight:0};
    res.attachment(x.number+".xlsx");res.send(await book.xlsx.writeBuffer());return;
  }
  if(op==="creditPickExcel"||op==="challanExcel"){
    const pick=op==="creditPickExcel",d=result.detail;
    const book=new Excel.Workbook(),sheet=book.addWorksheet(pick?"Picking list":"Delivery challan");
    const number=(pick?"PICK-":"DC-")+result.number+(pick?"":"-"+result.version);
    sheet.addRows([
     ["NAVIN BHARATI BOOK HOUSE",pick?"Picking list":"Delivery challan",number],
     ["Customer",d.debtor,"PO",result.customer_order],
     ["Quote","QUOTE-"+result.number,"Channel",d.channel,"Fulfilment",d.stockFrom??(d.channel==="ROUTED"?"Publisher direct":"shop")],
     pick?[d.stockFrom??"Shop","Remaining reserved copies","Check live balance before issue"]:["Invoice reference",result.reference,"Delivery proof",result.proof],
     ["SKU","Title","Units"],
     ...result.lines.map((l:any)=>[l.sku,d.titles.find((x:any)=>x.sku===l.sku)?.title,l.quantity]),
     ["Total units","",result.lines.reduce((n:number,l:any)=>n+l.quantity,0)],
     ...result.cartons.flatMap((c:any)=>[["Carton",c.reference],...c.lines.map((l:any)=>[l.skuId,d.titles.find((p:any)=>p.sku===l.skuId)?.title,l.quantity])]),
     ["Prepared by","",pick?"Checked by":"Received by"]
    ]);
    sheet.columns.forEach((col,i)=>{col.width=i===1?45:30;col.alignment={wrapText:true}});
    sheet.getRow(1).font={bold:true};
    sheet.pageSetup={orientation:"landscape",fitToPage:true,fitToWidth:1,fitToHeight:0};
    res.attachment(number+".xlsx");res.send(await book.xlsx.writeBuffer());return;
  }
  if(op==="creditQuoteExcel"||op==="packingSlipExcel"){
    const pack=op==="packingSlipExcel",d=result.detail;
    const book=new Excel.Workbook(),sheet=book.addWorksheet(pack?"Packing slip":"Quotation");
    const number=(pack?"PACK-":"QUOTE-")+result.number;
    sheet.addRows([
      ["NAVIN BHARATI BOOK HOUSE",pack?"Packing slip":"Quotation",number],
      ["Reference",result.reference,"Revision",result.version,"Status",result.state],
      ["Created UTC",result.created.toISOString(),"Valid until UTC",result.expires.toISOString()]
    ]);
    if(pack){
      sheet.addRows([...(d.plans??[d]).flatMap((p:any)=>[["Location",result.loc,"Recipe",p.recipeId],
        ["Target",p.target,"Already sealed",p.sealed,"To pack",p.quantity]]),
        ["SKU","Title","Edition","Required","Free at request","Other plans"],
        ...d.components.map((c:any)=>[c.skuId,c.title,c.edition,c.required,c.free,c.allocated]),
        ["Bag identifiers","Recipe"],...result.labels.map((x:any)=>[x.bag,x.recipe]),
        ["Check the current request and independent inspection before release."]]);
    }else{
      sheet.addRows([["Customer",d.debtor,"Due date",d.dueDate],
        ["Terms",result.reason,"Source",d.stockFrom??(d.channel==="ROUTED"?"Publisher direct":"shop")],["SKU","Quantity","Unit INR","Line INR","Title"],
        ...d.lines.map((l:any)=>[l.skuId,l.quantity,l.unitPaise/100,l.unitPaise*l.quantity/100,d.titles.find((p:any)=>p.sku===l.skuId)?.title]),
        ["Total INR",d.invoice/100],["Subject to stock availability and credit approval."]]);
    }
    sheet.columns.forEach((col,i)=>{col.width=i===1?42:29;col.alignment={wrapText:true}});
    sheet.getRow(1).font={bold:true};
    sheet.pageSetup={orientation:"landscape",fitToPage:true,fitToWidth:1,fitToHeight:0};
    res.attachment(number+".xlsx");res.send(await book.xlsx.writeBuffer());return;
  }
  if(op==="requisitionPdf"||op==="requisitionExcel"){
    const x=result,h=x.snapshot;
    const rows=[
      ["NAVIN BHARATI BOOK HOUSE","Internal requisition",x.ref,"Version",x.version],
      ["Generated IST",x.generated,"State",x.state],
      ["Draft",x.draft,"Revision",x.revision,"Updated UTC",h.updated],
      [x.stale&&["SUBMITTED","APPROVED"].includes(x.state)?"STALE - DO NOT CONVERT":"Check current revision before acting"],
      ["Source",x.publisher??"warehouse","Destination",x.destination],
      ["Expected UTC",x.expected_at.toISOString(),"Needed UTC",x.needed_by.toISOString()],
      ["SKU",x.sku,x.title],
      ["At submission","Usable",x.evidence.free,"Committed",x.evidence.committed,"Other inbound",x.evidence.legacyInbound],
      ["Target",x.settings?.target??"Unknown","Pack",x.settings?.pack??"Unknown","Minimum",x.settings?.minimum??"Unknown"],
      ["Need",h.need,"Timely",h.timely,"Uncertain",h.uncertain],
      ["Transfer",h.transfer,"Purchase",h.purchase,"Excess",h.purchase==null?"Unknown":h.purchase+h.transfer-h.need],
      [x.kind,"Requested copies",x.quantity,"Received",x.received,"Open",x.cancelled_at?0:(x.amended??x.quantity)-x.received],
      ...(x.amended?[["Current order",x.cancelled_at?"CANCELLED":x.amended,"Current arrival UTC",x.revised_eta.toISOString()]]:[]),
      ...(x.unit_cost?[["Unit INR",Number(x.unit_cost)/100,"Total INR",Number(x.unit_cost)*x.quantity/100]]:[]),
      ["Linked document",x.document??"None"],
      ["Latest draft",x.current_revision,"Transfer",x.current_transfer,"Purchase",x.current_purchase],
      ["Latest timely",x.current_timely,"Latest uncertain",x.current_uncertain],
      ["Incoming at submission","Reference","Remaining","Expected UTC"],
      ...x.evidence.incoming.map((i:any)=>[i.kind,i.reference,i.remaining,i.expected_at]),
      ["Last ten movements at submission","Source","Units","Held change"],
      ...x.evidence.movements.map((m:any)=>[m.id,m.source,m.units,m.held]),
      ["State","Reviewer or maker","UTC","Reason"],
      ...x.events.map((e:any)=>[e.state,e.actor,e.posted.toISOString(),e.reason])
    ];
    if(op==="requisitionExcel"){
      const wb=new Excel.Workbook(),sheet=wb.addWorksheet("Requisition");
      for(const row of rows)sheet.addRow(row);
      sheet.columns.forEach((col,i)=>{col.width=i===3?50:28;col.alignment={wrapText:true}});
      res.attachment(x.ref+".xlsx");res.send(await wb.xlsx.writeBuffer());
    }else{
      const doc=new PDFDocument({margin:40});
      res.attachment(x.ref+".pdf");doc.pipe(res);
      for(const row of rows){
        const text=row.map((value:unknown)=>/[^\x20-\x7e]/.test(String(value))?"[See Excel for multilingual text]":value).join("  |  ");
        if(doc.y+doc.heightOfString(text)>740)doc.addPage().fontSize(11).text(x.ref+" / revision "+x.revision);
        doc.fontSize(10).text(text).moveDown(.45);
      }
      doc.end();
    }
    return;
  }
  if(op==="purchasePdf"||op==="purchaseExcel"){
    const valued=result.totalCostPaise!==undefined;
    const title=result.closure?"CLOSED DRAFT • NOT PLACED":result.state==="CANCELLED"?"CANCELLED - DO NOT RECEIVE":!result.approver?"DRAFT • NOT PLACED":valued?"Purchase order • Internal copy":"Warehouse receiving list";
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
    // Complete the small receipt before sending headers, so the browser gets
    // the exact byte count and generation errors cannot look like a partial PDF.
    const bytes = buffer(doc);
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
          (t.kind === "CASH" ? "Tendered " : "Paid ") +
          t.kind +
          " INR " +
          (t.amountPaise / 100).toFixed(2) +
          (t.reference ? " Ref " + t.reference : ""),
      );
    doc.text("Total INR " + (result.totalPaise / 100).toFixed(2));
    if (result.tenders?.some((t: any) => t.kind === "CASH") || result.changePaise > 0)
      doc.text("Change returned INR " + (result.changePaise / 100).toFixed(2));
    doc.end();
    const disposition = res.req.query.download === "1" ? "attachment" : "inline";
    res.type("application/pdf")
      .set("Content-Disposition", disposition + '; filename="receipt-' + result.invoiceNumber + '.pdf"')
      .send(await bytes);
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
