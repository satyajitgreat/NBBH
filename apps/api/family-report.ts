import { familyConsentDrift } from "../../packages/familyEvidence.js";
import { shiftDrift } from "../../packages/shiftEvidence.js";
import { familyReturns } from "./familyReturns.js";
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
  coalesce((o.detail->>'cashDue')::boolean,false) "cashDue",
  (o.state='REFUNDED' or o.detail ? 'refundHistory') "hasRefund",
  ((o.state <> 'REFUNDED' and o.detail ?| array['exception','dispute','accessHold'])
    or case when o.state='APPROVED' then outstanding_payment(o.id) else false end) paused`;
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
  where o.event=$1 and ${available} and ($2='' or o.detail->>'classLabel'=$2 or exists(
      select from jsonb_array_elements(o.detail->'childGroups') child where child->>'classLabel'=$2))
    and ($3='' or strpos(lower(concat_ws(' ',o.id::text,o.detail->>'language2',o.detail->>'language3',
        o.detail->>'section',o.detail->>'academicYear',o.detail->>'receiptId',o.detail->>'invoiceNumber')),lower($3))>0
      or exists(select from jsonb_array_elements(o.detail->'childGroups') child
        where strpos(lower(concat_ws(' ',child->>'language2',child->>'language3',child->>'section',child->>'academicYear')),lower($3))>0))
    and ($4='all' or ($4='collected' and o.state='CLOSED')
      or ($4='refunded' and (o.state='REFUNDED' or o.detail ? 'refundHistory'))
      or ($4='stopped' and o.state in ('CANCELLED','EXPIRED'))
      or ($4='open' and o.state not in ('CLOSED','CANCELLED','EXPIRED','REFUNDED')))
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

// Reconcile pickup and subsequent return postings separately. Never infer stock
// from today's shelf counts or the cash collected across the entire shift.
export async function familyReport(
  db: DB,
  schoolId: string,
  query: unknown,
) {
  const {one,all}=db;
  const id = reportQuery.parse(query).order.toLowerCase();
  const o = await one(
    `select ${fields},e.name school,now() as checked,o.detail d,o.shift,o.cashier,
    ${familyConsentDrift} consent_drift, r.id receipt,r.tender,r.amount,r.card,r.loc paid_at,r.shift paid_shift,r.uid paid_by,
    i.id invoice,i.total billed,i.number,i.loc sold_at,i.shift sale_shift,i.items sold,
    s.started,s.closed,s.opening,s.uid cashier_id,s.loc drawer_loc, sc.latest,sc.expected,sc.status,
    ${shiftDrift} shift_drift,
    (select sum(amount) from receipt_tenders where receipt=r.id and kind='CASH') tendered,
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
   from moves where (loc=$2 or starts_with(loc,$2||'#')) and (
   source in (select f.case_id::text from guest_refunds f join guest_cases c on c.id=f.case_id where c.order_id=$1::text::uuid)
   or (split_part(source,':',1)=$1 and split_part(source,':',2) ~ '^[0-9]+$')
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
  // Refunds post to the case ID, separately from the original cash receipt.
  const payouts = await all(
    `select f.amount::float8 amount, c.amount::float8 requested, f.receipt, c.receipt original,
       d.approved, payout.closed, sc.status, sc.expected, sc.latest,
       (payout.uid=f.cashier and payout.loc=$2 and not ${shiftDrift}) drawer_ok,
       (select coalesce(sum(j.amount),0)::float8 from journal j
       where j.source=c.id::text and j.loc=$2 and j.debit='Advances' and j.credit='Cash') posted
     from guest_cases c join guest_refunds f on f.case_id=c.id
     join guest_decisions d on d.case_id=c.id
     join shifts payout on payout.id=f.shift
     left join shift_control sc on sc.id=f.shift where c.order_id=$1`,id,schoolId);
  const refunded = payouts.reduce((n,r)=>n+r.amount,0);
  const booked = (dr: string, cr: string): number =>
    entries.find((x) => x.debit === dr && x.credit === cr)?.amount ?? 0;
  const cash = booked("Cash", "Advances"),
    sales = booked("Advances", "Sales"),
    cost = booked("COGS", "Inventory");
  const ledger = { cash, sales, cost, advances: cash - sales - refunded, ...(refunded > 0 && { refunded }) };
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
  const items: (FamilyReport["items"][number] & {refunded:number})[] = d.items.map((i: any) => {
    const own = moves.filter((m) => m.sku === i.skuId);
    return {
      ...i,
      released: !!i.released,
      refunded: o.state === "REFUNDED"
        ? i.quantity - (i.issuedQuantity ?? (i.released ? i.quantity : 0))
        : (i.refundedQuantity ?? 0),
      held: own.reduce((n, m) => n + m.held, 0),
      out: own.reduce((n, m) => n - m.units, 0),
    };
  });
  const sum = (xs: typeof items) =>
    xs.reduce((n, x) => n + x.quantity * x.pricePaise, 0);
  const issued = (i: any) => i.issuedQuantity ?? (i.released ? i.quantity : 0);
  const released = items.map(i => ({...i, quantity: issued(i)})).filter(i => i.quantity > 0);
  const paid = ["CLOSED", "PART_RELEASED", "FUNDED", "REFUNDED"].includes(o.state),
    closed = o.state === "CLOSED" || o.state === "REFUNDED";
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
      !o.consent_drift,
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
        i.out === issued(i) && i.refunded >= 0 && i.out >= 0 &&
        i.out + i.refunded <= i.quantity &&
        (!closed || i.out + i.refunded === i.quantity) &&
        i.held ===
          ((paid || o.state === "APPROVED") ? i.quantity - i.out - i.refunded : 0),
    ) &&
      (!released.length || o.packed) &&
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
  if (payouts.length || o.hasRefund || items.some(i => i.refunded))
    verify("Refunds and uncollected copies",
      refunded > 0 && refunded === items.reduce((n,i)=>n+i.refunded*i.pricePaise,0) &&
      payouts.every(p=>p.approved && p.amount===p.requested && p.amount===p.posted &&
        p.receipt===o.receipt && p.original===o.receipt));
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
          !o.shift_drift
      : !drawer,
    drawer?.status === "SIGNED",
  );
  // A later cashier can refund an earlier sale. Signing the selling drawer
  // alone cannot certify a payout from another shift.
  if (payouts.length)
    verify("Refund shift counts and sign-off",
      payouts.every(p=>p.drawer_ok && (!p.closed ||
        (p.latest != null && p.latest===p.expected && ["READY","SIGNED"].includes(p.status)))),
      payouts.every(p=>p.closed && p.status==="SIGNED"));
  // Preserve the original handover and advance balances. Return credits and
  // exchange differences are separate movements against the issued invoice.
  const returns = o.invoice ? await familyReturns(db,o.invoice,schoolId) : [];
  const merchandiseCredits=returns.reduce((n,r)=>n+(r.posted?r.returnPaise:0),0);
  const replacementSales=returns.reduce((n,r)=>n+(r.posted?(r.replacementPaise??0):0),0);
  const adjusted={
    merchandiseCredits,replacementSales,
    netSales:sales-merchandiseCredits+replacementSales,
    netCash:cash-refunded+returns.reduce((n,r)=>n+r.cashPaise,0),
  };
  check(Object.values(adjusted).every(Number.isSafeInteger),"REPORT_VALUE_LIMIT");
  if (returns.length) {
    verify("Merchandise returns and exchanges",
      adjusted.netSales>=0 && adjusted.netCash-adjusted.netSales===ledger.advances &&
        !returns.some(r=>r.reconciliation==="Review"),
      !returns.some(r=>r.reconciliation==="Pending"));
  }
  if (o.has_action) verify("Check customer adjustments in Finance", false);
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
    ('draft','estimate','submit','claim','approve','revise','amend','confirmGuestChange','withdraw','reject','tender','cash','pack','proof','handover','guestDispute','resumeGuestOrder','guestRefund','decideGuestRefund','payGuestRefund')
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
  if (o.shift) {
    const reviews = await all(
      "select action,recorded from shift_reviews where shift=$1 and action in ('SIGN','REOPEN') order by revision",
      o.shift,
    );
    for (const review of reviews)
      add(review.action === "SIGN" ? "signShift" : "reopenShift", review.recorded);
  }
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
    returns,
    adjusted,
    checks,
    result,
  };
}
