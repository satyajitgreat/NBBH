export interface Item {
  skuId: string;
  title: string;
  quantity: number;
  pricePaise: number;
  category: string;
  edition?: string;
  optional?: boolean;
  released?: boolean;
}
export interface Booklist {
  recipeId: string;
  recipeVersion?: number;
  academicYear?: string;
  section?: string | null;
  classLabel: string;
  language2?: string | null;
  language3?: string | null;
  kind?: string;
  items: Item[];
}
export const listLabel = (r: Booklist) =>
  [r.academicYear, r.section && "Section " + r.section, r.kind || "COMBINED"]
    .filter(Boolean)
    .join(" · ");

export const classChoices = (rows: Booklist[]) =>
  [...new Set(rows.map((r) => r.classLabel))].sort((a, b) =>
    a.localeCompare(b, "en-IN", { numeric: true }),
  );

export function removedTitles(ids: string[], list?: Booklist) {
  return ids
    .map((id) => list?.items.find((item) => item.skuId === id)?.title || id)
    .join(", ");
}

export function selectionTotals(items: Item[], excluded: string[]) {
  const omit = new Set(excluded);
  let copies = 0, optionalCopies = 0, skipped = 0, total = 0, skippedPaise = 0;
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

const variantsOf = (rows: Booklist[], language: "language2" | "language3") =>
  rows.some((r) => r[language])
    ? [...new Set(rows.map((r) => r[language] || "None"))]
    : [];

export function resolveList(
  lists: Booklist[],
  grade: string,
  variant: string,
  second: string,
  third: string,
) {
  const classes = lists.filter((r) => r.classLabel === grade);
  const variants = [...new Set(classes.map(listLabel))];
  const section =
    variants.length <= 1
      ? classes
      : classes.filter((r) => listLabel(r) === variant);
  const seconds = variantsOf(section, "language2");
  const bySecond = section.filter(
    (r) => seconds.length <= 1 || (r.language2 || "None") === second,
  );
  const thirds = variantsOf(bySecond, "language3");
  const matches = bySecond.filter(
    (r) => thirds.length <= 1 || (r.language3 || "None") === third,
  );
  return {
    variants,
    seconds,
    thirds,
    ambiguous: matches.length > 1,
    recipe: matches.length === 1 ? matches[0] : undefined,
  };
}

export function currentQuote(
  order: {
    recipeId?: string;
    quoteId?: string;
    exclude?: string[];
    eventId: string;
    items?: Item[];
  },
  school: string,
  selection: Booklist | undefined,
  removed: string[],
) {
  if (
    !selection ||
    !order.quoteId ||
    order.eventId !== school ||
    order.recipeId !== selection.recipeId
  )
    return false;
  const exclude = order.exclude || [];
  const lines = selection.items.filter((i) => !removed.includes(i.skuId));
  return (
    exclude.length === removed.length &&
    exclude.every((s) => removed.includes(s)) &&
    lines.length > 0 &&
    lines.length === order.items?.length &&
    lines.every((item) =>
      order.items?.some(
        (q) =>
          q.skuId === item.skuId &&
          q.quantity === item.quantity &&
          q.pricePaise === item.pricePaise,
      ),
    )
  );
}

export const stage = (state?: string) => {
  if (!state || state === "DRAFT") return 0;
  if (["SUBMITTED", "IN_REVIEW", "REVISION_REQUIRED"].includes(state)) return 1;
  if (state === "APPROVED") return 2;
  return 3;
};
