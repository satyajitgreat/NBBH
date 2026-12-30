// Keep the original per-device storage format so an interrupted sale survives
// an upgrade. Never pass stored networking options through to the API client.
import { checkTender, samePrice, type QuotedGroup } from "../../packages/checkout.ts";
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type PendingCheckout = {
  key: string;
  version: number;
  totalPaise?: number;
  body: Record<string, unknown> & { saleIntentId: string };
  lines?: any[];
  bags?: any[];
  quotedGroups?: QuotedGroup[];
};

const identifier = (s: unknown) => typeof s === "string" && /^[\w.-]{1,100}$/.test(s);
const pathId = (s: unknown) => identifier(s) && s !== "." && s !== "..";

function validBasketLine(item: any) {
  return identifier(item?.skuId) && typeof item.title === "string" &&
    Number.isSafeInteger(item.pricePaise) && item.pricePaise >= 0 &&
    Number.isSafeInteger(item.quantity) && item.quantity > 0 && item.quantity <= 100000;
}

function validPayment(body: any, totalPaise?: number) {
  if (!identifier(body?.shiftId) || !pathId(body.saleIntentId) || !identifier(body.quoteId) ||
      !Array.isArray(body.tenders) || body.tenders.length < 1 || body.tenders.length > 2) return false;
  const reservation = body.reservationConfirmed === true;
  if (reservation ? body.handoverConfirmed !== undefined : body.handoverConfirmed !== true ||
      body.reservationConfirmed !== undefined) return false;
  if (body.backorderConfirmed !== undefined && (!reservation || body.backorderConfirmed !== true))
    return false;
  if (Object.keys(body).length !== (body.backorderConfirmed ? 6 : 5)) return false;
  let cash = 0, card = 0;
  for (const payment of body.tenders) {
    if (payment?.kind === "CASH" && !cash && Object.keys(payment).length === 2)
      cash = payment.amountPaise;
    else if (payment?.kind === "CARD" && !card && Object.keys(payment).length === 3 &&
             identifier(payment.reference)) card = payment.amountPaise;
    else return false;
    checkTender(payment.amountPaise, payment.reference);
  }
  // Older browsers stored only the payment instructions and basket.
  if (totalPaise === undefined) return true;
  checkTender(totalPaise);
  return cash ? card < totalPaise && cash + card >= totalPaise : card === totalPaise;
}

// null means empty. undefined means the counter must stop for review.
export function readPending(slot: string, storage?: Store): PendingCheckout | null | undefined {
  try {
    const raw = (storage ?? localStorage).getItem(slot);
    if (raw === null) return null;
    return parsePending(raw);
  } catch {
    return undefined;
  }
}

function parsePending(raw: string): PendingCheckout | undefined {
  const { key, version, body, lines, bags, totalPaise, quotedGroups } = JSON.parse(raw);
  if (
    !pathId(key) || !Number.isSafeInteger(version) || version < 1 ||
    !validPayment(body, totalPaise) ||
    (lines !== undefined && (!Array.isArray(lines) || lines.length > 100 ||
      !lines.every(x => validBasketLine(x) && (x.later === undefined || typeof x.later === "boolean")))) ||
    (bags !== undefined && (!Array.isArray(bags) || bags.length > 10 ||
      !bags.every(b => identifier(b?.id) && Array.isArray(b.items) && b.items.length > 0 &&
        b.items.length <= 100 && b.items.every((x:any) => validBasketLine(x) &&
          ["HAND_OVER", "EXCLUDE"].includes(x.disposition)))))
  ) return undefined;
  const request: PendingCheckout = { key, version, body, lines, bags, ...(totalPaise === undefined ? {} : { totalPaise }) };
  if (quotedGroups !== undefined) {
    if (!pricedSelection({ groups: quotedGroups, totalPaise }, !!body.reservationConfirmed) ||
        !sameSelection(selection(request), quotedGroups)) return undefined;
    request.quotedGroups = quotedGroups;
  }
  return request;
}

// An incomplete status reply cannot authorize another submission.
export function checkoutLookup(reply: any) {
  if (reply?.state === "SUCCEEDED" && reply.result) return reply.result;
  if (reply?.state === "NOT_SEEN" && reply.result === undefined) return undefined;
  throw Error("Checkout status unclear. Keep the original payment and check with a supervisor.");
}

// The server returns one ordered group per bag, followed by any loose books.
// Quotes preserve scan order. A posted receipt may instead be in stock-lock
// order. Match each line exactly once, always inside its own group.
function sameSelection(expected: any[], groups: any[], mode: "quote" | "legacy" | "priced" = "quote") {
  if (groups.length !== expected.length) return false;
  return expected.every((group, i) => {
    const current = groups[i];
    if (!current || current.bagId !== group.bagId || current.groupId !== group.groupId ||
        !Array.isArray(current.items) || current.items.length !== group.items.length) return false;
    const remaining = [...current.items];
    for (const item of group.items) {
      const match = remaining.findIndex(actual => actual?.skuId === item.skuId &&
        actual.quantity === item.quantity && actual.disposition === item.disposition &&
        (mode !== "priced" || samePrice(actual, item)));
      if (match < 0 || (mode === "quote" && match !== 0)) return false;
      remaining.splice(match, 1);
    }
    return true;
  });
}

