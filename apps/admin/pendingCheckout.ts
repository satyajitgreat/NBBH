// Keep the original per-device storage format so an interrupted sale survives
// an upgrade. Never pass stored networking options through to the API client.
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type PendingCheckout = {
  key: string;
  version: number;
  body: Record<string, unknown> & { saleIntentId: string };
  lines?: any[];
  bags?: any[];
};

const nonempty = (s: unknown) => typeof s === "string" && s.length > 0;

// null means empty. undefined means the counter must stop for review.
export function readPending(slot: string, storage?: Store): PendingCheckout | null | undefined {
  try {
    const raw = (storage ?? localStorage).getItem(slot);
    if (raw === null) return null;
    const { key, version, body, lines, bags } = JSON.parse(raw);
    if (
      !nonempty(key) || !Number.isSafeInteger(version) || version < 1 ||
      !nonempty(body?.shiftId) || !nonempty(body?.saleIntentId) || !nonempty(body?.quoteId) ||
      !Array.isArray(body.tenders) || !body.tenders.length ||
      (lines !== undefined && !Array.isArray(lines)) ||
      (bags !== undefined && !Array.isArray(bags))
    ) return undefined;
    return { key, version, body, lines, bags };
  } catch {
    return undefined;
  }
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
      store.setItem(slot, JSON.stringify(request));
      return readPending(slot, store)?.key === request.key;
    });
  } catch {
    throw Error("Unable to save checkout recovery details. No request was sent. Check this device before taking payment.");
  }
}

export async function clearCheckout(slot: string, key: string, storage?: Store) {
  return change(slot, () => {
    const store = storage ?? localStorage;
    if (readPending(slot, store)?.key !== key) return false;
    store.removeItem(slot);
    return true;
  });
}

export { checkTender, checkoutRejected } from "../../packages/checkout.ts";
