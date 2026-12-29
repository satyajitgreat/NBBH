import { customerActionQuery } from "../../packages/contracts/tradeQuery.js";
import { type DB, check, uuid } from "./core.js";
import { checkSettlementPosting, settlements } from "./settlements.js";
import { checkCredit, trade, tradeTerms } from "./trade.js";

export const actionOps = new Set([
  "customerActions",
  "receiveCustomerReturn",
  "requestDisbursement",
  "requestSettlementReversal",
  "reviewCustomerAction",
  "finishCustomerRefund",
]);

async function original(db: DB, id: string, verifyPosting = true) {
  await db.one("select id from customer_documents where id=$1 for update", id);
  const doc = await db.one("select * from customer_balances where id=$1", id);
  check(doc?.state === "POSTED", "POSTED_DOCUMENT_REQUIRED");
  if (verifyPosting) await checkSettlementPosting(db, doc.id);
  return doc;
}
async function inspect(db: DB, id: string, lines: any[]) {
  const invoice = await db.one(
    "select * from trade where id=$1 for update",
    id,
  );
  check(
    invoice?.confirmed_by && (invoice.channel !== "ROUTED"||invoice.stock_from),
    "PHYSICAL_INVOICE_REQUIRED",
  );
  check(
    new Set(lines.map((x) => x.skuId)).size === lines.length,
    "DUPLICATE_SKU",
    422,
  );
  check(
    !(await db.one("select from disputed_routes where invoice=$1", id)),
    "ROUTE_DISPUTED",
  );
  const capacity = await db.all(
    'select * from return_capacity where "invoiceId"=$1',
    id,
  );
  const items = [];
  let amount = 0,
    cost = 0;
  for (const item of [...lines].sort((a, b) =>
    a.skuId.localeCompare(b.skuId),
  )) {
    const { skuId, quantity, damaged } = item;
    const row = capacity.find((x) => x.skuId === skuId);
    check(
      row && quantity <= row.units && damaged <= quantity,
      "INVALID_RETURN_QUANTITY",
    );
    // Spread the remaining commercial net over outstanding copies. Final units absorb rounding.
    const amountPaise = Number(
      (BigInt(row.netPaise) * BigInt(quantity)) / BigInt(row.units),
    );
    check(amountPaise > 0, "NO_RETURN_VALUE");
    check(
      item.amountPaise === undefined || item.amountPaise === amountPaise,
      "STALE_RETURN",
      412,
    );
    items.push({ skuId, quantity, damaged, amountPaise });
    amount += amountPaise;
    cost += Number(row.cost) * quantity;
  }
  check(amount <= 1e12 && Number.isSafeInteger(cost), "INVALID_TOTAL", 422);
  return { invoice, items, amount, cost };
}
async function principal(db: DB, doc: any, amount?: number) {
  const row = await db.one(
    'select "principalPaise" available from customer_register where id=$1',
    doc.id,
  );
  const value = amount ?? row.available;
  check(
    value <= row.available &&
      (doc.kind === "RECEIPT" || value === row.available),
    "INVALID_REVERSAL_AMOUNT",
  );
  return value;
}
async function unwindReceipt(db: DB, doc: any, id: string, value: number) {
  await principal(db, doc, value);
  const loc = "trade/" + doc.debtor;
  await db.all(
    "insert into journal(loc,source,debit,credit,amount) values($1,$2,'CustomerFunds','Bank',$3)",
    loc,
    id,
    value,
  );
  const applied = Math.max(0, value - Number(doc.remaining));
  if (!applied) return;
  let left = applied;
  for (const line of await db.all(
    'select s.trade_id,s.amount from posted_splits s join trade t on t.id=s.trade_id where s.document_id=$1 order by t.reference collate "C",t.id',
    doc.id,
  )) {
    const offset = Math.min(left, Number(line.amount));
    await db.all(
      "insert into reversal_splits values($1,$2,$3)",
      id,
      line.trade_id,
      offset,
    );
    await db.all(
      "update trade set version=version+1 where id=$1",
      line.trade_id,
    );
    left -= offset;
    if (!left) break;
  }
  check(!left, "INSUFFICIENT_ALLOCATION");
  await db.all(
    "insert into journal(loc,source,debit,credit,amount) values($1,$2,'Receivable','CustomerFunds',$3)",
    loc,
    id,
    applied,
  );
}
async function reversible(db: DB, doc: any) {
  check(
    !(await db.one(
      "select 1 from action_reviews where credit_note=$1",
      doc.id,
    )),
    "PHYSICAL_RETURN_LINKED",
  );
  check(
    !(await db.one(
      `select 1 from customer_balances where source_id=$1 and state='POSTED'
 union all select 1 from customer_action_status where document_id=$1 and state in ('AUTHORIZED','PAID')`,
      doc.id,
    )),
    "BALANCE_ALREADY_USED",
  );
  check(
    !(await db.one(
      "select 1 from exchange_postings where application=$1",
      doc.id,
    )),
    "EXCHANGE_LINKED",
  );
  if (doc.source_id) await original(db, doc.source_id);
  await db.all(
    "select id from trade where id in(select trade_id from customer_splits where document_id=$1) or id=$2 order by id for update",
    doc.id,
    doc.invoice_id,
  );
  if (doc.kind === "NOTE")
    check(
      !(await db.one(
        "select 1 from customer_action_status where invoice_id=$1 and state='POSTED'",
        doc.invoice_id,
      )),
      "PHYSICAL_RETURN_LINKED",
    );
  else
    check(
      !(await db.one(
        `select 1 from customer_splits s join customer_balances d on d.invoice_id=s.trade_id
 where s.document_id=$1 and d.state='POSTED'`,
        doc.id,
      )),
      "CREDIT_NOTE_LINKED",
    );
}

