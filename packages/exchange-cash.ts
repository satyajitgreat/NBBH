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

export type ExchangeDeadline = {
  validUntil: number;
  monotonicUntil: number;
};

// Charge the entire round trip to the validity window. Neither a slow
// phone clock nor a backward adjustment can extend the server quote.
export function exchangeDeadline(
  expires: string,
  serverTime: string | undefined,
  started: number,
  monotonicStart: number,
): ExchangeDeadline {
  const ttl =
    Date.parse(expires) -
    (serverTime === undefined ? started : Date.parse(serverTime));
  return { validUntil: started + ttl, monotonicUntil: monotonicStart + ttl };
}
export function timeLeft(row: ExchangeDeadline, now: number, tick: number) {
  return Math.min(row.validUntil - now, row.monotonicUntil - tick);
}
export function validExchangeAmounts(row: {
  refundPaise: number;
  replacementPaise: number;
  differencePaise: number;
}) {
  return (
    Number.isSafeInteger(row.refundPaise) &&
    row.refundPaise > 0 &&
    Number.isSafeInteger(row.replacementPaise) &&
    row.replacementPaise >= 0 &&
    row.differencePaise === row.replacementPaise - row.refundPaise
  );
}
