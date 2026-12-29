import PDFDocument from "pdfkit";
import {buffer} from "node:stream/consumers";
import type {Response} from "express";

// Only fixed labels are translated. Identifiers, names and ledger amounts stay intact.
const words={
  "HAND_OVER":["वितरण","বিতরণ"],
  "LATER":["बाद में वितरण","পরে বিতরণ"],
  "EXCLUDE":["शामिल नहीं","অন্তর্ভুক্ত নয়"],
  "School order cash receipt":["स्कूल ऑर्डर की नकद रसीद","স্কুলের অর্ডারের নগদ রসিদ"],
  "Sales invoice":["बिक्री का बिल","বিক্রয় বিল"],
  "Test":["परीक्षण","পরীক্ষা"],
  "Event":["आयोजन","অনুষ্ঠান"],
  "School event":["स्कूल आयोजन","স্কুলের অনুষ্ঠান"],
  "Collected":["प्राप्ति का समय","গ্রহণের সময়"],
  "Order":["ऑर्डर","অর্ডার"],
  "Receipt":["रसीद","রসিদ"],
  "Cash tendered":["दी गई नकदी","দেওয়া নগদ"],
  "Change returned":["लौटाए गए छुट्टे","ফেরত খুচরো"],
  "Net cash received":["प्राप्त शुद्ध नकदी","মোট প্রাপ্ত নগদ"],
  "Original payment only. Subsequent refunds are recorded separately.":["यह मूल भुगतान की रसीद है। बाद की धनवापसी अलग दर्ज होती है।","এটি মূল পেমেন্টের রসিদ। পরে ফেরত দেওয়া টাকা আলাদা নথিভুক্ত হয়।"],
  "Use the current pickup code for collection. Keep this receipt for enquiries.":["किताबें लेने के लिए मौजूदा वितरण कोड दिखाएँ। पूछताछ के लिए यह रसीद रखें।","বই নিতে বর্তমান সংগ্রহ কোড দেখান। প্রয়োজনে এই রসিদ রাখুন।"],
  "Cash refund":["नकद वापसी","নগদ ফেরত"],
  "Original cash received":["मूल नकद भुगतान","মূল নগদ পেমেন্ট"],
  "Original receipt":["मूल रसीद","মূল রসিদ"],
  "Paid":["भुगतान","পরিশোধ"],
  "Returned for uncollected items":["न लिए गए सामान की वापसी राशि","না নেওয়া সামগ্রীর ফেরত টাকা"],
  "Exchange against invoice":["मूल बिल पर बदलाव","মূল বিলের বদল"],
  "Return credit":["वापसी का समायोजन","ফেরতের সমন্বয়"],
  "Original invoice":["मूल बिल","মূল বিল"],
  "Issued":["जारी","ইস্যু"],
  "Original bill. Check order status for outstanding items.":["मूल बिल। बाकी सामान के लिए ऑर्डर की स्थिति देखें।","মূল বিল। বাকি সামগ্রীর জন্য অর্ডারের অবস্থা দেখুন।"],
  "Collection status before separate merchandise returns":["बाद में लौटाई गई किताबों से पहले की वितरण स्थिति","পরে বই ফেরত দেওয়ার আগের সংগ্রহের অবস্থা"],
  "Handed over":["दिया गया","দেওয়া হয়েছে"],
  "Pending":["बाकी","বাকি"],
  "Refunded":["धनवापसी","টাকা ফেরত"],
  "Paid and awaiting pickup":["भुगतान हो चुका है, वितरण बाकी है","দাম দেওয়া হয়েছে, সংগ্রহ বাকি"],
  "Uncollected items refunded":["न लिए गए सामान की धनवापसी","না নেওয়া সামগ্রীর টাকা ফেরত"],
  "Original purchase":["मूल खरीद","মূল ক্রয়"],
  "Uncollected items cancelled. Cash refund":["न लिया गया सामान रद्द। नकद वापसी","না নেওয়া সামগ্রী বাতিল। নগদ ফেরত"],
  "No further pickup.":["अब वितरण बाकी नहीं है।","আর কিছু সংগ্রহ করার নেই।"],
  "Part collected. Still reserved":["कुछ सामान मिला। शेष आरक्षित राशि","আংশিক সংগ্রহ। এখনও সংরক্ষিত"],
  "No payment due.":["भुगतान बाकी नहीं है।","কোনও টাকা বাকি নেই।"],
  "Paid and reserved. Await separate handover. No payment due.":["भुगतान और आरक्षण हो गया। अलग वितरण की प्रतीक्षा करें। भुगतान बाकी नहीं है।","দাম দেওয়া ও সংরক্ষণ হয়েছে। আলাদা বিতরণের জন্য অপেক্ষা করুন। টাকা বাকি নেই।"],
  "Awaiting collection":["वितरण बाकी","সংগ্রহ বাকি"],
  "Ready":["तैयार","প্রস্তুত"],
  "waiting":["प्रतीक्षारत","অপেক্ষায়"],
  "Discount":["छूट","ছাড়"],
  "Net":["शुद्ध राशि","নিট মূল্য"],
  "Total":["कुल","মোট"],
  "Cash refund confirmation":["नकद वापसी की पुष्टि","নগদ ফেরতের নিশ্চিতকরণ"],
  "Exchange receipt":["बदलाव की रसीद","বদলের রসিদ"],
  "Request":["अनुरोध","অনুরোধ"],
  "Location":["स्थान","স্থান"],
  "Returned":["लौटाया गया","ফেরত দেওয়া"],
  "Returned value":["वापसी का मूल्य","ফেরত সামগ্রীর মূল্য"],
  "Posted":["दर्ज","নথিভুক্ত"],
  "Approved cash exception":["स्वीकृत नकद अपवाद","অনুমোদিত নগদ ব্যতিক্রম"],
  "Independent payout verification recorded":["स्वतंत्र भुगतान सत्यापन दर्ज है","স্বতন্ত্র অর্থপ্রদান যাচাই নথিভুক্ত"],
  "Payout reference":["भुगतान संदर्भ","অর্থপ্রদানের সূত্র"],
  "Confirmed":["पुष्टि","নিশ্চিত"],
  "Replacement":["बदले में दिया गया","বদলে দেওয়া"],
  "New invoice":["नया बिल","নতুন বিল"],
  "Even exchange":["बराबर मूल्य का बदलाव","সমমূল্যের বদল"],
  "Cash collected":["प्राप्त नकदी","প্রাপ্ত নগদ"],
  "Cash refunded":["लौटाई गई नकदी","ফেরত নগদ"],
  "Cash refund reference":["नकद वापसी संदर्भ","নগদ ফেরতের সূত্র"],
  "Change":["छुट्टे","খুচরো"],
  "Replacement value":["बदले के सामान का मूल्य","বদলে দেওয়া সামগ্রীর দাম"],
  "Net cash collected":["प्राप्त शुद्ध नकदी","নিট নগদ আদায়"],
  "Cash paid to customer":["ग्राहक को दी गई नकदी","ক্রেতাকে দেওয়া নগদ"],
  "Even exchange. No cash collected or paid.":["बराबर मूल्य का बदलाव। नकदी का लेनदेन नहीं हुआ।","সমমূল্যের বদল। নগদ লেনদেন হয়নি।"],
  "Tendered":["दिया गया","দেওয়া হয়েছে"],
  "Ref":["संदर्भ","সূত্র"],
  "CASH":["नकद","নগদ"],
  "CARD":["कार्ड","কার্ড"],
} as const;
type Label=keyof typeof words;
export type PrintLanguage="en"|"hi"|"bn";