export async function customerActions(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  id = id.toLowerCase();
  const { one, all, post, move } = db;
  if (op === "customerActions") {
    const { party } = customerActionQuery.parse(b);
    return {
      items: await all(
        "select * from action_details where ($1::text is null or debtor=$1) order by created desc,id",
        party || null,
      ),
      eligible:
        party === ""
          ? []
          : await all(
              `select c."invoiceId",c."skuId",c.units,c."netPaise"::float8,
                w.policy,w.deadline,w.expired,w."allowException"
              from trade t join return_capacity c on c."invoiceId"=t.id
              join return_windows w on w.id=t.id
              where ($1::text is null or t.debtor=$1) and t.confirmed_by is not null
                and c.units>0 and c."netPaise">0
                and not exists(select from disputed_routes d where d.invoice=c."invoiceId")
                and not exists(select from customer_action_status a where a.invoice_id=c."invoiceId" and a.state='PENDING')
              order by t.reference,t.id,c."skuId"`,
              party ?? null,
            ),
    };
  }
  check(
    /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
    "INVALID_ID",
    422,
  );
  if (op !== "reviewCustomerAction" && op !== "finishCustomerRefund") {
    const kind =
      op === "receiveCustomerReturn"
        ? "RETURN"
        : op === "requestDisbursement"
          ? "REFUND"
          : "REVERSE";
    let amount,
      lines: any[] = [];
    if (kind === "RETURN") {
      const r = await inspect(db, id, b.lines);
      check(r.invoice.version === v, "STALE_VERSION", 412);
      check(
        !(await one(
          "select 1 from customer_action_status where invoice_id=$1 and state='PENDING'",
          id,
        )),
        "INSPECTION_PENDING",
      );
      check(
        !(await one(
          "select 1 from customer_action_status where invoice_id=$1 and state='POSTED' and upper(proof)=upper($2)",
          id,
          b.proof,
        )),
        "DUPLICATE_RETURN_EVIDENCE",
      );
      amount = r.amount;
      lines = r.items;
    } else {
      const doc = await original(db, id);
      check(doc.version === v, "STALE_VERSION", 412);
      if (kind === "REFUND") {
        check(
          doc.kind !== "APPLY" && Number(doc.remaining) >= b.amountPaise,
          "INSUFFICIENT_BALANCE",
        );
        amount = b.amountPaise;
      } else {
        await reversible(db, doc);
        amount = await principal(db, doc, b.amountPaise);
      }
    }
    const created = await one(
      `insert into customer_actions(id,kind,reference,reason,proof,maker,invoice_id,document_id,amount,lines)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id,1 version`,
      uuid(),
      kind,
      b.reference.toUpperCase(),
      b.reason,
      b.proof,
      a.uid,
      kind === "RETURN" ? id : null,
      kind === "RETURN" ? null : id,
      amount,
      JSON.stringify(lines),
    );
    if (kind === "RETURN") {
      const window = await one("select * from return_windows where id=$1", id);
      check(!window.expired || window.allowException, "RETURN_WINDOW_CLOSED");
      check(!window.expired || b.exception, "EXCEPTION_REASON_REQUIRED", 422);
      let replacement = null;
      if (b.replacement) {
        const t = await one("select debtor,channel,stock_from,authority from trade where id=$1", id);
        const prices = await all(
          "select sku,cost from products where sku=any($1) order by sku for share",
          b.replacement.lines.map((l: any) => l.skuId),
        );
        const next = {
          ...b.replacement,
          reference: b.replacement.reference.toUpperCase(),
          debtor: t.debtor,
          channel: t.channel,
          stockFrom: t.stock_from,
          authority: t.authority ?? "NONE",
          lines: b.replacement.lines.map((l: any) => ({
            ...l,
            costPaise: Number(prices.find((p) => p.sku === l.skuId)?.cost),
          })),
        };
        const terms = await tradeTerms(db, next);
        check(terms.invoice <= 1e12, "INVALID_TOTAL", 422);
        replacement = { ...next, invoice: terms.invoice };
      }
      await all(
        "insert into return_terms values($1,$2,$3,$4,$5)",
        created.id,
        window.policy_id,
        window.deadline,
        window.expired ? b.exception : null,
        replacement,
      );
    }
    return created;
  }
  await one("select id from customer_actions where id=$1 for update", id);
  const x = await one("select * from customer_action_status where id=$1", id);
  check(x && x.version === v, "STALE_VERSION", 412);
  const amount = Number(x.amount);
  if (op === "finishCustomerRefund") {
    check(x.state === "AUTHORIZED", "AUTHORIZATION_REQUIRED");
    // An unpaid cancellation only releases the authorization.
    const doc = await original(db, x.document_id, b.paid);
    const ref = b.reference.toUpperCase();
    if (b.paid) {
      await all("insert into customer_bank_refs values($1)", ref);
      await post(
        "trade/" + doc.debtor,
        id,
        doc.kind === "NOTE" ? "CustomerCredits" : "CustomerFunds",
        "Bank",
        amount,
      );
    }
    await all(
      "insert into refund_results(action_id,paid,reference,actor,reason) values($1,$2,$3,$4,$5)",
      id,
      b.paid,
      ref,
      a.uid,
      b.reason,
    );
    return { id, version: 3 };
  }
  check(x.state === "PENDING", "CLOSED_ACTION");
  check(x.maker !== a.uid, "INDEPENDENT_REVIEW", 403);
  let note = null,
    restoreDebtor = null;
  if (b.approve) {
    if (x.kind === "RETURN") {
      const { invoice, items, cost } = await inspect(db, x.invoice_id, x.lines);
      const draft = await settlements(
        db,
        "customerCreditNote",
        { uid: x.maker },
        {
          reference: "RET-" + id,
          reason: x.reason,
          proof: x.proof,
          lines: items.map(({ skuId, amountPaise }) => ({
            skuId,
            amountPaise,
          })),
        },
        invoice.id,
        invoice.version,
      );
      await settlements(db, "reviewSettlement", a, b, draft.id, 1);
      note = draft.id;
      for (const l of items) {
        const p = await one(
          "select cost from products where sku=$1 for share",
          l.skuId,
        );
        const line = await one(
          "select cost_paise from trade_lines where trade_id=$1 and sku=$2",
          invoice.id,
          l.skuId,
        );
        check(
          p.cost === line.cost_paise ||
            Number(p.cost) === Number(line.cost_paise),
          "CHECK_COST",
        );
        if (l.quantity > l.damaged)
          await move(invoice.stock_from??"shop", l.skuId, l.quantity - l.damaged, 0, id);
        if (l.damaged) await move((invoice.stock_from??"shop")+"#inspection", l.skuId, l.damaged, 0, id);
      }
      await post("trade/" + invoice.debtor, id, "Inventory", "COGS", cost);
      const terms = await one(
        "select replacement from return_terms where action_id=$1",
        id,
      );
      if (terms?.replacement) {
        // Older pending proposals did not retain the physical route.
        // The locked original invoice owns the issuing site and authority.
        const sale = {
          ...terms.replacement,
          stockFrom: invoice.stock_from,
          authority: invoice.authority ?? "NONE",
        };
        const maker = { uid: x.maker };
        const balance = await one(
          "select remaining,version from customer_balances where id=$1",
          note,
        );
        const applied = Math.min(Number(balance.remaining), sale.invoice);
        const bill = await trade(db, "tradeDraft", maker, sale, "", 0);
        await trade(db, "tradeConfirm", a, {}, bill.id, bill.version, applied);
        let application = null;
        if (applied) {
          const offset = await settlements(
            db,
            "applyCustomerBalance",
            maker,
            {
              reference: "EX-" + id,
              reason: x.reason,
              allocations: [{ invoiceId: bill.id, amountPaise: applied }],
            },
            note,
            balance.version,
          );
          await settlements(
            db,
            "reviewSettlement",
            a,
            b,
            offset.id,
            offset.version,
          );
          application = offset.id;
        }
        await all(
          "insert into exchange_postings values($1,$2,$3,$4)",
          id,
          bill.id,
          application,
          applied,
        );
      }
    } else {
      const doc = await original(db, x.document_id);
      if (x.kind === "REFUND")
        check(Number(doc.remaining) >= amount, "INSUFFICIENT_BALANCE");
      else {
        await reversible(db, doc);
        restoreDebtor = doc.debtor;
        await one("select id from debtors where id=$1 for update", doc.debtor);
        if (doc.kind === "RECEIPT") await unwindReceipt(db, doc, id, amount);
        else {
          await all(
            "insert into reversal_splits select $1,trade_id,amount from customer_splits where document_id=$2",
            id,
            doc.id,
          );
          await all(
            "insert into journal(loc,source,debit,credit,amount) select loc,$1,credit,debit,amount from journal where source=$2",
            id,
            doc.id,
          );
          await all(
            "update trade set version=version+1 where id in(select trade_id from customer_splits where document_id=$1) or id=$2",
            doc.id,
            doc.invoice_id,
          );
        }
      }
    }
  }
  await all(
    "insert into action_reviews(action_id,reviewer,approved,reason,credit_note) values($1,$2,$3,$4,$5)",
    id,
    a.uid,
    b.approve,
    b.reason,
    note,
  );
  if (restoreDebtor) await checkCredit(db, restoreDebtor, 0n);
  return { id, version: 2 };
}
