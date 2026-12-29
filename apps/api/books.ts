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
  check(!start?.startsWith("0000-") && !end?.startsWith("0000-") &&
    (!start || !end || start <= end), "INVALID_PERIOD", 422);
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
  // A large opening plus a debit can overflow before an offsetting credit.
  // Keep intermediate sums exact and bound every number sent to the UI.
  const exact = (value: bigint) => {
    const n = Number(value);
    check(Number.isSafeInteger(n), "REPORT_VALUE_LIMIT");
    return n;
  };
  const openings = new Map<string, bigint>();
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
    const dr = account(row.debit),
      cr = account(row.credit);
    if (row.id) {
      const n = exact(BigInt(row.amount));
      entries.push({ ...row, amount: n });
      dr.debit += n;
      cr.credit += n;
    } else {
      // A pair can exceed the display limit even when the net balance fits.
      const n = BigInt(row.amount);
      openings.set(dr.name, (openings.get(dr.name) ?? 0n) + n);
      openings.set(cr.name, (openings.get(cr.name) ?? 0n) - n);
    }
  }
  check(entries.length <= 50000, "NARROW_REPORT_DATES", 422);
  accounts.sort((a, b) => a.name.localeCompare(b.name));
  for (const a of accounts) {
    a.opening = exact(openings.get(a.name) ?? 0n);
    a.closing = exact(BigInt(a.opening) + BigInt(a.debit) - BigInt(a.credit));
    check(
      [a.debit, a.credit, a.opening, a.closing].every(Number.isSafeInteger),
      "REPORT_VALUE_LIMIT",
    );
  }
  const sum = (fn: (a: Account) => number) =>
    exact(accounts.reduce((n, a) => n + BigInt(fn(a)), 0n));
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
  // Keep values beyond Excel's 15 significant digits as exact INR text.
  const inr = (paise: number) => {
    if (Math.abs(paise) < 1e15) return paise / 100;
    const digits = Math.abs(paise).toString();
    return (paise < 0 ? "-" : "") + digits.slice(0, -2) + "." + digits.slice(-2);
  };
  const summary = sheet("Summary", ["Management accounts", "Scope or amount"]);
  summary.addRows([
    ["From IST", data.start ?? "Beginning"],
    ["Through IST", data.end ?? "Latest"],
    ["Location", data.location ?? "All"],
    ["Period result INR", inr(data.profit)],
    ["Assets INR", inr(data.assets)],
    ["Liabilities INR", inr(data.liabilities)],
    ["Equity incl earnings INR", inr(data.equity)],
    ["Cash and bank open INR", inr(data.cashOpening)],
    ["Net movement INR", inr(data.cashChange)],
    ["Cash and bank close INR", inr(data.cashClosing)],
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
  let retained = 0n;
  for (const a of data.accounts) {
    trial.addRow([
      a.name,
      a.kind,
      inr(a.opening),
      inr(a.debit),
      inr(a.credit),
      inr(a.closing),
    ]);
    if (["Income", "Expense"].includes(a.kind)) {
      pnl.addRow([a.name, inr(a.credit - a.debit)]);
      retained -= BigInt(a.closing);
    } else
      balance.addRow([
        a.kind,
        a.name,
        inr(a.kind === "Asset" ? a.closing : -a.closing),
      ]);
  }
  check(Number.isSafeInteger(Number(retained)), "REPORT_VALUE_LIMIT");
  balance.addRow(["Equity", "Cumulative earnings", inr(Number(retained))]);
  pnl.addRow(["Period result", inr(data.profit)]);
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
      inr(j.amount),
    ];
    journal.addRow(values);
    const pair = [j.debit, j.credit];
    if (pair.includes("Bank")) bank.addRow(values);
    if (pair.includes("Cash")) cash.addRow(values);
    const [incoming, outgoing] = pair.map((x) => ["Cash", "Bank"].includes(x));
    if (incoming !== outgoing)
      flow.addRow([...values, inr(incoming ? j.amount : -j.amount)]);
  }
  return book;
}
