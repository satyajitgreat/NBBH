// Match the checkout contract before reserving the recovery slot. A manual
// card reference identifies an existing terminal slip, never a card number.
export function checkTender(amountPaise: number, reference?: string) {
  if (
    !Number.isSafeInteger(amountPaise) ||
    amountPaise < 1 ||
    amountPaise > 1e12
  ) {
    throw Error(
      "Enter a positive payment within the counter limit of ₹10,00,00,00,000.",
    );
  }
  if (reference !== undefined && !/^[\w.-]{1,100}$/.test(reference)) {
    throw Error(
      "Enter the card reference using only letters A–Z, digits, dots, hyphens or underscores.",
    );
  }
}

// Only definitive business rejections release this checkout. In particular,
// an unknown outcome, authorization failure or already-posted sale must keep
// the original command so staff can locate its receipt.
const rejectionStatus = new Map<string, number>([
  ["STOCK_CONFLICT", 409],
  ["BAG_CONFLICT", 409],
  ["SHORT_STOCK", 409],
  ["SAMPLE_PENDING", 409],
  ["WRONG_REPLACEMENT_ROUTE", 409],
  ["QUOTE_CHANGED", 409],
  ["STALE_VERSION", 412],
  ["QUOTE_EXPIRED", 409],
  ["NO_PICKUP_STAFF", 409],
  ["MODE_MISMATCH", 422],
  ["CASH_DENOMINATION", 422],
  ["CARD_SLIP_USED", 409],
  ["PROOF_USED", 409],
]);

export function checkoutRejected(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { status, code, retryable } = error as { status?: unknown; code?: unknown; retryable?: unknown };
  return (
    (retryable === undefined || retryable === false) &&
    typeof status === "number" &&
    typeof code === "string" &&
    rejectionStatus.get(code) === status
  );
}

type MobileLine = { skuId: string; title: string; quantity: number };
type QuotedItem = MobileLine & {
  disposition: string;
  pricePaise: number;
  discountPaise?: number;
  netPaise?: number;
};
export type QuotedGroup = { groupId: string; bagId?: string; items: QuotedItem[] };

// Freeze the reviewed prices, which can differ from the initial scan. Keep
// availability and other transient information out of the recovery record.
export function checkoutPrices(groups: QuotedGroup[]): QuotedGroup[] {
  return groups.map(({ groupId, bagId, items }) => ({
    groupId, bagId,
    items: items.map(({ skuId, title, quantity, disposition, pricePaise, discountPaise, netPaise }) =>
      ({ skuId, title, quantity, disposition, pricePaise, discountPaise, netPaise })),
  }));
}

export function samePrice(a: QuotedItem, b: QuotedItem) {
  return a.pricePaise === b.pricePaise && (a.discountPaise ?? 0) === (b.discountPaise ?? 0);
}

export type CashCheckout = {
  version: number;
  key: string;
  body: {
    saleIntentId: string;
    shiftId: string;
    quoteId: string;
    handoverConfirmed: true;
    tenders: [{ kind: "CASH"; amountPaise: number }];
  };
  totalPaise?: number;
  lines?: MobileLine[];
  quotedGroups?: QuotedGroup[];
};
export type MobilePayment = { raw: string; request: CashCheckout | null; refusal?: string };

export function cashRefusalCode(code: unknown): code is string {
  return typeof code === "string" &&
    (code === "SHIFT_REQUIRED" || (rejectionStatus.has(code) && code !== "CARD_SLIP_USED" && code !== "PROOF_USED"));
}

function validId(x: unknown) {
  return typeof x === "string" && /^[\w.-]{1,100}$/.test(x);
}
function pathId(x: unknown) {
  return validId(x) && x !== "." && x !== "..";
}
function validLine(x: MobileLine) {
  return (
    validId(x?.skuId) &&
    typeof x.title === "string" &&
    Number.isSafeInteger(x.quantity) &&
    x.quantity > 0 &&
    x.quantity <= 100000
  );
}

