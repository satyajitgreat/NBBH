import { supplierBankQuery } from "./supplierQuery.js";
import { readStatement } from "../../packages/supplierStatement.js";
import { type DB, check, uuid } from "./core.js";

export {readStatement};
export const bankOps = new Set([
  "supplierBank",
  "importSupplierStatement",
  "reviewBankDebit",
]);
const pageSize = 50;
export const bankTotals = ({ one }: DB) =>
  one(`select statement_paise::float8 "statementPaise",bank_paise::float8 "bankPaise",
  matched,open_debits "openDebits",open_payments "openPayments",invalid from supplier_bank_control`);
export const openPayments = `select e.reference,e.publisher,e.amount::float8 "amountPaise",b.invoice
  from posted_supplier_entries e left join supplier_payment_documents b on b.entry_id=e.id
  where e.kind in ('ADVANCE','PAYMENT') and not exists(
  select from supplier_bank_status d where d.entry_id=e.id and d.state='MATCHED')
  order by e.created,e.reference`;
export async function bank(
  db: DB,
  op: string,
  actor: string,
  body: any,
  id: string,
  version: number,
  query: unknown = {},
) {
  const { one, all } = db;
  if (op === "supplierBank") {
    const control = await bankTotals(db);
    const { q, scope, page, paymentsPage } = supplierBankQuery.parse(query);
    const lines = await all(
      `select id,case when reviewer is null then 1 else 2 end version,
      statement_ref "statement",reference,importer,
      to_char(value_date,'YYYY-MM-DD') "valueDate",publisher,invoice,amount::float8 "amountPaise",state,
      candidate_id "entryId",ledger_publisher "entryPublisher",ledger_invoice "entryInvoice",
      posted_amount::float8 "entryPaise",proposer,approver,reviewer,reviewed,reason,
      to_char(posted_at at time zone 'Asia/Kolkata','YYYY-MM-DD') "postedDate"
      from supplier_bank_status where ($1::boolean or state not in ('MATCHED','VOID'))
      and ($2::text='' or strpos(lower(concat_ws(' ',statement_ref,reference,publisher,invoice,state)),lower($2))>0)
      order by (reviewer is null) desc,imported desc,reference,id limit $3 offset $4`,
      scope === "all",
      q,
      pageSize + 1,
      (page - 1) * pageSize,
    );
    const unmatched = await all(
      openPayments + " limit $1 offset $2",
      pageSize + 1,
      (paymentsPage - 1) * pageSize,
    );
    return {
      control,
      lines: lines.slice(0, pageSize),
      unmatched: unmatched.slice(0, pageSize),
      page,
      paymentsPage,
      hasMore: lines.length > pageSize,
      morePayments: unmatched.length > pageSize,
    };
  }
  if (op === "importSupplierStatement") {
    const lines = readStatement(body.csv).sort((a, b) =>
      a.reference < b.reference ? -1 : 1,
    );
    const statement = uuid();
    await all(
      "insert into supplier_statements(id,reference,importer,reason) values($1,$2,$3,$4)",
      statement,
      body.reference.toUpperCase(),
      actor,
      body.reason,
    );
    for (const line of lines) {
      await all(
        "select pg_advisory_xact_lock(hashtextextended('nbbh-bank:'||$1,0))",
        line.reference,
      );
      check(
        !(await one(
          `select 1 from supplier_debits d left join supplier_bank_reviews r on r.debit_id=d.id
        where d.reference=$1 and r.decision is distinct from 'VOID'`,
          line.reference,
        )),
        "DUPLICATE_BANK_REFERENCE",
      );
      check(
        await one(
          "select 1 where $1::date <= (now() at time zone 'Asia/Kolkata')::date",
          line.date,
        ),
        "FUTURE_BANK_DEBIT",
        422,
      );
      await all(
        `insert into supplier_debits(id,statement_id,value_date,reference,publisher,amount,invoice)
        values($1,$2,$3,$4,$5,$6,$7)`,
        uuid(),
        statement,
        line.date,
        line.reference,
        line.publisher,
        line.amount,
        line.invoice,
      );
    }
    return {
      id: statement,
      count: lines.length,
      amountPaise: lines.reduce((sum, l) => sum + l.amount, 0),
    };
  }
  check(
    await one("select id from supplier_debits where id=$1 for update", id),
    "NOT_FOUND",
    404,
  );
  const d = await one("select * from supplier_bank_status where id=$1", id);
  check(version === 1 && !d.reviewer, "STALE_VERSION", 412);
  check(actor !== d.importer, "INDEPENDENT_REVIEW", 403);
  if (body.decision === "MATCH") {
    check(actor !== d.proposer, "INDEPENDENT_REVIEW", 403);
    check(
      d.state === "READY" && d.candidate_id === body.entryId.toLowerCase(),
      "BANK_MATCH_REQUIRED",
    );
    const posted = await one(
      `select to_char($1::timestamptz at time zone 'Asia/Kolkata','YYYY-MM-DD')=
      to_char(value_date,'YYYY-MM-DD') same_day from supplier_debits where id=$2`,
      d.posted_at,
      id,
    );
    check(posted.same_day || body.dateChecked, "CHECK_VALUE_DATE", 422);
  }
  await all(
    `insert into supplier_bank_reviews(debit_id,entry_id,reviewer,reason,decision)
    values($1,$2,$3,$4,$5)`,
    id,
    body.entryId,
    actor,
    body.reason,
    body.decision,
  );
  return { id, state: body.decision === "MATCH" ? "MATCHED" : "VOID" };
}
