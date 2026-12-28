import { settlementQuery } from "../../packages/contracts/tradeQuery.js";
import { type DB, check, uuid } from "./core.js";

export const settlementOps = new Set([
  "settlementDesk",
  "settlementExcel",
  "customerReceipt",
  "applyCustomerBalance",
  "customerCreditNote",
  "reviewSettlement",
]);
type Split = { invoiceId: string; amountPaise: number };
type NoteLine = { skuId: string; amountPaise: number };
const total = (lines: { amountPaise: number }[]) =>
  lines.reduce((sum, l) => sum + l.amountPaise, 0);
const account = (kind: string) =>
  kind === "NOTE" ? "CustomerCredits" : "CustomerFunds";

async function checkLines(db: DB, invoice: string, lines: NoteLine[]) {
  check(
    new Set(lines.map((l) => l.skuId)).size === lines.length,
    "DUPLICATE_SKU",
    422,
  );
  const limits = await db.all(
    `select l.sku,l.quantity*l.unit_paise-coalesce((select sum(n.amount)
 from customer_note_lines n join customer_balances d on d.id=n.document_id
 where d.state='POSTED' and d.invoice_id=l.trade_id and n.sku=l.sku),0) remaining from trade_lines l where l.trade_id=$1`,
    invoice,
  );
  for (const l of lines)
    check(
      l.amountPaise <= Number(limits.find((x) => x.sku === l.skuId)?.remaining),
      "NOTE_EXCEEDS_LINE",
    );
}

async function validate(
  db: DB,
  debtor: string,
  allocations: Split[],
  noteId: string | null,
  amount: number,
  lines: NoteLine[],
  invoiceVersion?: number,
) {
  const ids = noteId ? [noteId] : allocations.map((x) => x.invoiceId);
  check(
    new Set(ids.map((x) => x.toLowerCase())).size === ids.length,
    "DUPLICATE_INVOICE",
    422,
  );
  check(
    amount > 0 &&
      amount <= 1e12 &&
      Number.isSafeInteger(amount) &&
      total(allocations) <= amount,
    "INVALID_ALLOCATION",
    422,
  );
  // Lock in one order and read exposure in a separate statement after competing writers finish.
  await db.all(
    "select id from trade where id=any($1::uuid[]) order by id for update",
    ids,
  );
  const invoices = await db.all(
    "select id,outstanding,version from exposure where id=any($1::uuid[]) and debtor=$2 and confirmed_by is not null",
    ids,
    debtor,
  );
  check(invoices.length === ids.length, "INVALID_INVOICE");
  if (noteId) {
    const invoice = invoices[0];
    if (invoiceVersion !== undefined)
      check(invoice.version === invoiceVersion, "STALE_VERSION", 412);
    await checkLines(db, noteId, lines);
    const reduction = Math.min(amount, Number(invoice.outstanding));
    if (invoiceVersion !== undefined)
      return reduction ? [{ invoiceId: noteId, amountPaise: reduction }] : [];
    check(
      total(lines) === amount &&
        total(allocations) === reduction &&
        allocations.every((x) => x.invoiceId === noteId),
      "STALE_CREDIT_NOTE",
      412,
    );
  }
  for (const l of allocations)
    check(
      l.amountPaise <=
        Number(
          invoices.find((i) => i.id === l.invoiceId.toLowerCase())?.outstanding,
        ),
      "OVER_ALLOCATION",
    );
  return allocations;
}

async function sourceBalance(db: DB, id: string, version?: number) {
  await db.one("select id from customer_documents where id=$1 for update", id);
  const s = await db.one(
    "select * from customer_balances where id=$1 and state='POSTED' and kind<>'APPLY'",
    id,
  );
  check(s, "INVALID_SOURCE");
  if (version !== undefined) check(s.version === version, "STALE_VERSION", 412);
  return s;
}

