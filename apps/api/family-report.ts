import { type DB, check } from "./core.js";
import {
  reportQuery,
  registerQuery,
  type FamilyEvent,
  type FamilyReport,
} from "../../packages/contracts/family-report.js";

const fields = `o.id,o.created,o.state,coalesce(o.detail->>'classLabel','') grade,
  o.detail->>'section' section,o.detail->>'academicYear' as year,
  array_remove(array[o.detail->>'language2',o.detail->>'language3'],null) languages,
  (o.detail->>'totalPaise')::float8 total,
  coalesce((o.detail->>'packed')::boolean,false) packed,
  coalesce((o.detail->>'cashDue')::boolean,false) "cashDue"`;
const available = "o.state <> 'DRAFT' and o.detail ? 'quoteId'";

export async function familyRegister(
  { all }: DB,
  school: string,
  query: unknown,
) {
  const {
    grade = "",
    q = "",
    scope = "all",
    page = "1",
  } = registerQuery.parse(query);
  const size = 20;
  const rows = await all(
    `select ${fields} from orders o
  where o.event=$1 and ${available} and ($2='' or o.detail->>'classLabel'=$2)
    and ($3='' or strpos(lower(concat_ws(' ',o.id::text,o.detail->>'language2',o.detail->>'language3',
        o.detail->>'section',o.detail->>'academicYear',o.detail->>'receiptId',o.detail->>'invoiceNumber')),lower($3))>0)
    and ($4='all' or ($4='collected' and o.state='CLOSED')
      or ($4='stopped' and o.state in ('CANCELLED','EXPIRED'))
      or ($4='open' and o.state not in ('CLOSED','CANCELLED','EXPIRED')))
    order by o.created desc,o.id desc limit $5 offset $6`,
    school,
    grade,
    q,
    scope,
    size + 1,
    (Number(page) - 1) * size,
  );
  return {
    page: Number(page),
    more: rows.length > size,
    rows: rows.slice(0, size),
  };
}

