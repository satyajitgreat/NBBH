// The encrypted pending slot can hold one of these commands or a cash sale.
// Only these fields are passed back to the API. Never persist credentials.
export type CounterAction =
  | {
      op: "refund";
      body: {
        invoiceId: string;
        receiptId: string;
        skuId: string;
        quantity: number;
        reason: string;
        replacementSkuId?: string;
      };
    }
  | {
      op: "withdrawReturn";
      id: string;
      version: 1 | 2;
      body: { reason: string; noHandover: true };
    }
  | {
      op: "confirmReturnPayment";
      id: string;
      body: { amountPaise: number; reference: string; verified: true };
    }
  | {
      op: "completeExchange";
      id: string;
      version: 2;
      body: {
        verified: true;
        differencePaise: number;
        cashReceivedPaise?: number;
        payoutReference?: string;
      };
    };

export type ReturnRequest = CounterAction & {
  kind: "counter-return-v1";
  key: string;
  shiftId: string;
  location: string;
};
export type SavedReturn = { raw: string; service: ReturnRequest | null };

const code = (x: unknown) => typeof x === "string" && /^[\w.-]{1,100}$/.test(x);
export const documentId = (x: unknown) =>
  typeof x === "string" &&
  /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(x);
const reason = (x: unknown) =>
  typeof x === "string" && x.trim().length >= 3 && x.trim().length <= 300;
const amount = (x: number) => Number.isSafeInteger(x) && x > 0 && x <= 1e12;
const fields = (x: object, names: string[]) =>
  Object.keys(x).every((k) => names.includes(k));

function validRequest(item: ReturnRequest): boolean {
  const shared = ["kind", "key", "shiftId", "location", "op", "body"];
  if (
    !documentId(item.key) ||
    !code(item.shiftId) ||
    !code(item.location) ||
    !item.body ||
    typeof item.body !== "object" ||
    Array.isArray(item.body)
  )
    return false;
  if (item.op === "refund") {
    const b = item.body;
    return (
      fields(item, shared) &&
      fields(b, [
        "invoiceId",
        "receiptId",
        "skuId",
        "quantity",
        "reason",
        "replacementSkuId",
      ]) &&
      documentId(b.invoiceId) &&
      documentId(b.receiptId) &&
      code(b.skuId) &&
      Number.isSafeInteger(b.quantity) &&
      b.quantity >= 1 &&
      b.quantity <= 100000 &&
      reason(b.reason) &&
      (b.replacementSkuId === undefined || code(b.replacementSkuId))
    );
  }
  if (!documentId(item.id)) return false;
  if (item.op === "confirmReturnPayment") {
    const b = item.body;
    return (
      fields(item, [...shared, "id"]) &&
      fields(b, ["amountPaise", "reference", "verified"]) &&
      b.verified === true &&
      amount(b.amountPaise) &&
      code(b.reference)
    );
  }
  if (!fields(item, [...shared, "id", "version"])) return false;
  if (item.op === "withdrawReturn")
    return (
      (item.version === 1 || item.version === 2) &&
      fields(item.body, ["reason", "noHandover"]) &&
      item.body.noHandover === true &&
      reason(item.body.reason)
    );
  if (item.op !== "completeExchange" || item.version !== 2) return false;
  const {
    verified,
    differencePaise: due,
    cashReceivedPaise: cash,
    payoutReference: proof,
  } = item.body;
  return (
    fields(item.body, [
      "verified",
      "differencePaise",
      "cashReceivedPaise",
      "payoutReference",
    ]) &&
    verified === true &&
    Number.isSafeInteger(due) &&
    (due > 0
      ? cash !== undefined && amount(cash) && cash >= due
      : cash === undefined) &&
    (due < 0 ? code(proof) : proof === undefined)
  );
}

// A tagged but unreadable record must stay locked for review. Untagged
// records use the older cash checkout parser, including its invalid state.
export function readReturn(raw: string): SavedReturn | null {
  let item;
  try {
    item = JSON.parse(raw);
  } catch {
    return null;
  }
  if (item?.kind !== "counter-return-v1") return null;
  return { raw, service: validRequest(item) ? item : null };
}

