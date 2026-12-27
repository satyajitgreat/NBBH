// A positive price difference is the only tender due at an exchange.
export function exchangeCash(value: string, due: number) {
  if (
    !Number.isSafeInteger(due) ||
    due <= 0 ||
    !/^\d{1,11}(?:\.\d{1,2})?$/.test(value)
  )
    return null;
  const [whole, part = ""] = value.split(".");
  const cashReceivedPaise = Number(whole) * 100 + Number(part.padEnd(2, "0"));
  if (cashReceivedPaise < due || cashReceivedPaise > 1e12) return null;
  return { cashReceivedPaise, changePaise: cashReceivedPaise - due };
}