// Keep the exact text for the conditional delete. A damaged payment is never
// interpreted as an empty slot, and stored transport options are not replayed.
export function readMobilePayment(raw: string): MobilePayment {
  const invalid = { raw, request: null };
  try {
    const { key, version, body, totalPaise, lines, quotedGroups, refusal } = JSON.parse(raw);
    if (refusal !== undefined && !cashRefusalCode(refusal)) return invalid;
    if (
      !pathId(key) ||
      !Number.isSafeInteger(version) ||
      version < 1 ||
      !pathId(body?.saleIntentId) ||
      !validId(body.shiftId) ||
      !validId(body.quoteId) ||
      body.handoverConfirmed !== true ||
      Object.keys(body).length !== 5 ||
      !Array.isArray(body.tenders) ||
      body.tenders.length !== 1 ||
      body.tenders[0]?.kind !== "CASH" ||
      Object.keys(body.tenders[0]).length !== 2
    )
      return invalid;
    const tender = body.tenders[0].amountPaise;
    checkTender(tender);
    const request: CashCheckout = { key, version, body };
    // Older phones persisted only the original payment command.
    if (totalPaise !== undefined || lines !== undefined) {
      // Earlier devices stored the basket without its total. Validate it against the receipt.
      if (totalPaise !== undefined) checkTender(totalPaise);
      if (
        totalPaise > tender ||
        !Array.isArray(lines) ||
        !lines.length ||
        lines.length > 100 ||
        !lines.every(validLine) ||
        new Set(lines.map((x) => x.skuId)).size !== lines.length
      )
        return invalid;
      request.totalPaise = totalPaise;
      request.lines = lines.map(({ skuId, title, quantity }) => ({
        skuId,
        title,
        quantity,
      }));
    }
    if (quotedGroups !== undefined) {
      if (!request.lines || !matchesCashItems(request.lines, { groups: quotedGroups, totalPaise }))
        return invalid;
      request.quotedGroups = checkoutPrices(quotedGroups);
    }
    return { raw, request, refusal };
  } catch {
    return invalid;
  }
}

// A phone sells one group of loose books for immediate cash only. Check both
// the new POST response and an older command result before releasing the slot.
export function matchesCashReceipt(req: CashCheckout, result: any): boolean {
  const tender = req.body.tenders[0].amountPaise;
  if (
    result?.commandId !== req.key ||
    result.paymentStatus !== "PAID" ||
    result.fulfilmentStatus !== "FULFILLED" ||
    ![result.invoiceId, result.receiptId, result.invoiceNumber].every(
      (x) => typeof x === "string" && x.trim(),
    ) ||
    !Number.isSafeInteger(result.totalPaise) ||
    result.totalPaise < 1 ||
    result.totalPaise > tender ||
    result.changePaise !== tender - result.totalPaise ||
    (req.totalPaise !== undefined && req.totalPaise !== result.totalPaise) ||
    !Array.isArray(result.tenders) ||
    result.tenders.length !== 1 ||
    result.tenders[0]?.kind !== "CASH" ||
    result.tenders[0].amountPaise !== tender
  )
    return false;
  if (!matchesCashItems(req.lines, result)) return false;
  if (!req.quotedGroups) return true;
  const quoted = new Map(req.quotedGroups[0].items.map(item => [item.skuId, item]));
  return result.groups[0].items.every((item: QuotedItem) => {
    const original = quoted.get(item.skuId);
    return original && samePrice(original, item);
  });
}

export function matchesCashQuote(
  lines: MobileLine[],
  version: number,
  result: any,
): boolean {
  return (
    validId(result?.quoteId) &&
    result.version === version &&
    result.currency === "INR" &&
    result.fulfilmentMode === "IMMEDIATE" &&
    Number.isFinite(Date.parse(result.expiresAt)) &&
    Number.isSafeInteger(result.totalPaise) &&
    result.totalPaise > 0 &&
    result.totalPaise <= 1e12 &&
    matchesCashItems(lines, result)
  );
}
function matchesCashItems(
  lines: MobileLine[] | undefined,
  result: any,
): boolean {
  if (
    !Array.isArray(result.groups) ||
    result.groups.length !== 1 ||
    result.groups[0]?.groupId !== "G1" ||
    result.groups[0].bagId !== undefined
  )
    return false;
  const items = result.groups[0]?.items;
  if (
    !Array.isArray(items) ||
    !items.length ||
    items.length > 100 ||
    (lines && items.length !== lines.length)
  )
    return false;
  const requested = new Map(lines?.map((x) => [x.skuId, x.quantity]));
  const seen = new Set<string>();
  let total = 0;
  for (const item of items) {
    if (
      !validLine(item) ||
      item.disposition !== "HAND_OVER" ||
      seen.has(item.skuId) ||
      (lines && requested.get(item.skuId) !== item.quantity) ||
      !Number.isSafeInteger(item.pricePaise) ||
      item.pricePaise < 0
    )
      return false;
    seen.add(item.skuId);
    const gross = item.pricePaise * item.quantity;
    const discount = item.discountPaise ?? 0;
    if (
      !Number.isSafeInteger(gross) ||
      !Number.isSafeInteger(discount) ||
      discount < 0 ||
      discount > gross ||
      (item.netPaise ?? gross) !== gross - discount
    )
      return false;
    total += gross - discount;
  }
  return total === result.totalPaise;
}
