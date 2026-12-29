import { calendarDate, instant } from "../../packages/contracts/calendar.js";
import {heading} from "./reportLanguage.js";
import type {PrintLanguage} from "./printSale.js";
import Excel from "exceljs";
import { z } from "zod";
import { type DB, check } from "./core.js";

const range = z.strictObject({
  schoolCode: z.string().trim().min(1).max(100).toUpperCase().optional(),
  year: z.string().regex(/^(?:19|20|21)[0-9]{2}$/).transform(Number).optional(),
  location: z.string().trim().min(1).max(100).optional(),
  channel: z.enum(["RETAIL", "SCHOOL", "ROUTED", "COMMON"]).optional(),
  completeness: z.enum(["COMPLETE", "REVIEW"]).optional(),
  asOf: instant.optional(),
  start: calendarDate.optional(),
  end: calendarDate.optional(),
});
export async function schoolProfit(db: DB, query: unknown, excel: boolean, lang:PrintLanguage="en") {
  const {
    channel,
    completeness,
    asOf,
    location,
    start,
    end,
    schoolCode,
    year,
  } = range.parse(query);
  check(!start || !end || end >= start, "INVALID_RANGE", 422);
  if (asOf) {
    const cutoff = await db.one(
      "select $1::timestamptz<=clock_timestamp() valid,set_config('nbbh.profit_cutoff',$1::text,true)",
      asOf,
    );
    check(cutoff.valid, "FUTURE_CUTOFF", 422);
  }
  // Legacy events have no creation evidence. Reviewed registrations start at approval.
  const schools = (await db.all(`select e.id from events e where not exists (
    select from school_proposals p join school_decisions d on d.request=p.id
    where p.code=e.id and d.approved and d.decided>profit_cutoff()
  ) order by e.id`)).map(
    (s) => s.id,
  );
  check(!location || schools.includes(location), "UNKNOWN_SCHOOL", 422);
  const links = await db.all(
    "select event,code,name,academic_year as year,reference from historical_school_directory where event=any($4::text[]) and ($1::text is null or event=$1) and ($2::text is null or code=$2) and ($3::int is null or academic_year=$3) order by event",
    location,
    schoolCode,
    year,
    schools,
  );
  const selected = links.map((x) => x.event),
    unlinked = links.filter((x) => !x.code).map((x) => x.event);
  check(selected.length || (!schoolCode && !year), "NO_SCHOOL_MAPPING", 422);
  const dates =
    "day between coalesce($2::text,'0001-01-01') and coalesce($3::text,'9999-12-31')";
  const day = (col: string) =>
    "to_char(" + col + " at time zone 'Asia/Kolkata','YYYY-MM-DD') as day";
  const select = async (sql: string, sort: string) =>
    (
      await db.all(
        "select * from (" +
          sql +
          ") t where loc=any($1::text[]) and " +
          dates +
          " order by " +
          sort,
        selected,
        start,
        end,
      )
    ).filter(allowed);
  const detail = `select p.loc,${day("p.at")},p.journal_id::text journal,coalesce(fix.source,p.source) source,p.kind,p.amount::float8 amount,coalesce(fix.reference,p.allocation) allocation,case when fix.id is not null then p.source else p.category end category,coalesce(t.invoice,s.invoice) invoice,coalesce(t.channel,s.channel) channel, t.channel trade,case when p.source like 'FEE:%' then substring(p.source from 42) else coalesce(fix.source,p.source) end origin
 from profit_history p left join sale_cost_reviews rv on rv.posting=p.journal_id left join sale_cost_requests fix on fix.id=rv.request left join historical_school_trade_entries t on t.journal_id=p.journal_id left join lateral(
 select i.number::text invoice,coalesce(o.basis,h.basis) channel
 from cost_history h join invoices i on i.id=h.invoice left join cost_history o on o.id=h.original
 where i.loc=p.loc and h.source=case when p.source like 'FEE:%' then substring(p.source from 42) else coalesce(fix.source,p.source) end and h.at<=profit_cutoff()
 order by h.id limit 1)s on p.kind in ('SALES','COGS','COMMISSION','BASIS')`;
  // Determine evidence at cutoff across dates before narrowing to the posting period.
  const allRows = await db.all(
    "select * from (" +
      detail +
      ") d where loc=any($1::text[]) order by day,loc,journal,kind,allocation,amount",
    selected,
  );
  const key = (loc: string, source: string) => JSON.stringify([loc, source]);
  const supported = await db.all(
    `select i.loc,h.source,sum(h.units::numeric*h.unit_cost)::text expected
    from cost_history h join invoices i on i.id=h.invoice where h.at<=profit_cutoff() and i.loc=any($1::text[]) group by i.loc,h.source`,
    selected,
  );
  const disputed = new Set(
    (
      await db.all(`select loc,source from delivery_evidence where recorded<>units or moved<>units
   union select loc,source from supplier_variances where delta is null`)
    ).map((x) => key(x.loc, x.source)),
  );
  const expected = new Map(
    supported.map((x) => [key(x.loc, x.source), BigInt(x.expected)]),
  );
  // Cost corrections can cross the safe integer limit before cancelling out.
  const actual = new Map<string, bigint>();
  for (const e of allRows) {
    check(Number.isSafeInteger(e.amount), "REPORT_VALUE_LIMIT");
    if (e.kind === "COGS") {
      const k = key(e.loc, e.origin);
      actual.set(k, (actual.get(k) ?? 0n) + BigInt(e.amount));
    }
  }
  const sources = new Set<string>();
  const matches = (group: string, complete: boolean) =>
    (!channel || channel === group) &&
    (!completeness || complete === (completeness === "COMPLETE"));
  const entries = allRows.flatMap(({ origin, trade, ...e }) => {
    const k = key(e.loc, origin);
    const shared = ["DIRECT", "SHARED", "ESTIMATE", "FEES"].includes(e.kind);
    const complete = shared
      ? e.kind !== "ESTIMATE"
      : !!trade ||
        (!disputed.has(k) &&
          expected.has(k) &&
          expected.get(k) === (actual.get(k) ?? 0n));
    if (!matches(trade ?? (shared ? "COMMON" : "RETAIL"), complete)) return [];
    sources.add(k);
    if ((start && e.day < start) || (end && e.day > end)) return [];
    return [{ ...e, complete }];
  });
  function allowed(row: any) {
    if (!channel && !completeness) return true;
    if (row.trade) return matches(row.trade, true);
    return sources.has(key(row.loc, row.source));
  }
  const excluded =
    allRows.filter((x) => (!start || x.day >= start) && (!end || x.day <= end))
      .length - entries.length;
  const lines = await select(
    `select i.loc,${day("h.at")},i.number::text invoice,h.source,h.sku,h.units,h.unit_cost::float8 "unitPaise",h.basis,h.edition,h.original::text original from cost_history h join invoices i on i.id=h.invoice join events e on e.id=i.loc where h.at<=profit_cutoff()
 union all select s.event,${day("s.at")},s.reference,s.id::text,l.sku,l.quantity,l.cost_paise::float8,s.channel,null,null from historical_school_invoices s join trade_lines l on l.trade_id=s.id where s.event is not null and s.at<=profit_cutoff()
 union all select s.event,${day("j.at")},s.reference,a.id::text,l.sku,-(x->>'quantity')::int,l.cost_paise::float8,'SCHOOL_RETURN',null,s.id::text from historical_school_invoices s join customer_actions a on a.invoice_id=s.id join journal j on j.source=a.id::text and j.credit='COGS' cross join lateral jsonb_array_elements(a.lines)x join trade_lines l on l.trade_id=s.id and l.sku=x->>'skuId' where s.event is not null and s.at<=profit_cutoff() and j.at<=profit_cutoff()`,
    "day,loc,invoice,sku,source,original,basis",
  );
  const fees = await select(
    `select i.loc,${day("a.posted")},i.number::text invoice,a.source,a.sku,q.reference agreement,a.eligible::float8 eligible,a.delta::float8 delta,q.fixed is not null fixed from commission_activity a join invoices i on i.id=a.invoice join accounting_requests q on q.id=a.agreement where a.posted<=profit_cutoff()`,
    "day,loc,invoice,sku,source,agreement",
  );
  const variances = await select(
    `select v.loc,${day("v.at")},v.invoice,v.source,v.sku,v.qty,v.purchase,v.reference,v.publisher,available::float8 available,used::float8 used,landed::float8 landed,delta::float8 delta from supplier_variances v`,
    "day,loc,invoice,sku,source,reference",
  );
  const totals = await db.all(
    `with scoped as(select loc,case when kind='BASIS' then 'COGS' else kind end kind,amount from jsonb_to_recordset($1::jsonb) as x(loc text,kind text,amount bigint)),
 sums as(select loc,grouping(loc) grouped,grouping(code) event_row,code,name,academic_year as year,array_agg(distinct loc order by loc) events,
 ${["SALES", "COGS", "COMMISSION", "DIRECT", "ESTIMATE", "SHARED", "FEES"].map((k, i) => "coalesce(sum(amount) filter(where kind='" + k + "'),0) " + ["sales", "cost", "commission", "direct", "estimated", "shared", "fees"][i]).join(",")}
 from scoped join historical_school_directory d on d.event=scoped.loc group by grouping sets((loc),(code,name,academic_year),())),
 totals as(select *,sales-cost gross,sales-cost-commission-direct-estimated-fees contribution from sums)
 select event_row,code,name,year,events,coalesce(loc,case when 'TOTAL'=any(events) then 'TOTAL (all events)' else 'TOTAL' end) loc,sales::float8,cost::float8,commission::float8,direct::float8,estimated::float8,shared::float8,fees::float8,gross::float8,contribution::float8,
 case when sales>0 then round(100*contribution/sales,2)::float8 end margin,(contribution-shared)::float8 "afterShared",
 case when sales>0 then round(100*(contribution-shared)/sales,2)::float8 end "operatingMargin" from totals order by grouped,loc,code,year`,
    JSON.stringify(
      entries.map(({ loc, kind, amount }) => ({ loc, kind, amount })),
    ),
  );
  const years = totals.filter((x) => !x.event_row && x.code);
  const items = totals
    .filter((x) => x.event_row)
    .map(({ event_row, code, name, year, events, ...row }) => row);
  const { watermark, unassigned: poolBalance } = await db.one(
    `select (select coalesce(max(id),0)::text from journal where at<=profit_cutoff()) watermark,coalesce(sum(remaining),0)::float8 unassigned from (select remaining,${day("at")} from historical_expense_pool)t where ${dates.replace("$2", "$1").replace("$3", "$2")}`,
    start,
    end,
  );
  const unassigned = matches("COMMON", false) ? poolBalance : 0;
  const isPercent = (key: string) => key === "margin" || key === "operatingMargin";
  function checkNumbers(rows: Record<string,unknown>[]) {
    for (const row of rows)
      for (const [key, value] of Object.entries(row))
        if (typeof value === "number" && !isPercent(key))
          check(Number.isSafeInteger(value), "REPORT_VALUE_LIMIT");
  }
  for (const rows of [totals, lines, fees, variances, [{unassigned}]]) checkNumbers(rows);
  if (!excel)
    return {
      excluded,
      variances,
      schools,
      years,
      unlinked:
        channel || completeness
          ? unlinked.filter((loc) => entries.some((x) => x.loc === loc))
          : unlinked,
      watermark,
      items,
      entries,
      lines,
      fees,
      unassignedPaise: unassigned,
    };
  const book = new Excel.Workbook();
  function sheet(name: string, keys: string[], rows: any[]) {
    const ws = book.addWorksheet(name);
    ws.columns = keys.map((key) => ({ key, header: key, width: 22 }));
    ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    ws.getRow(1).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF075840" },
    };
    ws.views = [{ state: "frozen", ySplit: 1, xSplit: 1 }];
    checkNumbers(rows);
    // Spreadsheet numbers retain only 15 significant digits. Preserve larger
    // integer amounts as decimal text, including negative adjustments.
    for (const row of rows) {
      const cells = keys.map(key => {
        const value = row[key];
        return typeof value === "number" && !isPercent(key) && Math.abs(value) >= 1e15
          ? String(value) : value;
      });
      ws.addRow(cells);
    }
    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: ws.rowCount, column: keys.length },
    };
  }
  sheet(
    "Provisional margins",
    [
      "loc",
      "sales",
      "cost",
      "gross",
      "commission",
      "direct",
      "estimated",
      "fees",
      "contribution",
      "margin",
      "shared",
      "afterShared",
      "operatingMargin",
    ],
    items,
  );
  sheet(
    "Journal detail",
    [
      "loc",
      "day",
      "journal",
      "invoice",
      "channel",
      "complete",
      "source",
      "kind",
      "amount",
      "category",
      "allocation",
    ],
    entries,
  );
  sheet(
    "Historical costs",
    [
      "loc",
      "day",
      "invoice",
      "source",
      "sku",
      "units",
      "unitPaise",
      "basis",
      "edition",
      "original",
    ],
    lines,
  );
  sheet(
    "Fee detail",
    [
      "loc",
      "day",
      "invoice",
      "source",
      "sku",
      "agreement",
      "eligible",
      "delta",
      "fixed",
    ],
    fees,
  );
  sheet(
    "Academic years",
    [
      "code",
      "name",
      "year",
      "events",
      "sales",
      "cost",
      "gross",
      "commission",
      "direct",
      "estimated",
      "fees",
      "contribution",
      "margin",
      "shared",
      "afterShared",
      "operatingMargin",
    ],
    years.map((x) => ({ ...x, events: x.events.join(", ") })),
  );
  sheet(
    "Event mapping",
    ["event", "code", "name", "year", "reference"],
    channel || completeness
      ? links.filter((l) => entries.some((x) => x.loc === l.event))
      : links,
  );
  sheet(
    "Supplier basis",
    [
      "loc",
      "day",
      "invoice",
      "source",
      "sku",
      "qty",
      "purchase",
      "reference",
      "available",
      "used",
      "landed",
      "delta",
      "publisher",
    ],
    variances,
  );
  const changes = await select(
    `select i.loc,${day("a.at")},a.id::text adjustment,i.number::text invoice,h.source,h.sku,a.purchase,a.reference,a.reason,a.change::float8 change,a.target::float8 target,a.retained::float8 retained,a.used::float8 used,(a.retained-a.used)::float8 remaining,a.landed::float8 landed
    from supplier_adjustments a join cost_history h on h.id=a.history join invoices i on i.id=h.invoice where a.at<=profit_cutoff()`,
    "day,loc,adjustment",
  );
  sheet(
    "Cost adjustments",
    [
      "loc",
      "day",
      "adjustment",
      "invoice",
      "source",
      "sku",
      "purchase",
      "reference",
      "reason",
      "change",
      "target",
      "retained",
      "used",
      "remaining",
      "landed",
    ],
    changes,
  );
  const affected = await select(
    `select distinct s.event loc,${day("s.at")},s.id::text id,s.reference invoice,s.channel trade,s.debtor,s.channel,s.assignment,s.authority,s.proof,
 s.invoice::float8 billed,s.cost::float8 cost,e.offset_amount::float8 publisher_offset,(e.remitted+e.custody+e.offset_amount)::float8 collected,e.remitted::float8 remitted,e.custody::float8 custody,e.outstanding::float8 outstanding
 from historical_school_invoices s cross join lateral (
 select s.invoice-coalesce(sum(c.amount) filter(where c.kind in ('COLLECT','BANK')),0)-
 coalesce((select sum(t.amount-coalesce((select sum(u.amount) from reversal_splits u join customer_reversals v on v.id=u.action_id
 where v.document_id=t.document_id and u.trade_id=t.trade_id and v.reviewed<=profit_cutoff()),0))
 from customer_splits t join customer_reviews r using(document_id) where t.trade_id=s.id and r.approved and r.posted<=profit_cutoff()),0)-
 coalesce((select sum(p.amount) from advance_applications p where p.trade_id=s.id and p.recorded<=profit_cutoff()
 and not exists(select from advance_reversals v where v.application=p.reference and v.recorded<=profit_cutoff())),0) outstanding,
 coalesce(sum(case c.kind when 'COLLECT' then c.amount when 'REMIT' then -c.amount when 'SETOFF' then -c.amount else 0 end),0) custody,
 coalesce(sum(c.amount) filter(where c.kind='REMIT'),0) remitted,coalesce(sum(c.amount) filter(where c.kind='SETOFF'),0) offset_amount
 from collection_events c where c.trade_id=s.id and c.verifier is not null and c.at<=profit_cutoff()
 )e where s.event is not null and s.at<=profit_cutoff()`,
    "loc,invoice",
  );
  sheet(
    "School supplies",
    [
      "loc",
      "day",
      "invoice",
      "debtor",
      "channel",
      "assignment",
      "authority",
      "proof",
      "billed",
      "cost",
      "collected",
      "remitted",
      "custody",
      "outstanding",
      "id","publisher_offset",
    ],
    affected,
  );
  const instruments = await select(
    `select s.event loc,${day("c.at")},s.reference invoice,s.channel trade,c.kind,c.reference,c.amount::float8 amount,c.proof,c.creator,c.verifier,coalesce(j.id::text,'Legacy collection') journal
 from historical_school_invoices s join collection_events c on c.trade_id=s.id left join journal j on j.source=c.id::text where c.verifier is not null and s.event is not null and c.at<=profit_cutoff()`,
    "day,loc,invoice,journal",
  );
  sheet(
    "Verified collections",
    [
      "loc",
      "day",
      "invoice",
      "kind",
      "reference",
      "amount",
      "proof",
      "creator",
      "verifier",
      "journal",
    ],
    instruments,
  );
  const scope = book.addWorksheet("Scope");
  scope.getColumn(1).width = 100;
  const tr=(s:string)=>heading(s,lang);
  for (const s of [
    location ?? tr("All school events"),
    (channel ?? tr("All channels")) +
      " · " +
      (completeness ?? tr("All cost evidence")) +
      " · " +
      excluded +
      " "+tr("postings excluded"),
    tr("Common expenses and fees are separate. Evidence compares signed recorded costs with posted cost through cutoff. Estimates require review."),
    schoolCode ?? tr("All school codes"),
    year ? tr("Academic year beginning")+" " + year : tr("All academic years"),
    (start ?? tr("First record")) + " "+tr("through")+" " + (end ?? tr("Latest record")) + " IST",
    tr("Journal watermark")+" " + watermark,
    tr("Unassigned across events in range, common review scope (paise)")+" " +
      unassigned,
    asOf
      ? tr("As of")+" " +
        asOf +
        tr(". School supplies uses invoice dates and balances at this cutoff.")
      : tr("School supplies uses invoice posting dates with current exposure. Verified collections uses receipt and remittance posting dates."),
    tr("BASIS adjusts management cost only. Blank deltas indicate suspended links. Cost adjustments uses change dates. Supplier basis shows the selected sale and return lines at cutoff."),
    tr("Amounts in paise. Margin columns are percentages. Blank means nonpositive sales."),
    tr("Fixed charges belong to first eligible handover. Actual assignments use expense dates."),
    tr("Provisional. Historical costs show recorded lines only. No inferred links to trade accounts."),
  ])
    scope.addRow([s]);
  return book;
}