export async function settlements(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  const { one, all, post } = db;
  if (op === "settlementDesk") {
    const { party } = settlementQuery.parse(b);
    // Settlements and returns can refer to a paid or older invoice. Never
    // derive these choices from the paginated trade register.
    const invoices = party
      ? await all(
          `select e.id,e.version,e.debtor,e.reference,e.channel,e.confirmed_by,e.outstanding,t.stock_from,
        (select jsonb_agg(jsonb_build_object('skuId',l.sku,'quantity',l.quantity,'unitPaise',l.unit_paise)
          order by l.sku) from trade_lines l where l.trade_id=e.id) lines
       from exposure e join trade t on t.id=e.id
       where e.confirmed_by is not null and e.debtor=$1 order by e.reference,e.id`,
          party,
        )
      : [];
    return {
      invoices,
      parties: (await all("select id from debtors order by id")).map(
        (x) => x.id,
      ),
      items: await all(
        "select * from customer_register where ($1::text is null or debtor=$1) order by created desc,id",
        party || null,
      ),
    };
  }
  if (op === "settlementExcel") {
    const row = await one(
      "select * from customer_register where id::text=$1 and state='POSTED'",
      id,
    );
    check(row, "NOT_FOUND", 404);
    return row;
  }
  if (op !== "customerReceipt")
    check(
      /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
      "INVALID_ID",
      422,
    );
  if (op === "reviewSettlement") {
    await one("select id from customer_documents where id=$1 for update", id);
    const doc = await one("select * from customer_balances where id=$1", id);
    check(doc, "NOT_FOUND", 404);
    check(doc.version === v && doc.state === "PENDING", "STALE_VERSION", 412);
    check(doc.maker !== a.uid, "INDEPENDENT_REVIEW", 403);
    if (b.approve) {
      const s = doc.source_id ? await sourceBalance(db, doc.source_id) : null;
      const amount = Number(doc.amount);
      const { allocations, lines } = await one(
        "select allocations,lines from customer_register where id=$1",
        id,
      );
      if (s)
        check(
          s.debtor === doc.debtor &&
            Number(s.remaining) >= amount &&
            total(allocations) === amount,
          "INSUFFICIENT_BALANCE",
        );
      await validate(
        db,
        doc.debtor,
        allocations,
        doc.invoice_id,
        amount,
        lines,
      );
      const loc = "trade/" + doc.debtor,
        liability = account(s?.kind ?? doc.kind);
      if (!s)
        await post(
          loc,
          id,
          doc.kind === "NOTE" ? "SalesAllowances" : "Bank",
          liability,
          amount,
        );
      await post(loc, id, liability, "Receivable", total(allocations));
      await all(
        "update trade set version=version+1 where id in (select trade_id from customer_splits where document_id=$1) or id=$2",
        id,
        doc.invoice_id,
      );
    }
    await all(
      "insert into customer_reviews(document_id,reviewer,approved,reason) values($1,$2,$3,$4)",
      id,
      a.uid,
      b.approve,
      b.reason,
    );
    return { id, version: 2 };
  }
  const note = op === "customerCreditNote",
    apply = op === "applyCustomerBalance";
  const source = apply ? await sourceBalance(db, id, v) : null;
  const debtor = note
    ? (await one("select debtor from trade where id=$1", id))?.debtor
    : (source?.debtor ?? b.debtor);
  check(
    debtor && (await one("select id from debtors where id=$1", debtor)),
    "UNKNOWN_DEBTOR",
  );
  const amount = note
    ? total(b.lines)
    : apply
      ? total(b.allocations)
      : b.amountPaise;
  if (source) check(amount <= Number(source.remaining), "INSUFFICIENT_BALANCE");
  const splits = await validate(
    db,
    debtor,
    b.allocations ?? [],
    note ? id : null,
    amount,
    b.lines ?? [],
    note ? v : undefined,
  );
  const key = uuid();
  await all(
    `insert into customer_documents(id,kind,debtor,reference,proof,reason,maker,amount,source_id,invoice_id)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    key,
    note ? "NOTE" : apply ? "APPLY" : "RECEIPT",
    debtor,
    b.reference.toUpperCase(),
    b.proof ?? null,
    b.reason,
    a.uid,
    amount,
    source?.id ?? null,
    note ? id : null,
  );
  for (const l of splits)
    await all(
      "insert into customer_splits values($1,$2,$3)",
      key,
      l.invoiceId,
      l.amountPaise,
    );
  for (const l of b.lines ?? [])
    await all(
      "insert into customer_note_lines values($1,$2,$3)",
      key,
      l.skuId,
      l.amountPaise,
    );
  return { id: key, version: 1 };
}
