// Validate before persisting a pending request. The API amount limit is in paise.
export function counterPaise(value: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) throw Error("Check rupees");
  const [whole, part = ""] = value.split(".");
  const amount = Number(whole) * 100 + Number(part.padEnd(2, "0"));
  if (!Number.isSafeInteger(amount) || amount > 1e12)
    throw Error("Check rupees");
  return amount;
}

// A missing command alone cannot establish that payment failed. Replay the
// exact key under the server's command lock before classifying a refusal.
const refused = new Set([
  "SHIFT_REQUIRED",
  "QUOTE_EXPIRED",
  "STALE_VERSION",
  "QUOTE_CHANGED",
  "STOCK_CONFLICT",
  "BAG_CONFLICT",
  "SHORT_STOCK",
  "NO_PICKUP_STAFF",
  "MODE_MISMATCH",
]);
export async function recoverCheckout(
  lookup: () => Promise<{ state: string; result?: unknown }>,
  replay: () => Promise<unknown>,
) {
  const prior = await lookup();
  if (prior.state === "SUCCEEDED" && prior.result)
    return { receipt: prior.result };
  if (prior.state !== "NOT_SEEN")
    throw Error("Check the original sale with a supervisor.");
  try {
    return { receipt: await replay() };
  } catch (error) {
    const { code, status } = error as { code: string; status: number };
    if (![403, 409, 412, 422].includes(status) || !refused.has(code))
      throw error;
    const final = await lookup();
    if (final.state === "SUCCEEDED" && final.result)
      return { receipt: final.result };
    if (final.state !== "NOT_SEEN") throw error;
    return { refusal: code };
  }
}
