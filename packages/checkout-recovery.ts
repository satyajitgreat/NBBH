import { cashRefusalCode, checkoutRejected } from "./checkout.ts";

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
export async function recoverCheckout(
  lookup: () => Promise<{ state: string; result?: unknown }>,
  replay: () => Promise<unknown>,
) {
  const prior = await lookup();
  if (prior.state === "SUCCEEDED" && prior.result)
    return { receipt: prior.result };
  if (prior.state !== "NOT_SEEN" || prior.result !== undefined)
    throw Error("Check the original sale with a supervisor.");
  try {
    return { receipt: await replay() };
  } catch (error) {
    if (!error || typeof error !== "object") throw error;
    const { code, status, retryable } = error as { code?: unknown; status?: unknown; retryable?: unknown };
    if (retryable !== undefined && retryable !== false) throw error;
    if (!cashRefusalCode(code) || !(checkoutRejected(error) || (code === "SHIFT_REQUIRED" && status === 403)))
      throw error;
    const final = await lookup();
    if (final.state === "SUCCEEDED" && final.result)
      return { receipt: final.result };
    if (final.state !== "NOT_SEEN" || final.result !== undefined) throw error;
    return { refusal: code };
  }
}
