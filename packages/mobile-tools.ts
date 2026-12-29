import { matchesBookScan } from "./sku.ts";
import type { AllocationLine } from "./offline.ts";
// A disconnected counter cannot discover a new stop, but a stop already
// acknowledged on this installation must survive a restart without network.
export function counterRestriction(
  store: {
    getItemAsync: (k: string) => Promise<string | null>;
    setItemAsync: (k: string, v: string) => Promise<void>;
    deleteItemAsync: (k: string) => Promise<void>;
  },
  read: () => Promise<{ mode: string }>,
) {
  const key = "nbbh_counter_restricted";
  let pending: Promise<boolean> | undefined,
    stopped = false,
    revision = 0;
  let writing = Promise.resolve();
  function persist(hold: boolean) {
    const next = writing.then(() =>
      hold ? store.setItemAsync(key, "1") : store.deleteItemAsync(key),
    );
    writing = next.catch(() => {});
    return next;
  }
  function mark() {
    revision++;
    stopped = true;
    return persist(true);
  }
  async function check() {
    const at = revision;
    await writing;
    const saved = await store.getItemAsync(key);
    stopped = stopped || saved !== null;
    let remote;
    try {
      remote = await read();
    } catch {
      return stopped;
    }
    if (at !== revision) return true;
    if (remote.mode !== "OPEN") {
      stopped = true;
      if (!saved) await persist(true);
    } else {
      if (saved !== null) await persist(false);
      if (at === revision) stopped = false;
    }
    return stopped;
  }
  return Object.assign(
    () =>
      (pending ??= check().finally(() => {
        pending = undefined;
      })),
    { mark },
  );
}
// Read the merchant address only. Never open a payment link or retain QR metadata.
export function signAddress(raw: string) {
  const fail = () => {
    throw Error("Scan one UPI merchant sign or check the address manually.");
  };
  if (raw.length > 2048 || !/^upi:\/\/pay\?/i.test(raw) || /[#\r\n]/.test(raw))
    return fail();
  const addresses: string[] = [];
  try {
    for (const part of raw.slice(10).split("&")) {
      const eq = part.indexOf("=");
      if (eq < 1) return fail();
      if (decodeURIComponent(part.slice(0, eq)).toLowerCase() === "pa")
        addresses.push(decodeURIComponent(part.slice(eq + 1)));
    }
  } catch {
    return fail();
  }
  if (
    addresses.length !== 1 ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{1,99}@[a-zA-Z0-9][a-zA-Z0-9.-]{1,63}$/.test(
      addresses[0],
    )
  )
    return fail();
  return addresses[0].toLowerCase();
}
export function scanCode(text: string) {
  const code = text.trim();
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(code))
    throw Error("Scan a product barcode or bag ID, or enter it manually.");
  return code;
}
// Match the physical scan against the returned product, never a title suggestion.
// Offline allocations continue to use only their issued SKU and bag identifiers.
export function matchesCounterScan(
  product: {skuId:string;barcode?:string|null;suggestion?:boolean},
  code:string,
) {
  return !product.suggestion && (
    product.skuId.toUpperCase() === code.toUpperCase() ||
    matchesBookScan(product.barcode ?? null, product.skuId, code)
  );
}
export function scanLeased(
  lines: AllocationLine[],
  current: Record<number, string>,
  text: string,
) {
  const code = scanCode(text);
  const bags = lines.flatMap((l, i) => (l.bagId === code ? [i] : []));
  const products = lines.flatMap((l, i) =>
    l.skuId === code && l.remaining > 0 ? [i] : [],
  );
  if ((bags.length && products.length) || products.length > 1)
    throw Error("More than one source matches. Select quantities manually.");
  const changed = { ...current };
  if (bags.length) {
    for (const i of bags) {
      const line = lines[i];
      if (
        line.opened ||
        line.remaining !== line.quantity ||
        Number(current[i] || 0) !== 0
      )
        throw Error("This set is opened, unavailable or already selected.");
      changed[i] = String(line.remaining);
    }
  } else {
    if (!products.length) throw Error("No available match in your allocation.");
    const i = products[0],
      line = lines[i];
    if (line.bagId && !line.opened)
      throw Error("Scan the sealed bag or use manual quantities to open it.");
    const selected = current[i] ?? "";
    if (!/^\d*$/.test(selected) || Number(selected) >= line.remaining)
      throw Error("Check allocated quantity.");
    changed[i] = String(Number(selected) + 1);
  }
  return changed;
}
function escape(value: unknown) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
export function receiptHTML(receipt: any) {
  if (
    !receipt.receiptId ||
    !receipt.invoiceNumber ||
    receipt.paymentStatus !== "PAID" ||
    !Array.isArray(receipt.groups)
  )
    throw Error("Recover the confirmed receipt before printing.");
  const amount = (p: number) => {
    if (!Number.isSafeInteger(p) || p < 0) throw Error("Check receipt amount.");
    return "₹" + (p / 100).toFixed(2);
  };
  const items = receipt.groups
    .flatMap((g: any) => g.items)
    .filter((i: any) => i.disposition === "HAND_OVER");
  if (
    !items.length ||
    items.some((i: any) => !Number.isSafeInteger(i.quantity) || i.quantity <= 0)
  )
    throw Error("Check printed items.");
  const values = items.map((i: any) => i.netPaise ?? i.quantity * i.pricePaise);
  if (values.reduce((n: number, v: number) => n + v, 0) !== receipt.totalPaise)
    throw Error("Check receipt totals.");
  return (
    '<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:4mm}body{font:12px sans-serif;color:black;max-width:72mm;overflow-wrap:anywhere}h1{font-size:16px}p{border-bottom:1px dashed #666;padding-bottom:6px}</style></head><body><h1>Navin Bharati Book House</h1>Cash receipt copy · ' +
    escape(receipt.invoiceNumber) +
    "<p>" +
    escape(receipt.receiptId) +
    "</p>" +
    items
      .map(
        (i: any, j: number) =>
          "<p>" +
          escape(i.skuId) +
          " · " +
          escape(i.title) +
          "<br>" +
          i.quantity +
          " × " +
          amount(i.pricePaise) +
          " · Net " +
          amount(values[j]) +
          "</p>",
      )
      .join("") +
    "<b>Paid " +
    amount(receipt.totalPaise) +
    "</b><p>Change " +
    amount(receipt.changePaise) +
    "</p></body></html>"
  );
}

export function validReturnUnits(input: string, remaining: number) {
  return /^[1-9][0-9]{0,5}$/.test(input) && Number.isSafeInteger(remaining) &&
    Number(input) <= Math.min(remaining, 100000);
}