export function returnOutcome(
  item: ReturnRequest,
  result: any,
  money: (p: number) => string,
): string | null {
  if (!documentId(result?.id)) return null;
  if (item.op === "refund") {
    if (
      result.version !== 1 ||
      !Number.isSafeInteger(result.refundPaise) ||
      result.refundPaise <= 0
    )
      return null;
    if (item.body.replacementSkuId) {
      if (
        !Number.isSafeInteger(result.replacementPaise) ||
        result.replacementPaise < 0 ||
        result.differencePaise !== result.replacementPaise - result.refundPaise
      )
        return null;
    } else if (
      result.differencePaise !== undefined ||
      result.replacementPaise !== undefined
    )
      return null;
    return (
      "Request " +
      result.id +
      " · " +
      money(result.refundPaise) +
      " · Wait for independent approval before payout or replacement."
    );
  }
  if (result.id !== item.id) return null;
  if (item.op === "withdrawReturn")
    return result.state === "WITHDRAWN"
      ? "Return " + item.id + " withdrawn. No payout or exchange."
      : null;
  if (item.op === "confirmReturnPayment")
    return result.version === 2
      ? "Completed payout recorded · " +
          money(item.body.amountPaise) +
          " · " +
          item.body.reference.toUpperCase() +
          " · Return " +
          item.id +
          ". Do not pay again."
      : null;
  const {
    differencePaise: due,
    cashReceivedPaise: cash,
    payoutReference: proof,
  } = item.body;
  if (
    result.state !== "EXCHANGED" ||
    !documentId(result.invoiceId) ||
    !documentId(result.receiptId) ||
    result.differencePaise !== due ||
    result.cashReceivedPaise !== cash ||
    result.changePaise !== (cash === undefined ? undefined : cash - due) ||
    result.payoutReference !== proof?.toUpperCase()
  )
    return null;
  const terms =
    cash !== undefined
      ? "Cash " + money(cash) + " · Change " + money(cash - due)
      : proof
        ? "Payout " + money(-due) + " · " + proof.toUpperCase()
        : "Even exchange";
  return (
    "Replacement invoice " +
    result.invoiceId +
    " · Receipt " +
    result.receiptId +
    " · " +
    terms +
    ". Check the handover record. Do not exchange or pay again."
  );
}

// Only a refusal of the actual write can clear the outstanding action.
// Status reads, transport failures, permission errors and key conflicts cannot.
const refusal = new Map<number, Set<string>>([
  [
    409,
    new Set([
      "APPROVAL_INVALID",
      "EXCHANGE_NOT_APPROVED",
      "RETURN_WINDOW_CLOSED",
      "RETURN_PENDING",
      "OVER_RETURN",
      "REFUND_CHANGED",
      "INSUFFICIENT_DRAWER_CASH",
      "WITHDRAWAL_UNAVAILABLE",
      "CHECK_RETURN_PAYMENT",
      "PAYMENT_UNDER_REVIEW",
      "SEPARATE_EVIDENCE_REQUIRED",
      "PROOF_USED",
      "WAIVER_REQUIRED",
      "SHORT_STOCK",
      "STOCK_CONFLICT",
      "BAG_CONFLICT",
      "QUOTE_CHANGED",
      "QUOTE_EXPIRED",
      "PERIOD_CLOSED",
      "SHIFT_CLOSED",
    ]),
  ],
  [412, new Set(["STALE_VERSION"])],
  [
    422,
    new Set([
      "INVALID_INPUT",
      "ORIGINAL_RECEIPT_REQUIRED",
      "CHECK_EXCHANGE_CASH",
      "CASH_DENOMINATION",
      "CHECK_EXCHANGE_PAYOUT",
    ]),
  ],
]);
export function returnRefused(error: unknown) {
  const e = error as { status?: number; code?: string };
  return (
    typeof e?.status === "number" &&
    typeof e.code === "string" &&
    refusal.get(e.status)?.has(e.code) === true
  );
}

export function checkReturnItems(sale: any, invoiceId: string) {
  if (
    typeof sale?.invoiceId !== "string" ||
    sale.invoiceId.toLowerCase() !== invoiceId ||
    !Array.isArray(sale.items) ||
    new Set(sale.items.map((item: any) => item?.skuId)).size !==
      sale.items.length ||
    !sale.items.every(
      (item: any) =>
        code(item?.skuId) &&
        Number.isSafeInteger(item.issued) &&
        item.issued > 0 &&
        Number.isSafeInteger(item.returned) &&
        item.returned >= 0 &&
        item.returned <= item.issued &&
        Number.isSafeInteger(item.remainingPaise) &&
        item.remainingPaise >= 0 &&
        typeof item.pending === "boolean",
    ) ||
    (sale.window != null &&
      (typeof sale.window.late !== "boolean" ||
        !["BLOCK", "REVIEW"].includes(sale.window.mode)))
  )
    throw Error(
      "Check the original invoice, receipt and remaining book quantities before continuing.",
    );
}

export function returnableCopies(sale: any, line: any): number {
  if (
    !line ||
    line.pending ||
    line.remainingPaise === 0 ||
    (sale.window?.late && sale.window.mode !== "REVIEW")
  )
    return 0;
  return Math.min(100000, line.issued - line.returned);
}

export function validReturnInput(
  units: string,
  available: number,
  why: string,
  replacement: string,
) {
  return (
    /^\d+$/.test(units) &&
    Number(units) > 0 &&
    Number(units) <= available &&
    reason(why) &&
    (!replacement.trim() || code(replacement.trim()))
  );
}