// Keep each Indic run together so the embedded font can shape joined glyphs.
const graphemes=new Intl.Segmenter("en",{granularity:"grapheme"});
const runs=(s:string)=>s.match(/[\u0900-\u097f\u200c\u200d]+|[\u0980-\u09ff\u200c\u200d]+|[^\u0900-\u09ff\u200c\u200d]+/gu)??[];
function font(s:string){
  if(/[\u0980-\u09ff]/u.test(s))return "packages/print/fonts/NotoSansBengali-Regular.ttf";
  if(/[\u0900-\u097f]/u.test(s))return "packages/print/fonts/NotoSansDevanagari-Regular.ttf";
  return "Helvetica";
}
// Break before starting a marked span. A span split across pages repeats its
// ActualText in PDF readers, even though the visible words appear only once.
export function line(doc:PDFKit.PDFDocument,text:string,compact=false){
  const {left,right,bottom}=doc.page.margins;
  const width=doc.page.width-left-right;
  const ascent=doc.font("Helvetica").currentLineHeight();
  // Short counter receipts fit phone previews. Preserve the extra space for
  // shaped Indic glyphs, including mixed-script product titles.
  const step=compact && !/[\u0900-\u09ff]/u.test(text)
    ? Math.ceil(ascent*1.1) : Math.ceil(ascent*1.4)+2;
  const measure=(s:string)=>runs(s).reduce((n,r)=>n+doc.font(font(r)).widthOfString(r),0);
  const space=measure(" ");
  function place(value:string){
    if(doc.y+step>doc.page.height-bottom)doc.addPage();
    const y=doc.y;
    let x=left;
    const mixed=/[\u0900-\u09ff]/u.test(value);
    if(mixed)doc.markContent("Span",{actual:value});
    for(const run of runs(value)){
      doc.font(font(run)).text(run,x,y+ascent,{lineBreak:false,baseline:"alphabetic"});
      x+=doc.widthOfString(run);
    }
    if(mixed)doc.endMarkedContent();
    doc.x=left;
    doc.y=y+step;
  }
  let current="",used=0;
  for(const word of text.trim().split(/\s+/u)){
    const length=measure(word);
    if(current && used+space+length>width){place(current);current="";used=0}
    if(length>width){
      for(const {segment} of graphemes.segment(word)){
        const w=measure(segment);
        if(current && used+w>width){place(current);current="";used=0}
        current+=segment;
        used+=w;
      }
    }else{
      used+=length+(current?space:0);
      current+=(current?" ":"")+word;
    }
  }
  if(current)place(current);
}
export async function printSale(op:string,r:any,res:Response,lang:PrintLanguage){
  const cash=op==="guestReceipt"||op==="stationReceipt";
  const doc=new PDFDocument({size:cash?"A5":"A4",margin:36,lang});
  const bytes=buffer(doc);
  const tr=(key:Label)=>lang==="en"?key:words[key][lang==="hi"?0:1];
  const amount=(p:number)=>"INR "+(p/100).toFixed(2);
  const when=(v:string)=>new Date(v).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})+" IST";
  const row=(...parts:(number|string)[])=>line(doc,parts.join(" "),op==="pdf" && lang==="en");
  const field=(key:Label,value:string|number="")=>row(tr(key),value);
  const heading=(key:Label,ref?:string)=>{
    doc.fontSize(16).fillColor("#133f4e");
    row("NAVIN BHARATI BOOK HOUSE");
    doc.fontSize(13);
    const test=process.env.APP_ENV!=="production";
    row((test?tr("Test")+" ":"")+(test && lang==="en"?tr(key).toLowerCase():tr(key))+(ref!=null?" / "+ref:""));
    doc.moveDown(.45).fillColor("#17222a").fontSize(10);
  };
  if(cash){
    heading("School order cash receipt");
    field("Event",r.location);
    field("Collected",when(r.at));
    field("Order",r.orderId);
    field("Receipt",r.receiptId);
    doc.moveDown().fontSize(12);
    field("Cash tendered",amount(r.tenderPaise));
    field("Change returned",amount(r.changePaise));
    field("Net cash received",amount(r.amountPaise));
    doc.moveDown().fontSize(10);
    field("Original payment only. Subsequent refunds are recorded separately.");
    field("Use the current pickup code for collection. Keep this receipt for enquiries.");
  }else if(op==="returnVoucher"){
    const confirmed=r.state==="CONFIRMED";
    heading(confirmed?"Cash refund confirmation":"Exchange receipt");
    field("Request",r.id);
    field("Location",r.loc);
    field("Original invoice",r.invoice);
    field("Original receipt",r.receipt);
    field("Returned",r.qty+" x "+r.sku);
    field("Returned value",amount(r.refundPaise));
    field("Posted",when(r.posted));
    if(r.exceptionReference)field("Approved cash exception",r.exceptionReference);
    if(r.attestationApproved)field("Independent payout verification recorded");
    if(confirmed){
      field("Payout reference",r.reference);
      field("Confirmed",when(r.recorded));
    }else{
      field("Replacement",r.qty+" x "+r.replacement);
      field("New invoice",r.replacementInvoice);
      if(!r.differencePaise)field("Even exchange");
      else field(r.differencePaise>0?"Cash collected":"Cash refunded",amount(Math.abs(r.differencePaise)));
      if(r.reference)field("Cash refund reference",r.reference);
    }
    if(r.cashReceivedPaise!=null){
      field("Cash tendered",amount(r.cashReceivedPaise));
      field("Change",amount(r.changePaise));
    }
  }else{
    if(op==="guestBill" && r.refund){
      for(const refund of r.refunds){
        heading("Cash refund",refund.caseId);
        field("School event",r.eventId);
        field("Order",r.orderId);
        field("Original receipt",r.receiptId);
        field("Paid",when(refund.paid));
        field("Returned for uncollected items",amount(refund.amountPaise));
        doc.moveDown();
      }
      if(r.invoiceNumber){field("Original invoice",r.invoiceNumber);doc.addPage()}
      else if(r.statement){
        field("Original cash received", amount(r.paidPaise));
        field("Uncollected items refunded", amount(r.statement.refunded));
        field("Paid and awaiting pickup", amount(r.statement.awaiting));
      }
    }
    if(!r.refund || r.invoiceNumber){
      heading("Sales invoice",r.invoiceNumber);
      field("Receipt",r.receiptId);
      if(op==="guestBill"){
        field("School event",r.eventId);
        field("Order",r.orderId);
        field("Issued",when(r.postedAt));
        field("Original bill. Check order status for outstanding items.");
      }
      if(r.statement){
        const s=r.statement;
        doc.moveDown();
        field("Collection status before separate merchandise returns");
        for(const item of s.lines)row(item.sku,tr("Handed over"),item.issued,tr("Pending"),item.pending,tr("Refunded"),item.cancelled);
        field("Handed over",amount(s.collected));
        field("Paid and awaiting pickup",amount(s.awaiting));
        field("Uncollected items refunded",amount(s.refunded));
        doc.moveDown();
        field("Original purchase");
      }
      if(r.fulfilmentStatus==="CANCELLED")row(tr("Uncollected items cancelled. Cash refund"),amount(r.refundPaise)+".",tr("No further pickup."));
      if(r.fulfilmentStatus==="PART_RELEASED")row(tr("Part collected. Still reserved"),amount(r.pendingPaise)+".",tr("No payment due."));
      if(r.fulfilmentStatus==="RESERVED")field("Paid and reserved. Await separate handover. No payment due.");
      if(r.outstandingLines?.length){
        field("Awaiting collection");
        for(const item of r.outstandingLines)row(item.units,"x",item.skuId,"-",item.location,"-",tr("Ready"),item.ready,tr("waiting"),item.waiting);
        field("Original purchase");
      }
      for(const g of r.groups)for(const x of g.items??[g]){
        row(x.skuId,x.title??"",x.quantity,"x",amount(x.pricePaise),["HAND_OVER","LATER","EXCLUDE"].includes(x.disposition)?tr(x.disposition):x.disposition??"",
          x.discountPaise?tr("Discount")+" "+amount(x.discountPaise)+" "+tr("Net")+" "+amount(x.netPaise):"");
      }
      if(r.exchange){
        const x=r.exchange;
        field("Exchange against invoice",x.original);
        field("Return credit",amount(x.credit));
        if(x.difference>0){
          if(x.tendered!=null){field("Cash tendered",amount(x.tendered));field("Change returned",amount(x.returned))}
          field("Net cash collected",amount(x.difference));
        }else if(x.difference<0){
          field("Cash paid to customer",amount(-x.difference));
          if(x.reference)field("Payout reference",x.reference);
        }else field("Even exchange. No cash collected or paid.");
      }else for(const t of r.tenders??[]){
        row(tr(t.kind==="CASH"&&r.changePaise?"Tendered":"Paid"),t.kind==="CASH"||t.kind==="CARD"?tr(t.kind):t.kind,amount(t.amountPaise),t.reference?tr("Ref")+" "+t.reference:"");
      }
      if(r.changePaise)field("Change returned",amount(r.changePaise));
      doc.moveDown(.5).fontSize(13);
      field(r.exchange?"Replacement value":"Total",amount(r.totalPaise));
    }
  }
  doc.end();
  res.set("Cache-Control","private, no-store").set("Content-Language",lang).type("application/pdf");
  if(op==="pdf"){
    const disposition=res.req.query.download==="1"?"attachment":"inline";
    res.set("Content-Disposition",disposition+'; filename="receipt-'+r.invoiceNumber+'.pdf"');
  }
  res.send(await bytes);
}