// Reconcile original pickup facts only. Never infer an order's stock movements
// from today's shelf counts or the cash collected across the entire shift.
export async function familyReport(
  { one, all }: DB,
  schoolId: string,
  query: unknown,
) {
  const { order: id } = reportQuery.parse(query);
  const o = await one(
    `select ${fields},e.name school,now() as checked,o.detail d,o.shift,o.cashier,
    c.detail consent, r.id receipt,r.tender,r.amount,r.card,r.loc paid_at,r.shift paid_shift,r.uid paid_by,
    i.id invoice,i.total billed,i.number,i.loc sold_at,i.shift sale_shift,i.items sold,
    s.started,s.closed,s.opening,s.uid cashier_id,s.loc drawer_loc, sc.latest,sc.expected,sc.status,
    (select recorded from shift_reviews where shift=o.shift and action='SIGN' order by revision desc limit 1) signed,
    (select sum(amount) from receipt_tenders where receipt=r.id and kind='CASH') tendered,
    exists(select from refunds where invoice=i.id and (approved is not null or expires>now())) has_refund,
    exists(select from customer_actions where invoice_id=i.id) has_action
   from orders o join events e on e.id=o.event
   left join quote_consents c on c.order_id=o.id and c.quote::text=o.detail->>'quoteId'
   left join receipts r on r.intent=o.id::text left join invoices i on i.intent=o.id::text
   left join shifts s on s.id=o.shift left join shift_control sc on sc.id=s.id
   where o.id=$1 and o.event=$2 and ${available}`,
    id,
    schoolId,
  );
  check(o, "NOT_FOUND", 404);
  const d = o.d;
  const moves = await all(
    `select at,extract(epoch from at)::text moment,sku,units,held
   from moves where loc=$2 and ((split_part(source,':',1)=$1 and split_part(source,':',2) ~ '^[0-9]+$')
   or (split_part(source,':',1)='release' and split_part(source,':',2)=$1
       and (source='release:'||$1 or source ~ '^release:[^:]+:[0-9]+$'))) order by at,id`,
    id,
    schoolId,
  );
  const entries = await all(
    `select debit,credit,sum(amount)::float8 amount from journal
   where split_part(source,':',1)=$1 and loc=$2 and (source=$1 or split_part(source,':',2) ~ '^[0-9]+$')
   group by debit,credit`,
    id,
    schoolId,
  );
  const costs = await all(
    `select sku,sum(units)::int copies,sum(units*unit_cost)::float8 cost from cost_history
   where invoice=$1 and basis='GUEST' group by sku`,
    o.invoice,
  );
  const booked = (dr: string, cr: string): number =>
    entries.find((x) => x.debit === dr && x.credit === cr)?.amount ?? 0;
  const cash = booked("Cash", "Advances"),
    sales = booked("Advances", "Sales"),
    cost = booked("COGS", "Inventory");
  const ledger = { cash, sales, cost, advances: cash - sales };
  const receipt = o.receipt
    ? {
        id: o.receipt,
        tender: Number(o.tender),
        amount: Number(o.amount),
        change: Number(o.tender) - Number(o.amount),
      }
    : null;
  const invoice = o.invoice
    ? { number: String(o.number), total: Number(o.billed) }
    : null;
  const drawer = o.started
    ? {
        id: o.shift,
        opening: Number(o.opening),
        status: o.status ?? "OPEN",
        expected: o.expected === null ? null : Number(o.expected),
        counted: o.latest === null ? null : Number(o.latest),
        variance:
          o.latest == null || o.expected == null
            ? null
            : Number(o.latest) - Number(o.expected),
      }
    : null;
  const items: FamilyReport["items"] = d.items.map((i: any) => {
    const own = moves.filter((m) => m.sku === i.skuId);
    return {
      ...i,
      released: !!i.released,
      held: own.reduce((n, m) => n + m.held, 0),
      out: own.reduce((n, m) => n - m.units, 0),
    };
  });
  const sum = (xs: typeof items) =>
    xs.reduce((n, x) => n + x.quantity * x.pricePaise, 0);
  const released = items.filter((i) => i.released);
  const paid = ["CLOSED", "PART_RELEASED", "FUNDED"].includes(o.state),
    closed = o.state === "CLOSED";
  const stopped = ["CANCELLED", "EXPIRED"].includes(o.state);
  const checks: FamilyReport["checks"] = [];
  function verify(label: string, matches: boolean, ready = true) {
    checks.push({
      label,
      status: !matches ? "Review" : ready ? "Match" : "Pending",
    });
  }
  const same = (lines: typeof items) =>
    lines?.length === items.length &&
    items.every((i) =>
      lines.some(
        (l) =>
          i.skuId === l.skuId &&
          i.quantity === l.quantity &&
          i.pricePaise === l.pricePaise &&
          i.edition === l.edition,
      ),
    );
  const waiting = o.state === "REVISION_REQUIRED" || stopped;
  verify(
    "Accepted quote",
    sum(items) === o.total &&
      new Set(items.map((i) => i.skuId)).size === items.length &&
      (waiting ||
        (same(o.consent?.items) &&
          o.consent.totalPaise === o.total &&
          [
            "recipeId",
            "recipeVersion",
            "classLabel",
            "language2",
            "language3",
            "section",
            "academicYear",
          ].every((k) => o.consent[k] === d[k]))),
    !waiting,
  );
  verify(
    "Receipt and change",
    paid
      ? !!receipt &&
          receipt.id === d.receiptId &&
          receipt.amount === o.total &&
          receipt.change >= 0 &&
          receipt.change === d.changePaise &&
          Number(o.tendered) === receipt.tender &&
          Number(o.card) === 0 &&
          o.paid_at === schoolId &&
          o.paid_shift === o.shift &&
          o.paid_by === o.cashier
      : !receipt,
    !stopped && paid,
  );
  verify(
    "Invoice and editions",
    released.length
      ? !!invoice &&
          invoice.total === o.total &&
          invoice.number === String(d.invoiceNumber) &&
          o.invoice === d.invoiceId &&
          o.sold_at === schoolId &&
          o.sale_shift === o.shift &&
          same(o.sold)
      : !invoice,
    closed,
  );
  verify(
    "Copies held and collected",
    items.every(
      (i) =>
        i.out === (i.released ? i.quantity : 0) &&
        i.held ===
          ((paid || o.state === "APPROVED") && !i.released ? i.quantity : 0),
    ) &&
      (!closed || (o.packed && released.length === items.length)) &&
      (!released.length || paid) &&
      moves.every(
        (m) =>
          items.some((i) => i.skuId === m.sku) ||
          (m.units === 0 &&
            moves
              .filter((x) => x.sku === m.sku)
              .reduce((n, x) => n + x.held, 0) === 0),
      ),
    closed,
  );
  verify(
    "Cash, advances and sales",
    cash === (paid ? o.total : 0) &&
      sales === sum(released) &&
      (!closed || ledger.advances === 0),
    closed,
  );
  verify(
    "Inventory cost",
    costs.length === released.length &&
      released.every((i) =>
        costs.some((c) => c.sku === i.skuId && c.copies === i.quantity),
      ) &&
      cost === costs.reduce((n, c) => n + c.cost, 0),
    closed,
  );
  verify(
    "Shift count and sign-off",
    paid
      ? !!drawer &&
          o.drawer_loc === schoolId &&
          o.cashier_id === o.cashier &&
          (!o.closed ||
            (drawer.variance === 0 &&
              ["READY", "SIGNED"].includes(drawer.status))) &&
          (drawer.status !== "SIGNED" || !!o.signed)
      : !drawer,
    drawer?.status === "SIGNED",
  );
  if (o.has_action || o.has_refund)
    verify("Check post-sale adjustments in Finance", false);
  const result = checks.some((c) => c.status === "Review")
    ? "Review"
    : stopped
      ? o.state === "EXPIRED"
        ? "Expired"
        : "Cancelled"
      : closed && checks.every((c) => c.status === "Match")
        ? "Reconciled"
        : "Pending";
  // Allowlist successful lifecycle events. Exclude actor identifiers, code values,
  // session data and reasons. Match stock deltas by PostgreSQL transaction time.
  const events = await all(
    `select a.op,a.at,extract(epoch from a.at)::text moment,
    (q.detail->>'totalPaise')::float8 amount from audit a
    left join quote_consents q on a.op='submit' and q.order_id=$1::uuid and q.accepted_at=a.at
    where a.ref=$1::text and a.outcome='OK' and a.op in
    ('draft','estimate','submit','claim','approve','revise','amend','withdraw','reject','tender','cash','pack','proof','handover')
    order by a.at,a.id`,
    id,
  );
  const history: FamilyEvent[] = events.map(({ op, at, amount, moment }) => {
    const changes = moves.filter((m) => m.moment === moment);
    return {
      op,
      at: at.toISOString(),
      ...(amount != null && { amount }),
      ...(changes.length && { moves: changes }),
    };
  });
  const add = (op: string, date: Date | null) => {
    if (date) history.push({ op, at: date.toISOString() });
  };
  add("openShift", o.started);
  add("closeShift", o.closed);
  add("signShift", o.signed);
  if (o.state === "EXPIRED" && moves.length) {
    const last = moves.at(-1)!;
    history.push({
      op: "expired",
      at: last.at.toISOString(),
      moves: moves.filter((m) => m.moment === last.moment),
    });
  }
  history.sort((a, b) => a.at.localeCompare(b.at));
  return {
    order: o,
    school: o.school,
    schoolId,
    asOf: o.checked,
    items,
    receipt,
    invoice,
    drawer,
    ledger,
    history,
    checks,
    result,
  };
}
