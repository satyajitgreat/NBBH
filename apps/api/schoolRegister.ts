import { heading } from "./reportLanguage.js";
import type { PrintLanguage } from "./printSale.js";
import { calendarDate } from "../../packages/contracts/calendar.js";
import Excel from "exceljs";
import { z } from "zod";
import { type DB, check } from "./core.js";
const query = z.strictObject({
  location: z.string().trim().min(1).max(150).optional(),
  start: calendarDate.optional(),
  end: calendarDate.optional(),
});
type Range = z.infer<typeof query>;
export async function schoolData(db: DB, range?: Range) {
  const filtered = (sql: string) =>
    !range
      ? db.all(sql)
      : db.all(
          `select q.* from (${sql})q where exists(select from events where id=q.loc)
 and ($1::text is null or loc=$1) and ($2::text is null or q.day>=$2) and ($3::text is null or q.day<=$3) order by q.day,q.loc`,
          range.location ?? null,
          range.start ?? null,
          range.end ?? null,
        );
  const tickets = await filtered(
    `select i.loc,to_char(coalesce(s.issued_at,i.at) at time zone 'Asia/Kolkata','YYYY-MM-DD') as "day",i.number,i.items,o.detail from invoices i join events e on e.id=i.loc left join orders o on o.id::text=i.intent left join pos_pickups p on p.invoice=i.id left join pos_issues s on s.invoice=i.id where (p.invoice is null or (s.invoice is not null and not exists(select from pos_releases where invoice=i.id))) and not exists(select from child_handovers where invoice=i.id)
union all select i.loc,to_char(h.issued_at at time zone 'Asia/Kolkata','YYYY-MM-DD'),i.number,h.detail->'items',h.detail
 from child_handovers h join invoices i on i.id=h.invoice
union all select i.loc,to_char(x.issued_at at time zone 'Asia/Kolkata','YYYY-MM-DD'),i.number,x.items,null::jsonb from pos_releases x join invoices i on i.id=x.invoice join events e on e.id=i.loc order by 2,3`,
  );
  const bags = await db.all(
    `select b.id, r.detail->>'classLabel' label from bags b join recipes r on b.recipe=r.id`,
  );
  const collections = await filtered(
    `select loc,to_char(receipts.at at time zone 'Asia/Kolkata','YYYY-MM-DD') as "day",receipts.id,(amount-card) amount,card,
      false as family_refund,null::bigint as number from receipts join events e on e.id=receipts.loc
      union all select r.loc,to_char(f.paid at time zone 'Asia/Kolkata','YYYY-MM-DD'),f.case_id,-f.amount,0,true,i.number
      from guest_refunds f join receipts r on r.id=f.receipt
      left join guest_cases g on g.id=f.case_id and g.receipt=f.receipt
      left join invoices i on i.id=g.invoice and i.loc=r.loc order by 2,3`,
  );
  const returns =
    await filtered(`select i.loc,i.number,f.sku,f.qty,f.amount,f.payment_shift,f.refund_shift,f.approved,exists(select from events where id=i.loc) as is_school,to_char(j.at at time zone 'Asia/Kolkata','YYYY-MM-DD') as "day"
 from return_drawers f join invoices i on f.invoice=i.id left join journal j on j.source=f.id::text and j.debit='Sales' and j.credit='Cash' where f.approved is not null`);
  const cancellations = await filtered(`select i.loc,i.number,c.amount,to_char(c.cancelled_at at time zone 'Asia/Kolkata','YYYY-MM-DD') as "day"
 from pos_cancellations c join invoices i on i.id=c.invoice join events e on e.id=i.loc`);
  return { tickets, bags, collections, returns, cancellations };
}
export function schoolTabs(
  tab: (name: string, cols: string[]) => Excel.Worksheet | undefined,
  data: any,
  range: Range = {},
) {
  const rows = new Map<string, any>();
  const metric = (school: string, day: string) => {
    const key = JSON.stringify([school, day]);
    if (!rows.has(key))
      rows.set(key, {
        school,
        day,
        sunday: new Date(day + "T00:00:00Z").getUTCDay() === 0,
        classes: Array(classes.length).fill(0),
        byClass: [],
        full: 0,
        partial: 0,
        loose: 0,
        cash: 0,
        card: 0,
        refunds: 0,
        cancellations: 0,
      });
    return rows.get(key);
  };
  const cols = ["School", "Date", "Invoice", "Class"];
  const full = tab("Full sets", cols),
    partial = tab("Partial sets", cols),
    single = tab("Standalone items", [...cols.slice(0, 3), "SKU", "Quantity"]);
  const cash = tab("Collections", [
    "School",
    "Date",
    "Receipt",
    "Cash INR",
    "Card INR",
  ]);
  const classes = [
    "Nur 1",
    "Nur 2",
    ...Array.from({ length: 10 }, (_, i) => String(i + 1)),
  ];
  const labels = new Map<string,string>(data.bags.map((x: any) => [x.id, x.label]));
  const familyGroups = (detail: any) => detail.childGroups ?? [detail];
  const extra = new Set<string>();
  for (const t of data.tickets) {
    const names = t.detail
      ? familyGroups(t.detail).map((child: any) => child.classLabel)
      : t.items.filter((g:any)=>g.bagId).map((g:any)=>labels.get(g.bagId));
    for (const label of names) {
      if (!label) throw Error("Missing class label");
      if (!classes.includes(label)) extra.add(label);
    }
  }
  const more = [...extra].sort((a,b)=>a.localeCompare(b,"en",{numeric:true}));
  const heads = ["School", "Date", ...classes, "Cash INR", "UPI INR", ...more.map(x=>"Class "+x),
    "Card INR", "Loose units", "Returns INR", "Pickup refunds INR", "Net cash INR"];
  classes.push(...more);
  // Keep every existing class column in place, including custom class labels.
  const card = classes.length + 2;
  const money = [12, card, card + 2, card + 3, card + 4];
  const displayRow = (values: number[]) => {
    const display = [...values];
    for (const i of money) display[i] /= 100;
    return display;
  };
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
      key = JSON.stringify([school,start]);
    if (!weeks.has(key))
      weeks.set(key, {
        school,
        start,
        days: Array.from({ length: 7 }, () => Array(heads.length - 2).fill(0)),
      });
    return weeks.get(key)!.days[i];
  };

  for (const x of data.tickets) {
    const add = (label: string, broken: boolean) => {
      const i = classes.indexOf(label);
      if (i < 0) throw Error("Unmapped class");
      const row = metric(x.loc, x.day);
      row.classes[i]++;
      // Keep the legacy column positions for existing exports. Send the
      // actual school labels too, including local names such as LKG.
      let group = row.byClass.find((g: { label: string }) => g.label === label);
      if (!group) {
        group = { label, full: 0, partial: 0 };
        row.byClass.push(group);
      }
      if (broken) group.partial++;
      else group.full++;
      if (broken) row.partial++;
      else row.full++;
      (broken ? partial : full)?.addRow([x.loc, x.day, x.number, label]);
    };
    if (x.detail) {
      // A per-child handover is a complete snapshot of that child's pickup.
      // For legacy combined tickets only aggregate SKU releases are known.
      const lines = x.detail.items ?? [];
      const tracked = lines.some((i:any) => i.released || i.issuedQuantity || i.refundedQuantity);
      const incomplete = new Set(lines.filter((i:any) =>
        tracked && !i.released && (i.issuedQuantity ?? 0) < i.quantity
      ).map((i:any) => i.skuId));
      for (const child of x.detail.childGroups ?? [x.detail])
        add(child.classLabel, child.exclude.length > 0 ||
          (child.items ?? []).some((i:any) => incomplete.has(i.skuId)));
    } else
      for (const g of x.items) {
        if (g.bagId)
          add(
            String(labels.get(g.bagId)),
            g.pricing?.eligible === false ||
              g.items.some((i: any) => i.disposition === "EXCLUDE"),
          );
        else
          for (const i of g.items)
            if (i.disposition === "HAND_OVER") {
              metric(x.loc, x.day).loose += Number(i.quantity);
              single?.addRow([x.loc, x.day, x.number, i.skuId, i.quantity]);
            }
      }
  }
  for (const c of data.collections) {
    // Keep the signed collection and weekly columns intact. Daily cash is
    // gross, and each reimbursement is deducted once on its payment date.
    const row = metric(c.loc, c.day);
    if (c.family_refund) row.cancellations += -Number(c.amount);
    else row.cash += Number(c.amount);
    row.card += Number(c.card);
    day(c.loc, c.day)[12] += Number(c.amount);
    cash?.addRow([
      c.loc,
      c.day,
      c.id,
      Number(c.amount) / 100,
      Number(c.card) / 100,
    ]);
  }
  const returns = tab("Returns", [
    "Location",
    "Invoice",
    "SKU",
    "Units",
    "Refund INR",
    "Payment shift",
    "Refund shift",
    "Approved by",
    "Approved IST",
  ]);
  for (const x of data.returns)
    returns?.addRow([
      x.loc,
      x.number,
      x.sku,
      x.qty,
      Number(x.amount) / 100,
      x.payment_shift,
      x.refund_shift,
      x.approved,
      x.day,
    ]);

  for (const x of data.returns)
    if (x.day && x.is_school !== false) metric(x.loc, x.day).refunds += Number(x.amount);
  for (const x of data.cancellations ?? [])
    metric(x.loc, x.day).cancellations += Number(x.amount);

  // A Sunday can have no set issues or cash receipts, yet still have
  // card payments, loose pickups or refunds in the daily register.
  for (const row of rows.values()) {
    const values = day(row.school, row.day);
    row.classes.forEach((count: number, i: number) => {
      values[i < 12 ? i : i + 2] = count;
    });
    // Column 12 already contains signed collections, including family refunds.
    values[card] = row.card;
    values[card + 1] = row.loose;
    values[card + 2] = row.refunds;
    values[card + 3] = row.cancellations;
    values[card + 4] = row.cash - row.refunds - row.cancellations;
  }
  for (const { school, start, days } of weeks.values()) {
    const totals = Array(heads.length - 2).fill(0);
    for (const [i, values] of days.entries()) {
      // Accumulate integer paise and convert only when writing each row.
      const display = displayRow(values);
      const date = new Date(start + i * 86400000).toISOString().slice(0, 10);
      if (
        (range.start && date < range.start) ||
        (range.end && date > range.end)
      )
        continue;
      if (i === 6) {
        if (rows.has(JSON.stringify([school, date]))) sunday?.addRow([school, date, ...display]);
        continue;
      }
      register?.addRow([school, date, ...display]);
      values.forEach((v, j) => (totals[j] += v));
    }
    if (
      register &&
      (!range.start ||
        new Date(start + 5 * 86400000).toISOString().slice(0, 10) >=
          range.start)
    )
      register.addRow([school, "Week total", ...displayRow(totals)]).font = { bold: true };
  }
  return [...rows.values()].sort(
    (a, b) => a.day.localeCompare(b.day) || a.school.localeCompare(b.school),
  );
}
export async function schoolRegister(db: DB, q: any, download: boolean, lang: PrintLanguage = "en") {
  check(![q?.start, q?.end].some(date => typeof date === "string" && date.startsWith("0000-")), "INVALID_DATE_RANGE", 422);
  const range = query.parse(q);
  check(
    !range.start || !range.end || range.start <= range.end,
    "INVALID_DATE_RANGE",
    422,
  );
  const schools = (await db.all("select id from events order by id")).map(
    (x) => x.id,
  );
  check(
    !range.location || schools.includes(range.location),
    "UNKNOWN_SCHOOL",
    422,
  );
  const data = await schoolData(db, range);
  if (!download)
    return { schools, days: schoolTabs(() => undefined, data, range) };
  const book = new Excel.Workbook();
  const tab = (name: string, cols: string[]) => {
    const sheet = book.addWorksheet(name);
    sheet.addRow(cols);
    sheet.views = [{ state: "frozen", ySplit: 1, xSplit: 2 }];
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF075840" },
    };
    sheet.columns.forEach((c) => (c.width = 19));
    return sheet;
  };
  const summary = tab("Daily activity", [
    "School",
    "Date IST",
    "Full groups",
    "Partial groups",
    "Loose units",
    "Cash INR",
    "Card INR",
    "Returns INR",
    "Pickup refunds INR",
    "Net cash INR",
  ]);
  const days = schoolTabs(tab, data, range);
  for (const d of days)
    summary.addRow([
      d.school,
      d.day,
      d.full,
      d.partial,
      d.loose,
      d.cash / 100,
      d.card / 100,
      d.refunds / 100,
      d.cancellations / 100,
      (d.cash - d.refunds - d.cancellations) / 100,
    ]);
  const refunds = tab("Pickup refunds", [
    "School",
    "Date IST",
    "Invoice",
    "Refund INR",
    "Family refund case",
  ]);
  for (const x of data.cancellations)
    refunds.addRow([x.loc, x.day, x.number, Number(x.amount) / 100]);
  for (const c of data.collections)
    if (c.family_refund)
      refunds.addRow([c.loc, c.day, c.number, -Number(c.amount) / 100, c.id]);
  const outstanding = tab("Remaining pickups", [
    "School",
    "Payment date IST",
    "Receipt",
    "Invoice",
    "Order",
    "Source",
    "SKU",
    "Units pending",
    "Ready",
    "Awaiting stock",
  ]);
  const waiting = await db.all(
    `with paid as (
    select r.id,r.intent,r.loc,to_char(r.at at time zone 'Asia/Kolkata','YYYY-MM-DD') as "day"
    from receipts r join events e on e.id=r.loc
    where ($1::text is null or r.loc=$1)
    and ($2::date is null or r.at>=($2::date::timestamp at time zone 'Asia/Kolkata'))
    and ($3::date is null or r.at<(($3::date+1)::timestamp at time zone 'Asia/Kolkata'))
  )
  select p.loc,p.day,p.id,i.number,o.id::text as guest,'Guest' as source,
    item->>'skuId' as sku,(item->>'quantity')::int-coalesce((item->>'issuedQuantity')::int,0)-coalesce((item->>'refundedQuantity')::int,0) as units,
    null::int as ready,null::int as waiting
  from paid p join orders o on o.id::text=p.intent and o.event=p.loc and o.detail->>'receiptId'=p.id::text
  left join invoices i on i.intent=p.intent
  cross join lateral jsonb_array_elements(o.detail->'items') item
  where o.state in ('FUNDED','PART_RELEASED') and not coalesce((item->>'released')::boolean,false)
  union all
  select p.loc,p.day,p.id,i.number,null,'Counter',item->>'skuId',(item->>'units')::int,
    (item->>'ready')::int,(item->>'waiting')::int
  from paid p join invoices i on i.intent=p.intent and i.loc=p.loc
  join pos_outstanding_lines x on x.invoice=i.id
  cross join lateral jsonb_array_elements(x.items) item
  order by 1,2,3,7`,
    range.location ?? null,
    range.start ?? null,
    range.end ?? null,
  );
  for (const row of waiting)
    if (row.units > 0)
      outstanding.addRow([
        row.loc,
        row.day,
        row.id,
        row.number,
        row.guest,
        row.source,
        row.sku,
        row.units,
        row.ready,
        row.waiting,
      ]);
  const exchanges = tab("Exchange cash", [
    "School",
    "Date IST",
    "Return request",
    "Original invoice",
    "Replacement invoice",
    "Replacement receipt",
    "Return credit INR",
    "Replacement INR",
    "Tendered INR",
    "Change INR",
    "Net received INR",
    "Paid out INR",
    "Payout reference",
  ]);
  const movements = await db.all(
    `select i.loc,to_char(p.posted at time zone 'Asia/Kolkata','YYYY-MM-DD') as day,
    p.request,b.number original,i.number replacement,r.id receipt,f.amount credit,i.total,p.difference,
    e.tendered,e.returned,h.reference
    from counter_replacements p join refunds f on f.id=p.request join invoices b on b.id=f.invoice
    join invoices i on i.id=p.invoice join events s on s.id=i.loc join receipts r on r.intent=i.intent
    left join exchange_tenders e on e.request=p.request left join counter_payment_proofs h on h.request=p.request
    where ($1::text is null or i.loc=$1)
    and ($2::date is null or p.posted>=($2::date::timestamp at time zone 'Asia/Kolkata'))
    and ($3::date is null or p.posted<(($3::date+1)::timestamp at time zone 'Asia/Kolkata'))
    order by p.posted,p.request`,
    range.location ?? null,
    range.start ?? null,
    range.end ?? null,
  );
  for (const x of movements)
    exchanges.addRow([
      x.loc,
      x.day,
      x.request,
      x.original,
      x.replacement,
      x.receipt,
      Number(x.credit) / 100,
      Number(x.total) / 100,
      x.tendered == null ? null : Number(x.tendered) / 100,
      x.returned == null ? null : Number(x.returned) / 100,
      Math.max(0, Number(x.difference)) / 100,
      Math.max(0, -Number(x.difference)) / 100,
      x.reference,
    ]);
  const scope = tab("Scope", ["School", "From IST", "Through IST"]);
  scope.addRow([
    range.location ?? heading("All events",lang),
    range.start ?? "First record",
    range.end ?? "Latest record",
  ]);
  scope.addRow([
    "UPI stays zero without verified school tenders. Sundays are separate from weekly totals.",
  ]);
  scope.addRow([
    "Remaining pickups shows current prepaid obligations for receipts in the selected payment dates. Blank readiness means guest packing is checked separately.",
  ]);
  scope.addRow([
    "Snapshot IST",
    (
      await db.one(
        "select to_char(transaction_timestamp() at time zone 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') as stamp",
      )
    ).stamp,
  ]);
  scope.addRow([
    "Exchange cash explains the paired sale and return already included in the register. Do not add these amounts again. Blank tender or reference indicates it was not recorded.",
  ]);
  scope.addRow([
    "Daily cash shows gross receipts. The Pickup refunds sheet includes counter and family refunds. Collections and weekly cash already include negative family refunds. Do not subtract them twice.",
  ]);
  return book;
}