function pricedSelection(result: any, reserved: boolean) {
  if (!Number.isSafeInteger(result?.totalPaise) || result.totalPaise < 1 || result.totalPaise > 1e12 ||
      !Array.isArray(result.groups) || !result.groups.length) return false;
  let net = 0;
  for (const group of result.groups) {
    if (!Array.isArray(group?.items) || !group.items.length) return false;
    for (const item of group.items) {
      if (!validBasketLine(item)) return false;
      if (item.disposition === "EXCLUDE") {
        if (!group.bagId || (item.netPaise ?? 0) !== 0 || (item.discountPaise ?? 0) !== 0) return false;
        continue;
      }
      if (item.disposition !== "HAND_OVER" &&
          !(reserved && !group.bagId && item.disposition === "LATER")) return false;
      const gross = item.quantity * item.pricePaise;
      const discount = item.discountPaise ?? 0;
      if (!Number.isSafeInteger(gross) || !Number.isSafeInteger(discount) ||
          discount < 0 || discount > gross || (item.netPaise ?? gross) !== gross - discount) return false;
      net += gross - discount;
    }
  }
  return net === result.totalPaise;
}

export function matchesCounterQuote(body: any, quote: any) {
  return identifier(quote?.quoteId) && quote.currency === "INR" &&
    quote.version === body.cartRevision && quote.fulfilmentMode === body.fulfilmentMode &&
    Number.isFinite(Date.parse(quote.expiresAt)) && Number.isFinite(Date.parse(quote.serverTime)) &&
    Array.isArray(quote.warnings) && quote.warnings.every((w: unknown) => typeof w === "string" && w.trim()) &&
    pricedSelection(quote, body.fulfilmentMode === "SEPARATE") &&
    quote.warnings.length === quote.groups.reduce((n: number, g: any) =>
      n + g.items.filter((item: any) => item.disposition === "LATER").length, 0) &&
    sameSelection(body.groups, quote.groups);
}

export function matchesCheckoutReceipt(req: PendingCheckout, result: any): boolean {
  if (result?.commandId !== req.key || result.paymentStatus !== "PAID" ||
      result.fulfilmentStatus !== (req.body.reservationConfirmed ? "RESERVED" : "FULFILLED") ||
      ![result.invoiceId, result.invoiceNumber, result.receiptId].every(x => typeof x === "string" && x.trim()) ||
      (req.totalPaise !== undefined && req.totalPaise !== result.totalPaise) ||
      !Array.isArray(result.tenders) || !pricedSelection(result, !!req.body.reservationConfirmed))
    return false;
  const tenders = req.body.tenders;
  if (!Array.isArray(tenders) || result.tenders.length !== tenders.length) return false;
  let paid = 0, cash = 0;
  for (const [i, t] of tenders.entries()) {
    const actual = result.tenders[i];
    if (actual?.kind !== t.kind || actual.amountPaise !== t.amountPaise ||
        actual.reference !== t.reference) return false;
    paid += t.amountPaise;
    if (t.kind === "CASH") cash += t.amountPaise;
  }
  if (result.changePaise !== paid - result.totalPaise ||
      result.changePaise < 0 || (cash ? result.changePaise >= cash : result.changePaise !== 0)) return false;
  if (req.quotedGroups) return sameSelection(req.quotedGroups, result.groups, "priced");
  const expected = selection(req);
  return !expected.length || sameSelection(expected, result.groups, "legacy");
}

function selection(req: PendingCheckout) {
  const expected = (req.bags ?? []).map((bag, i) => ({
    groupId: "C" + i, bagId: bag.id, items: bag.items,
  }));
  if (req.lines?.length) expected.push({
    groupId: "G1", bagId: undefined,
    items: req.lines.map(item => ({ ...item, disposition: item.later ? "LATER" : "HAND_OVER" })),
  });
  return expected;
}

// Serialize only local comparisons and mutations. Older browsers retain the
// comparison but cannot make it atomic across concurrent pages.
async function change(slot: string, action: () => boolean): Promise<boolean> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return action();
  const cancel = new AbortController();
  const timer = setTimeout(() => cancel.abort(), 3000);
  try {
    return await locks.request(slot, { signal: cancel.signal }, action);
  } finally {
    clearTimeout(timer);
  }
}

export async function claimCheckout(slot: string, request: PendingCheckout, storage?: Store) {
  try {
    return await change(slot, () => {
      const store = storage ?? localStorage;
      if (store.getItem(slot) !== null) return false;
      const value = JSON.stringify(request);
      if (!parsePending(value)) return false;
      store.setItem(slot, value);
      return store.getItem(slot) === value;
    });
  } catch {
    throw Error("Unable to save checkout recovery details. No request was sent. Check this device before taking payment.");
  }
}

// Compare all persisted sale fields independently of the outer property order.
function paymentDetails({ key, version, body, lines, bags, totalPaise, quotedGroups }: PendingCheckout) {
  return JSON.stringify([key, version, body, lines, bags, totalPaise, quotedGroups]);
}

export function stillPending(slot: string, request: PendingCheckout, storage?: Store) {
  const current = readPending(slot, storage);
  return !!current && paymentDetails(current) === paymentDetails(request);
}

export async function clearCheckout(slot: string, request: PendingCheckout, storage?: Store) {
  return change(slot, () => {
    const store = storage ?? localStorage;
    if (!stillPending(slot, request, store)) return false;
    store.removeItem(slot);
    return store.getItem(slot) === null;
  });
}

export { checkTender, checkoutPrices, checkoutRejected } from "../../packages/checkout.ts";
