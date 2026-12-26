import type Excel from "exceljs";
import type { DB } from "./core.js";
import {openPayments} from "./bank.js";
import {deliveryRegister,addDeliveryRegister} from "./deliveryRegister.js";
export async function registerData(db: DB) {
  const tickets = await db.all(
    `select i.loc,to_char(coalesce(s.issued_at,i.at) at time zone 'Asia/Kolkata','YYYY-MM-DD') as "day",i.number,i.items,o.detail from invoices i join events e on e.id=i.loc left join orders o on o.id::text=i.intent left join pos_pickups p on p.invoice=i.id left join pos_issues s on s.invoice=i.id where p.invoice is null or (s.invoice is not null and not exists(select from pos_releases where invoice=i.id))
union all select i.loc,to_char(x.issued_at at time zone 'Asia/Kolkata','YYYY-MM-DD'),i.number,x.items,null::jsonb from pos_releases x join invoices i on i.id=x.invoice join events e on e.id=i.loc order by 2,3`,
  );
  const bags = await db.all(
    `select b.id, r.detail->>'classLabel' label from bags b join recipes r on b.recipe=r.id`,
  );
  const collections = await db.all(
          `select loc,to_char(receipts.at at time zone 'Asia/Kolkata','YYYY-MM-DD') as "day",receipts.id,(amount-card) amount from receipts join events e on e.id=receipts.loc order by receipts.at`,
  );
  const returns = await db.all(
    `select loc,number,f.sku,f.qty,f.amount,f.payment_shift,f.refund_shift,f.approved from return_drawers f join invoices i on f.invoice=i.id where approved is not null`,
  );
  return {
    deliveries:await deliveryRegister(db),
    dockIssues:await db.all("select * from dock_issue_lines order by checked_at,carton,line_no"),
    waybills:await db.all(`select l.id,p.destination,p.reference,l.carrier,l.lr,l.mode,l.cartons,l.eta,l.effective_eta,l.updated_by,l.update_reason,
      (select count(*)::int from dock_cartons c join dock_checks x on c.id=x.carton where c.load_id=l.id) checked
      from current_loads l join procurement p on p.id=l.purchase_id order by l.effective_eta,l.id`),
    supplierBalances:await db.all("select publisher,reference,invoice,billed,credited,paid,balance from purchase_balances order by publisher,reference"),
    bankEvidence:await db.all(`select d.*,to_char(d.value_date,'YYYY-MM-DD') day_ist,s.reason import_note from supplier_bank_status d join supplier_statements s on d.statement_id=s.id order by d.imported,d.reference,d.id`),
    bankUnmatched:await db.all(openPayments),
    shortageDrafts: await db.all(
      `select s.*,p.target,p.pack,p.minimum_order,p.needed_by,p.plan_version current_plan,
          b.title,coalesce(x.units-x.held,0) usable,coalesce(d.waiting,0) committed,
          p.inbound+coalesce(i.timely,0)::int current_inbound,coalesce(i.uncertain,0)::int current_uncertain,
          to_char(now() at time zone 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') generated
       from shortages s join policy p using(loc,sku) join products b using(sku)
       left join stock x using(loc,sku) left join backorder_demand d using(loc,sku)
       left join lateral (
         select sum(remaining) filter(where expected_at between now() and p.needed_by) timely,
          sum(remaining) filter(where expected_at<now() or p.needed_by is null or expected_at>p.needed_by) uncertain
         from incoming_lines where destination=s.loc and sku=s.sku
       ) i on true order by s.loc,s.sku`),
    incoming: await db.all(
      `select i.*,s.id,s.revision,p.needed_by,
        case when expected_at<now() then 'OVERDUE' when p.needed_by is null then 'NO DEADLINE'
          when expected_at>p.needed_by then 'LATE' else 'TIMELY' end status
       from incoming_lines i left join policy p on (p.loc,p.sku)=(i.destination,i.sku)
       left join shortages s on (s.loc,s.sku)=(i.destination,i.sku)
       order by i.destination,i.sku,i.expected_at,i.reference`),
    reviews: await db.all(
      `select i.number,i.loc,w.due_at,w.escalate_at,case when b.cancelled then 'CANCELLED' when b.complete then 'COLLECTED' else w.priority end state,b.outstanding,w.reviewer,w.note,w.reviewed_at from pickup_watch w join invoices i on i.id=w.invoice join pickup_balances b using(invoice) order by w.due_at`,
    ),
    notes: await db.all(
      `select i.number,r.* from pickup_reviews r join invoices i on i.id=r.invoice order by r.reviewed_at`,
    ),
    allocations: await db.all(
      `select i.number,r.loc,r.sku,x.units,x.source,x.allocated_at from pos_allocations x join pos_reservations r using(invoice,line_no) join invoices i on i.id=x.invoice order by x.id`,
    ),
    releases: await db.all(
      `select i.number,x.version,x.issued_by,x.issued_at,x.amount,x.remaining,r.sku,l.units from pos_releases x join invoices i on i.id=x.invoice join pos_release_lines l using(invoice,version) join pos_reservations r using(invoice,line_no) order by x.issued_at,l.line_no`,
    ),
    pickups:
      await db.all(`select i.number,i.loc,i.uid,p.created,i.total,r.sku,r.units,r.issued,r.allocated,r.loc bin,s.issued_by,s.issued_at,c.cancelled_at,c.amount::float8 "refundPaise"
    from pos_pickups p join invoices i on i.id=p.invoice join pickup_readiness r on r.invoice=i.id left join pos_issues s on s.invoice=i.id left join pos_cancellations c on c.invoice=p.invoice order by p.created,r.line_no`),
    cancellations: await db.all(
      `select i.number,i.loc,p.created,c.cancelled_at,c.cancelled_by,c.reason,c.amount,c.version,c.request,d.reviewer,d.decided_at,d.reason decision_reason,i.shift payment_shift,c.shift paying_shift from pos_cancellations c join invoices i on i.id=c.invoice join pos_pickups p using(invoice) left join pickup_refund_decisions d on d.request=c.request order by c.cancelled_at`,
    ),
    drawers:await db.all(`select s.id,s.uid,s.loc,s.opening,s.counted,
      coalesce((select sum(amount-card) from receipts where shift=s.id),0) gross,
      coalesce((select sum(f.amount) from return_drawers f where f.refund_shift=s.id and f.approved is not null),0) returns,
      coalesce((select sum(c.amount) from pos_cancellations c where c.shift=s.id),0) cancelled
      from shifts s order by s.started,s.id`),
    tickets,
    bags,
    collections,
    returns,
    trade: await db.all(
      "select * from exposure where confirmed_by is not null",
    ),
  };
}
export function addRegisters(wb: Excel.Workbook, data: any) {
  const tab = (name: string, columns: string[]) => {
    const w = wb.addWorksheet(name);
    w.addRow(columns);
    w.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    w.getRow(1).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF075840" },
    };
    w.columns.forEach((x) => (x.width = 18));
    return w;
  };
  addDeliveryRegister(tab,data.deliveries);
  const carriers=tab("Carrier arrivals",["Site","Carrier","LR","Purchase","Handover","Cartons","Checked","Unchecked","Original ETA IST","Latest ETA IST","Last update by","Reason","Load ID"]);
  const ist=(t:Date)=>new Date(t.getTime()+19800000).toISOString().slice(0,16).replace("T"," ");
  for(const x of data.waybills) carriers.addRow([x.destination,x.carrier,x.lr,x.reference,x.mode,x.cartons,x.checked,x.cartons-x.checked,ist(x.eta),ist(x.effective_eta),x.updated_by,x.update_reason,x.id]);
  const dockCases=tab("Carton exceptions",["Site","Carrier","LR","Carton","Line","PO","Publisher","Reported UTC","Reported by","Issue","Set aside","Returned","Received on recount","Open","Awaiting review","Carton ID"]);
  const dockHistory=tab("Carton decisions",["Carton ID","Line","Action","Copies","SKU","Evidence","Submitted by","Reason","Submitted UTC","Decision","Reviewer","Reason for decision","Reviewed UTC","Receipt"]);
  for(const x of data.dockIssues) {
    dockCases.addRow([x.loc,x.carrier,x.lr,x.ordinal,x.line_no,x.purchase_ref,x.publisher,x.checked_at.toISOString(),x.reported_by,x.description,x.quantity,x.resolved-x.recounted,x.recounted,x.remaining,x.pending,x.carton]);
    for(const h of x.history)dockHistory.addRow([x.carton,x.line_no,h.action,h.quantity,h.skuId,h.reference,h.actor,h.reason,
      new Date(h.created).toISOString(),h.approved===null?"Pending":h.approved?"Accepted":"Declined",h.reviewer,h.decision,h.decided?new Date(h.decided).toISOString():null,h.receipt]);
  }
  const balances=tab("Supplier balances",["Publisher","PO reference","Invoice","Billed INR","Credits INR","Paid or allocated INR","Balance INR"]);
  for(const x of data.supplierBalances)balances.addRow([x.publisher,x.reference,x.invoice,Number(x.billed)/100,Number(x.credited)/100,Number(x.paid)/100,Number(x.balance)/100]);
  const bank=tab("Supplier bank",["Statement","Reference","Date IST","Publisher","Invoice","Debit INR","ERP INR","Status","Imported by","Import note","Proposed by","Approved by","Reviewed by","Review UTC","Review note","Payment invoices","Invoice source"]);
  for(const x of data.bankEvidence)bank.addRow([x.statement_ref,x.reference,x.day_ist,x.publisher,x.invoice,Number(x.amount)/100,
    x.posted_amount===null?null:Number(x.posted_amount)/100,x.state,x.importer,x.import_note,x.proposer,x.approver,x.reviewer,x.reviewed?.toISOString(),x.reason,x.ledger_invoice,x.document_source]);
  const open=tab("Unmatched payments",["Reference","Publisher","Invoice","ERP INR"]);
  for(const x of data.bankUnmatched)open.addRow([x.reference,x.publisher,x.invoice,x.amountPaise/100]);
  for(const sheet of [balances,bank,open,dockCases,dockHistory,carriers]){
    sheet.views=[{state:"frozen",ySplit:1}];
    sheet.autoFilter={from:{row:1,column:1},to:{row:1,column:sheet.columnCount}};
    sheet.columns.forEach((col,i)=>{
      const title=String(sheet.getCell(1,i+1).value);
      col.width=title.includes("note")?50:24;
      if(title.endsWith("INR"))col.numFmt='#,##0.00;[Red]-#,##0.00;0.00';
    });
  }
  const drafts=tab("Restock drafts",["Draft","Revision","Generated IST","Last change UTC","Location","SKU","Title",
    "Usable","Promised","Timely","Uncertain","Target","Need","Transfer","Minimum","Pack","Purchase","Excess","Projected free","Status","Needed UTC"]);
  drafts.views=[{state:"frozen",ySplit:1,xSplit:2}];
  drafts.getColumn(7).width=34;
  for(const r of data.shortageDrafts){
    const net=r.usable+Number(r.current_inbound)-Number(r.committed);
    const stale=r.current_plan!==r.plan_version || r.timely!==r.current_inbound ||
      r.uncertain!==r.current_uncertain || (r.target!=null && Math.max(0,r.target-net)!==r.need);
    const ready=!stale && r.target!=null && r.purchase!=null;
    drafts.addRow([r.id,r.revision,r.generated,r.updated,r.loc,r.sku,r.title,r.usable,Number(r.committed),
      r.current_inbound,r.current_uncertain,r.target,stale?null:r.need,ready?r.transfer:null,r.minimum_order,r.pack,
      ready?r.purchase:null,ready?r.purchase+r.transfer-r.need:null,ready?net+r.transfer+r.purchase:null,
      stale?"REFRESH":ready?"DRAFT ONLY":"SET TARGET",r.needed_by]);
  }
  const incoming=tab("Incoming supply",["Draft","Revision","Location","SKU","Source","Reference","Remaining","Due UTC","Needed UTC","Timing"]);
  for(const r of data.incoming)incoming.addRow([r.id,r.revision,r.destination,r.sku,r.kind,r.reference,r.remaining,r.expected_at,r.needed_by,r.status]);
  const drawers=tab("Drawer control",["Shift","Location","Cashier","Opening INR","Cash receipts INR","Returns INR","Pickup refunds INR","Expected INR","Counted INR","Shortage INR"]);
  for(const row of data.drawers) {
    const expected=Number(row.opening)+Number(row.gross)-Number(row.returns)-Number(row.cancelled);
    drawers.addRow([row.id,row.loc,row.uid,Number(row.opening)/100,Number(row.gross)/100,
      Number(row.returns)/100,Number(row.cancelled)/100,expected/100,
      row.counted===null?null:Number(row.counted)/100,row.counted===null?null:(expected-Number(row.counted))/100]);
  }
  const watch = tab("Pickup review", [
    "Invoice",
    "Location",
    "Review UTC",
    "Escalation UTC",
    "Status",
    "Balance INR",
    "Reviewer",
    "Latest note",
    "Reviewed UTC",
  ]);
  for (const x of data.reviews)
    watch.addRow([
      x.number,
      x.loc,
      x.due_at.toISOString(),
      x.escalate_at.toISOString(),
      x.state,
      Number(x.outstanding) / 100,
      x.reviewer,
      x.note,
      x.reviewed_at?.toISOString(),
    ]);
  const notes = tab("Review history", [
    "Invoice",
    "Revision",
    "Reviewer",
    "Note",
    "Reviewed UTC",
    "Balance at review INR",
  ]);
  for (const x of data.notes)
    notes.addRow([
      x.number,
      x.revision,
      x.reviewer,
      x.note,
      x.reviewed_at.toISOString(),
      Number(x.remaining) / 100,
    ]);
  const allocations = tab("Backorder allocations", [
    "Invoice",
    "Location",
    "SKU",
    "Units",
    "Stock reference",
    "Allocated UTC",
  ]);
  for (const row of data.allocations)
    allocations.addRow([
      row.number,
      row.loc,
      row.sku,
      row.units,
      row.source,
      row.allocated_at.toISOString(),
    ]);
  const history = tab("Pickup releases", [
    "Invoice",
    "Code version",
    "Issued UTC",
    "Employee",
    "SKU",
    "Units",
    "Released INR (first line)",
    "Remaining INR (first line)",
  ]);
  const visits = new Set();
  for (const x of data.releases) {
    const key = x.number + "-" + x.version;
    history.addRow([
      x.number,
      x.version,
      x.issued_at.toISOString(),
      x.issued_by,
      x.sku,
      x.units,
      visits.has(key) ? null : Number(x.amount) / 100,
      visits.has(key) ? null : Number(x.remaining) / 100,
    ]);
    visits.add(key);
  }
  const pickups = tab("Paid pickups", [
    "Invoice",
    "Location",
    "Cashier",
    "Paid UTC",
    "Invoice INR (first line)",
    "SKU",
    "Units",
    "Stock location",
    "Status",
    "Issued by",
    "Final issue UTC",
    "Units issued",
    "Ready for pickup",
    "Waiting for stock",
    "Cancellation refund INR",
  ]);
  const seen = new Set();
  for (const x of data.pickups) {
    pickups.addRow([
      x.number,
      x.loc,
      x.uid,
      x.created.toISOString(),
      seen.has(x.number) ? null : Number(x.total) / 100,
      x.sku,
      x.units,
      x.bin,
      x.cancelled_at
        ? "Cancelled"
        : x.issued === x.units
          ? "Issued"
          : x.issued
            ? "Partial"
            : x.allocated < x.units
              ? "Backorder"
              : "Reserved",
      x.issued_by,
      x.issued_at?.toISOString(),
      x.issued,
      x.cancelled_at ? 0 : x.allocated - x.issued,
      x.cancelled_at ? 0 : x.units - x.allocated,
      x.cancelled_at && !seen.has(x.number) ? Number(x.refundPaise) / 100 : null,
    ]);
    seen.add(x.number);
  }
  const cancelled = tab("Cancellations", [
    "Invoice",
    "Location",
    "Paid UTC",
    "Cancelled UTC",
    "Cancelled by",
    "Reason",
    "Refund INR",
    "Code version",
    "Request ID",
    "Approved by",
    "Approved UTC",
    "Approval reason","Payment shift","Refund shift",
  ]);
  for (const x of data.cancellations)
    cancelled.addRow([
      x.number,
      x.loc,
      x.created.toISOString(),
      x.cancelled_at.toISOString(),
      x.cancelled_by,
      x.reason,
      Number(x.amount) / 100,
      x.version,
      x.request,
      x.reviewer,
      x.decided_at?.toISOString(),
      x.decision_reason,x.payment_shift,x.paying_shift,
    ]);
  const cols = ["School", "Date", "Invoice", "Class"];
  const full = tab("Full sets", cols),
    partial = tab("Partial sets", cols),
    single = tab("Standalone items", [...cols.slice(0, 3), "SKU", "Quantity"]);
  const cash = tab("Collections", ["School", "Date", "Receipt", "Cash INR"]);
  const classes = [
    "Nur 1",
    "Nur 2",
    ...Array.from({ length: 10 }, (_, i) => String(i + 1)),
  ];
  const labels = new Map<string,string>(data.bags.map((x: any) => [x.id,x.label]));
  // Preserve the established weekly column positions. Append newer grades or
  // local school labels after the existing cash and UPI fields.
  const additional = new Set<string>();
  for(const x of data.tickets) {
    const names=x.detail?[x.detail.classLabel]:x.items.filter((g:any)=>g.bagId).map((g:any)=>labels.get(g.bagId));
    for(const name of names) if(name && !classes.includes(name))additional.add(name);
  }
  const extra=[...additional].sort((a,b)=>a.localeCompare(b,"en-IN",{numeric:true}));
  const heads = ["School", "Date", ...classes, "Cash INR", "UPI INR",...extra.map(name=>"Class "+name)];
  const width=heads.length-2;
  const register = tab("Mon-Sat", heads),
    sunday = tab("Sunday exceptions", heads);
  const weeks = new Map<
    string,
    { school: string; start: number; days: number[][] }
  >();
  const day = (school: string, date: string) => {
    const t = Date.parse(date + "T00:00:00Z"),
      i = (new Date(t).getUTCDay() + 6) % 7,
      start = t - i * 86400000,
      key = school + start;
    if (!weeks.has(key))
      weeks.set(key, {
        school,
        start,
        days: Array.from({ length: 7 }, () => Array(width).fill(0)),
      });
    return weeks.get(key)!.days[i];
  };
  for (const x of data.tickets) {
    const add = (label: string, broken: boolean) => {
      const fixed=classes.indexOf(label);
      const i=fixed>=0?fixed:extra.indexOf(label)>=0?14+extra.indexOf(label):-1;
      if(i<0)throw Error("Missing class on school invoice");
      day(x.loc, x.day)[i]++;
      (broken ? partial : full).addRow([x.loc, x.day, x.number, label]);
    };
    if (x.detail) add(x.detail.classLabel, x.detail.exclude.length > 0);
    else
      for (const g of x.items) {
        if (g.bagId)
          add(
            String(labels.get(g.bagId)),
            g.pricing?.eligible===false || g.items.some((i: any) => i.disposition === "EXCLUDE"),
          );
        else
          for (const i of g.items)
            if (i.disposition === "HAND_OVER")
              single.addRow([x.loc, x.day, x.number, i.skuId, i.quantity]);
      }
  }
  for (const c of data.collections) {
    day(c.loc, c.day)[12] += Number(c.amount);
    cash.addRow([c.loc, c.day, c.id, Number(c.amount) / 100]);
  }
  for (const { school, start, days } of weeks.values()) {
    const totals = Array(width).fill(0);
    for (const [i, values] of days.entries()) {
      values[12] /= 100;
      const date = new Date(start + i * 86400000).toISOString().slice(0, 10);
      if (i === 6) {
        if (values.some(Boolean)) sunday.addRow([school, date, ...values]);
        continue;
      }
      register.addRow([school, date, ...values]);
      values.forEach((v, j) => (totals[j] += v));
    }
    register.addRow([school, "Week total", ...totals]).font = { bold: true };
  }
  const returns = tab("Returns", [
    "Location",
    "Invoice",
    "SKU",
    "Units",
    "Refund INR","Payment shift","Refund shift","Approved by",
  ]);
  for (const x of data.returns)
    returns.addRow([x.loc, x.number, x.sku, x.qty, Number(x.amount) / 100,x.payment_shift,x.refund_shift,x.approved]);
  const trade = tab("Trade", [
    "Party",
    "Channel",
    "Reference",
    "Invoice INR",
    "Debt INR",
    "Custody INR",
    "Remitted INR",
  ]);
  for (const x of data.trade)
    trade.addRow([
      x.debtor,
      x.channel,
      x.reference,
      ...[x.invoice, x.outstanding, x.custody, x.remitted].map(
        (v) => Number(v) / 100,
      ),
    ]);
}
