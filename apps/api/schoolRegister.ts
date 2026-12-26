import Excel from "exceljs";
import { z } from "zod";
import { type DB, check } from "./core.js";
const query = z.strictObject({
  location: z.string().trim().min(1).max(150).optional(),
  start: z.iso.date().optional(),
  end: z.iso.date().optional(),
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
    `select i.loc,to_char(coalesce(s.issued_at,i.at) at time zone 'Asia/Kolkata','YYYY-MM-DD') as "day",i.number,i.items,o.detail from invoices i join events e on e.id=i.loc left join orders o on o.id::text=i.intent left join pos_pickups p on p.invoice=i.id left join pos_issues s on s.invoice=i.id where p.invoice is null or (s.invoice is not null and not exists(select from pos_releases where invoice=i.id))
union all select i.loc,to_char(x.issued_at at time zone 'Asia/Kolkata','YYYY-MM-DD'),i.number,x.items,null::jsonb from pos_releases x join invoices i on i.id=x.invoice join events e on e.id=i.loc order by 2,3`,
  );
  const bags = await db.all(
    `select b.id, r.detail->>'classLabel' label from bags b join recipes r on b.recipe=r.id`,
  );
  const collections = await filtered(
    `select loc,to_char(receipts.at at time zone 'Asia/Kolkata','YYYY-MM-DD') as "day",receipts.id,(amount-card) amount,card from receipts join events e on e.id=receipts.loc order by receipts.at`,
  );
  const returns =
    await filtered(`select i.loc,i.number,f.sku,f.qty,f.amount,f.payment_shift,f.refund_shift,f.approved,to_char(j.at at time zone 'Asia/Kolkata','YYYY-MM-DD') as "day"
 from return_drawers f join invoices i on f.invoice=i.id left join journal j on j.source=f.id::text and j.debit='Sales' and j.credit='Cash' where f.approved is not null`);
  const cancellations = range
    ? await filtered(`select i.loc,i.number,c.amount,to_char(c.cancelled_at at time zone 'Asia/Kolkata','YYYY-MM-DD') as "day"
 from pos_cancellations c join invoices i on i.id=c.invoice`)
    : [];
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
  const extra = new Set<string>();
  for (const t of data.tickets) {
    const names = t.detail ? [t.detail.classLabel] : t.items.filter((g:any)=>g.bagId).map((g:any)=>labels.get(g.bagId));
    for (const label of names) {
      if (!label) throw Error("Missing class label");
      if (!classes.includes(label)) extra.add(label);
    }
  }
  const more = [...extra].sort((a,b)=>a.localeCompare(b,"en",{numeric:true}));
  const heads = ["School", "Date", ...classes, "Cash INR", "UPI INR", ...more.map(x=>"Class "+x)];
  classes.push(...more);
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
        days: Array.from({ length: 7 }, () => Array(classes.length+2).fill(0)),
      });
    return weeks.get(key)!.days[i];
  };

  for (const x of data.tickets) {
    const add = (label: string, broken: boolean) => {
      const i = classes.indexOf(label);
      if (i < 0) throw Error("Unmapped class");
      day(x.loc, x.day)[i < 12 ? i : i + 2]++;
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
    if (x.detail) add(x.detail.classLabel, x.detail.exclude.length > 0);
    else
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
    metric(c.loc, c.day).cash += Number(c.amount);
    metric(c.loc, c.day).card += Number(c.card);
    day(c.loc, c.day)[12] += Number(c.amount);
    cash?.addRow([
      c.loc,
      c.day,
      c.id,
      Number(c.amount) / 100,
      Number(c.card) / 100,
    ]);
  }
  for (const { school, start, days } of weeks.values()) {
    const totals = Array(classes.length+2).fill(0);
    for (const [i, values] of days.entries()) {
      // Accumulate integer paise and convert only when writing each row.
      const display = [...values];
      display[12] /= 100;
      const date = new Date(start + i * 86400000).toISOString().slice(0, 10);
      if (
        (range.start && date < range.start) ||
        (range.end && date > range.end)
      )
        continue;
      if (i === 6) {
        if (values.some(Boolean)) sunday?.addRow([school, date, ...display]);
        continue;
      }
      register?.addRow([school, date, ...display]);
      values.forEach((v, j) => (totals[j] += v));
    }
    totals[12] /= 100;
    if (
      register &&
      (!range.start ||
        new Date(start + 5 * 86400000).toISOString().slice(0, 10) >=
          range.start)
    )
      register.addRow([school, "Week total", ...totals]).font = { bold: true };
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
    if (x.day) metric(x.loc, x.day).refunds += Number(x.amount);
  for (const x of data.cancellations ?? [])
    metric(x.loc, x.day).cancellations += Number(x.amount);
  return [...rows.values()].sort(
    (a, b) => a.day.localeCompare(b.day) || a.school.localeCompare(b.school),
  );
}
export async function schoolRegister(db: DB, q: any, download: boolean) {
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
  ]);
  for (const x of data.cancellations)
    refunds.addRow([x.loc, x.day, x.number, Number(x.amount) / 100]);
  const scope = tab("Scope", ["School", "From IST", "Through IST"]);
  scope.addRow([
    range.location ?? "All events",
    range.start ?? "First record",
    range.end ?? "Latest record",
  ]);
  scope.addRow([
    "UPI stays zero without verified school tenders. Sundays are separate from weekly totals.",
  ]);
  return book;
}
