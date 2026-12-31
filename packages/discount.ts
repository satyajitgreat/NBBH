// Half-up on the full bag, then distribute residual paise by remainder and SKU.
export function priceSet(items: any[], rate: number) {
  const parts = items.map((i) => {
    const gross = i.pricePaise * i.quantity;
    const product = BigInt(gross) * BigInt(rate);
    return {
      i,
      gross,
      part: Number(product / 10000n),
      fraction: Number(product % 10000n),
    };
  });
  const gross = parts.reduce((s, x) => s + x.gross, 0);
  const fullDiscount = Number((BigInt(gross) * BigInt(rate) + 5000n) / 10000n);
  const eligible = items.every((i) => i.disposition === "HAND_OVER");
  let left = fullDiscount - parts.reduce((s, x) => s + x.part, 0);
  for (const p of parts.sort(
    (a, b) => b.fraction - a.fraction || (a.i.skuId < b.i.skuId ? -1 : 1),
  )) {
    p.i.discountPaise = eligible ? p.part + Number(left-- > 0) : 0;
    p.i.netPaise =
      p.i.disposition === "EXCLUDE" ? 0 : p.gross - p.i.discountPaise;
  }
  const net = items.reduce((s, i) => s + i.netPaise, 0);
  return {
    rateBps: rate,
    eligible,
    discountPaise: eligible ? fullDiscount : 0,
    fullSetPaise: gross - fullDiscount,
    netPaise: net,
    reductionPaise: gross - fullDiscount - net,
  };
}
// Value of `count` units after `from` units of one line. Telescopes to the line net.
export function lineSlice(
  netPaise: number,
  quantity: number,
  from: number,
  count: number,
) {
  const net = BigInt(netPaise);
  return Number(
    (net * BigInt(from + count)) / BigInt(quantity) -
      (net * BigInt(from)) / BigInt(quantity),
  );
}
// Consume sold units in invoice order. Partial returns telescope to the exact line net.
export function returnValue(lines: any[], prior: number, qty: number) {
  let sum = 0;
  for (const line of lines) {
    const n = line.quantity,
      start = Math.min(prior, n),
      end = Math.min(start + qty, n);
    sum += lineSlice(line.netPaise ?? line.pricePaise * n, n, start, end - start);
    prior -= start;
    qty -= end - start;
  }
  return sum;
}
// Approved counter rule. Applies only to loose lines. Percent rounds half up on
// the shared subtotal. Residual paise pass by remainder and SKU. Each unit keeps
// at least one paise so every release and refund has value.
export type CounterRule = {
  id: string;
  kind: "PERCENT" | "AMOUNT";
  value: number;
  minimumPaise: number;
};
export function priceCounter(items: any[], rule: CounterRule) {
  const parts = items
    .filter((i) => i.disposition !== "EXCLUDE")
    .map((i, idx) => {
      const gross = i.pricePaise * i.quantity;
      // Repricing a line must not carry forward an earlier rule's allocation.
      i.discountPaise = 0;
      return { i, idx, gross, cap: Math.max(0, gross - i.quantity) };
    });
  const gross = parts.reduce((s, x) => s + x.gross, 0);
  let discount = 0;
  if (rule.value > 0 && gross >= rule.minimumPaise)
    discount =
      rule.kind === "PERCENT"
        ? Math.min(gross, Number((BigInt(gross) * BigInt(rule.value) + 5000n) / 10000n))
        : Math.min(gross, rule.value);
  discount = Math.min(
    discount,
    parts.reduce((s, x) => s + x.cap, 0),
  );
  let left = discount,
    open = parts.filter((p) => p.cap > 0);
  while (left > 0 && open.length) {
    const base = open.reduce((s, x) => s + x.gross, 0),
      shares = open.map((p) => {
        const product = BigInt(left) * BigInt(p.gross);
        return {
          p,
          part: Number(product / BigInt(base)),
          remainder: Number(product % BigInt(base)),
        };
      }),
      extra = left - shares.reduce((s, x) => s + x.part, 0);
    let bonus = extra;
    for (const share of shares.sort(
      (a, b) =>
        b.remainder - a.remainder ||
        (a.p.i.skuId < b.p.i.skuId
          ? -1
          : a.p.i.skuId > b.p.i.skuId
            ? 1
            : a.p.idx - b.p.idx),
    ))
      share.p.i.discountPaise =
        (share.p.i.discountPaise ?? 0) + share.part + Number(bonus-- > 0);
    const over = open.filter((p) => p.i.discountPaise > p.cap);
    if (!over.length) break;
    // Only redistribute the excess. Every other paise has already been
    // applied in this round. At least one saturated line leaves each time.
    left = 0;
    for (const p of over) {
      left += p.i.discountPaise - p.cap;
      p.i.discountPaise = p.cap;
    }
    open = open.filter((p) => p.cap > 0 && p.i.discountPaise < p.cap);
  }
  for (const p of parts) {
    if (p.i.discountPaise === undefined) p.i.discountPaise = 0;
    p.i.netPaise = p.gross - p.i.discountPaise;
  }
  const applied = parts.reduce((s, p) => s + p.i.discountPaise, 0);
  return {
    ruleId: rule.id,
    kind: rule.kind,
    value: rule.value,
    minimumPaise: rule.minimumPaise,
    eligible: applied > 0,
    discountPaise: applied,
    netPaise: gross - applied,
  };
}
