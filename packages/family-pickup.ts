type Line = {
  skuId: string;
  title: string;
  edition?: string;
  quantity: number;
  pricePaise: number;
  released?: boolean;
  issuedQuantity?: number;
  refundedQuantity?: number;
};

type SetDetails = {
  classLabel: string;
  language2?: string | null;
  language3?: string | null;
  items: Line[];
};

type OrderDetails = SetDetails & {
  childGroups?: SetDetails[];
  collectedChildren?: number[];
  refundedChildren?: number[];
  childBags?: (string | null)[];
  seals?: string[];
};

export function remainingItems<T extends Line>(d: { items: T[] }) {
  return d.items
    .filter((x) => !x.released)
    .map((x) => ({
      ...x,
      quantity:
        x.quantity - (x.issuedQuantity ?? 0) - (x.refundedQuantity ?? 0),
    }))
    .filter((x) => x.quantity > 0);
}

export function outstandingChildren(d: OrderDetails): number[] {
  return (d.childGroups ?? [])
    .map((_, i) => i + 1)
    .filter(
      (n) =>
        !d.collectedChildren?.includes(n) && !d.refundedChildren?.includes(n),
    );
}

// Both desks offer the same release choices. Never send the expected bag IDs
// to the code scanner. The packer must read them from the physical bags.
export function familyGroups(d: OrderDetails) {
  const group = (
    set: SetDetails,
    items: Line[],
    sealCount: number,
    childNumber?: number,
  ) => ({
    childNumber,
    classLabel: set.classLabel,
    language2: set.language2,
    language3: set.language3,
    sealCount,
    items: items.map(({ skuId, title, edition, quantity }) => ({
      skuId,
      title,
      edition,
      quantity,
    })),
  });
  const children = d.childGroups;
  if (
    children &&
    (!d.seals || d.childBags) &&
    (!d.items.some((i) => i.released) || d.collectedChildren)
  ) {
    return outstandingChildren(d).map((n) => {
      const child = children[n - 1];
      return group(child, child.items, d.childBags?.[n - 1] ? 1 : 0, n);
    });
  }
  return [group(d, remainingItems(d), d.seals?.length ?? 0)];
}

export type FamilyGroup = ReturnType<typeof familyGroups>[number];
