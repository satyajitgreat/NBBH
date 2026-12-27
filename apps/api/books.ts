import { z } from "zod";
import Excel from "exceljs";
import { type DB, check } from "./core.js";

const query = z.strictObject({
  start: z.iso.date().optional(),
  end: z.iso.date().optional(),
  location: z.string().trim().min(1).max(150).optional(),
});
const groups: Record<string, string[]> = {
  Asset: [
    "Cash",
    "Bank",
    "Inventory",
    "Custody",
    "Receivable",
    "SupplierAdvances",
    "SupplierPrepayment",
  ],
  Liability: [
    "Advances",
    "Accrued",
    "Payable",
    "GoodsClearing",
    "CustomerCredits",
    "CustomerFunds",
    "CustomerDeposit",
  ],
  Equity: ["Opening"],
  Income: ["Sales", "SalesAllowances"],
  Expense: [
    "COGS",
    "Commission","BankFees","CostVariance",
    "Expense",
    "Damage",
    "PurchaseVariance",
    "StockVariance",
    "ReturnVariance",
  ],
};
type Account = {
  name: string;
  kind: string;
  opening: number;
  debit: number;
  credit: number;
  closing: number;
};
export async function financialBooks(db: DB, filters: unknown) {
  const { start = null, end = null, location = null } = query.parse(filters);
  check(!start || !end || start <= end, "INVALID_PERIOD", 422);
  // A single statement gives the books and the opening pairs the same snapshot.
  const rows = await db.all(
    `with filtered as (
select id,loc,source,debit,credit,amount,(at at time zone 'Asia/Kolkata')::date day_ist
from journal where ($3::text is null or loc=$3) and ($2::date is null or at < (($2::date+1)::timestamp at time zone 'Asia/Kolkata')))
select null::text id,null::text loc,null::text source,debit,credit,sum(amount)::text amount,null::text date
from filtered where day_ist<$1::date group by debit,credit
union all
(select id::text,coalesce(loc,''),coalesce(source,''),debit,credit,amount::text,day_ist::text from filtered
where $1::date is null or day_ist>=$1::date order by day_ist,filtered.id limit 50001)`,
    start,
    end,
    location,
  );
  const accounts: Account[] = [],
    entries = [];
  function account(name: string) {
    let item = accounts.find((a) => a.name === name);
    if (!item) {
      const kind = Object.keys(groups).find((k) => groups[k].includes(name));
      check(kind, "UNCLASSIFIED_ACCOUNT");
      item = { name, kind: kind!, opening: 0, debit: 0, credit: 0, closing: 0 };
      accounts.push(item);
    }
    return item;
  }
  for (const row of rows) {
    const n = Number(row.amount),
      dr = account(row.debit),
      cr = account(row.credit);
    check(Number.isSafeInteger(n), "REPORT_VALUE_LIMIT");
    if (row.id) {
      entries.push({ ...row, amount: n });
      dr.debit += n;
      cr.credit += n;
    } else {
      dr.opening += n;
      cr.opening -= n;
    }
  }
  check(entries.length <= 50000, "NARROW_REPORT_DATES", 422);
  accounts.sort((a, b) => a.name.localeCompare(b.name));
  for (const a of accounts) {
    a.closing = a.opening + a.debit - a.credit;
    check(
      [a.debit, a.credit, a.opening, a.closing].every(Number.isSafeInteger),
      "REPORT_VALUE_LIMIT",
    );
  }
  const sum = (fn: (a: Account) => number) =>
    accounts.reduce((n, a) => n + fn(a), 0);
  const pnl = (a: Account) => ["Income", "Expense"].includes(a.kind);
  const liquid = (a: Account) => ["Cash", "Bank"].includes(a.name);
  const profit = sum((a) => (pnl(a) ? a.credit - a.debit : 0));
  const assets = sum((a) => (a.kind === "Asset" ? a.closing : 0)),
    liabilities = sum((a) => (a.kind === "Liability" ? -a.closing : 0));
  const equity = sum((a) => (a.kind === "Equity" || pnl(a) ? -a.closing : 0));
  const cashOpening = sum((a) => (liquid(a) ? a.opening : 0)),
    cashClosing = sum((a) => (liquid(a) ? a.closing : 0));
  const cashChange = cashClosing - cashOpening;
  check(
    [
      profit,
      assets,
      liabilities,
      equity,
      cashOpening,
      cashChange,
      cashClosing,
    ].every(Number.isSafeInteger) &&
      assets === liabilities + equity &&
      sum((a) => a.debit - a.credit) === 0,
    "BOOKS_OUT_OF_BALANCE",
  );
  return {
    start,
    end,
    location,
    accounts,
    entries,
    profit,
    assets,
    liabilities,
    equity,
    cashOpening,
    cashClosing,
    cashChange,
  };
}
export function booksWorkbook(
  data: Awaited<ReturnType<typeof financialBooks>>,
) {
  const book = new Excel.Workbook();
  function sheet(name: string, headers: string[]) {
    const s = book.addWorksheet(name, {
      views: [{ state: "frozen", ySplit: 1 }],
    });
    s.addRow(headers);
    s.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    s.getRow(1).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF164C51" },
    };
    headers.forEach((h, i) => {
      const c = s.getColumn(i + 1);
      c.width = h === "Source" ? 68 : 26;
      if (h.includes("INR")) c.numFmt = "#,##0.00;[Red](#,##0.00);0.00";
    });
    return s;
  }
  const summary = sheet("Summary", ["Management accounts", "Scope or amount"]);
  summary.addRows([
    ["From IST", data.start ?? "Beginning"],
    ["Through IST", data.end ?? "Latest"],
    ["Location", data.location ?? "All"],
    ["Period result INR", data.profit / 100],
    ["Assets INR", data.assets / 100],
    ["Liabilities INR", data.liabilities / 100],
    ["Equity incl earnings INR", data.equity / 100],
    ["Cash and bank open INR", data.cashOpening / 100],
    ["Net movement INR", data.cashChange / 100],
    ["Cash and bank close INR", data.cashClosing / 100],
  ]);
  const trial = sheet("Trial balance", [
    "Account",
    "Class",
    "Opening Dr net INR",
    "Debit INR",
    "Credit INR",
    "Closing Dr net INR",
  ]);
  const pnl = sheet("Profit and loss", ["Account", "Profit impact INR"]);
  const balance = sheet("Balance sheet", ["Class", "Account", "Closing INR"]);
  let retained = 0;
  for (const a of data.accounts) {
    trial.addRow([
      a.name,
      a.kind,
      a.opening / 100,
      a.debit / 100,
      a.credit / 100,
      a.closing / 100,
    ]);
    if (["Income", "Expense"].includes(a.kind)) {
      pnl.addRow([a.name, (a.credit - a.debit) / 100]);
      retained -= a.closing;
    } else
      balance.addRow([
        a.kind,
        a.name,
        (a.kind === "Asset" ? a.closing : -a.closing) / 100,
      ]);
  }
  balance.addRow(["Equity", "Cumulative earnings", retained / 100]);
  pnl.addRow(["Period result", data.profit / 100]);
  const headings = [
    "Journal",
    "Date IST",
    "Location",
    "Source",
    "Debit",
    "Credit",
    "Amount INR",
  ];
  const journal = sheet("Journal", headings),
    bank = sheet("Bank book", headings),
    cash = sheet("Cash book", headings),
    flow = sheet("Cash flow", [...headings, "Net flow INR"]);
  for (const j of data.entries) {
    const values = [
      j.id,
      j.date,
      j.loc,
      j.source,
      j.debit,
      j.credit,
      j.amount / 100,
    ];
    journal.addRow(values);
    const pair = [j.debit, j.credit];
    if (pair.includes("Bank")) bank.addRow(values);
    if (pair.includes("Cash")) cash.addRow(values);
    const [incoming, outgoing] = pair.map((x) => ["Cash", "Bank"].includes(x));
    if (incoming !== outgoing)
      flow.addRow([...values, (incoming ? j.amount : -j.amount) / 100]);
  }
  return book;
}
