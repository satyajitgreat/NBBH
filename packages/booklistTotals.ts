type Item = {
  skuId: string;
  quantity: number;
  pricePaise: number;
  optional?: boolean;
};

export function selectionTotals(items: Item[], excluded: string[]) {
  const omit = new Set(excluded);
  let copies = 0,
    optionalCopies = 0,
    skipped = 0,
    total = 0,
    skippedPaise = 0;
  for (const item of items) {
    const price = item.pricePaise * item.quantity;
    if (omit.has(item.skuId)) {
      skipped += item.quantity;
      skippedPaise += price;
    } else {
      copies += item.quantity;
      total += price;
      if (item.optional) optionalCopies += item.quantity;
    }
  }
  return { copies, optionalCopies, skipped, total, skippedPaise };
}

export function initialExclusions(list?: { items: Item[] }) {
  return list?.items.filter((i) => i.optional).map((i) => i.skuId) ?? [];
}
