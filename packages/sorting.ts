export type Component = {
  skuId: string;
  title: string;
  edition: string;
  quantity: number;
};
export type Bin = {
  id: string;
  label: string;
  due: string;
  sets: number;
  school: string;
  variant: string;
  recipeId: string;
  active: boolean;
  items: (Component & { placed: number; sent: number })[];
};
export type Stack = { carton: string; skuId: string; units: number };
export type Supply = {
  skuId: string;
  publisher: string;
  free: number;
  pending?: number;
  incoming: { quantity: number; eta: string }[];
};
export type Coverage = Pick<
  Bin,
  "id" | "label" | "school" | "variant" | "due" | "sets"
> & {
  assigned: number;
  available: number;
  forecast: number;
  lines: (Component & {
    assigned: number;
    dock: number;
    loose: number;
    timely: number;
    gap: number;
  })[];
};
export type Route = Stack & {
  bin: string;
  label: string;
  school: string;
  variant: string;
  edition: string;
  due: string;
  title: string;
};

// Each copy is used once. A bin target is an incremental packing run, not total enrolment.
// Existing school stock and prior sealed sets are excluded by the planner when setting targets.
export function allocate(
  bins: Bin[],
  stacks: Stack[],
  supply: Supply[],
  today: string,
) {
  const routes: Route[] = [];
  const coverage: Coverage[] = [];
  const ordered = [...bins]
    .filter((b) => b.active)
    .sort(
      (a, b) => a.due.localeCompare(b.due) || a.label.localeCompare(b.label),
    );
  const balance = new Map<string, Stack[]>();
  for (const s of stacks) {
    if (!balance.has(s.skuId)) balance.set(s.skuId, []);
    balance.get(s.skuId)!.push({ ...s });
  }
  const current = new Map(supply.map((s) => [s.skuId, s]));
  const requirements = new Map<
    string,
    {
      skuId: string;
      publisher: string;
      required: number;
      dock: number;
      loose: number;
      timely: number;
      review: number;
      pending: number;
      gap: number;
    }
  >();
  const arrivals = new Map<string, { quantity: number; eta: string }[]>();
  // Track consumption for this run only. Keep skipped lots in arrivals so
  // their quantities still appear in the purchasing review at the end.
  const nextStack = new Map<string, number>();
  const nextLot = new Map<string, number>();
  for (const b of ordered) {
    const { id, label, school, variant, due, sets } = b;
    // Counts describe component coverage for a target. They are never evidence
    // of a sealed kit or a signed delivery, which are recorded separately.
    const target = b.items.length ? sets : 0;
    const run: Coverage = {
      id,
      label,
      school,
      variant,
      due,
      sets,
      assigned: target,
      available: target,
      forecast: target,
      lines: [],
    };
    coverage.push(run);
    for (const part of b.items) {
      const skuId = part.skuId,
        source = current.get(skuId);
      if (!requirements.has(skuId)) {
        requirements.set(skuId, {
          skuId,
          publisher: source?.publisher ?? "",
          required: 0,
          dock: 0,
          loose: 0,
          timely: 0,
          review: 0,
          pending: source?.pending ?? 0,
          gap: 0,
        });
        arrivals.set(
          skuId,
          (source?.incoming ?? [])
            .map((i) => ({ ...i }))
            .sort((a, b) => a.eta.localeCompare(b.eta)),
        );
      }
      const n = requirements.get(skuId)!;
      const assigned = part.placed + part.sent;
      let need = Math.max(0, b.sets * part.quantity - assigned);
      const dockBefore = n.dock,
        timelyBefore = n.timely;
      n.required += need;
      const cartons = balance.get(skuId) ?? [];
      let stackIndex = nextStack.get(skuId) ?? 0;
      while (need && stackIndex < cartons.length) {
        const s = cartons[stackIndex];
        const units = Math.min(s.units, need);
        if (units === s.units) stackIndex++;
        if (!units) continue;
        routes.push({
          ...s,
          units,
          bin: b.id,
          label: b.label,
          school: b.school,
          variant: b.variant,
          edition: part.edition,
          due: b.due,
          title: part.title,
        });
        n.dock += units;
        s.units -= units;
        need -= units;
      }
      nextStack.set(skuId, stackIndex);
      const loose = Math.min(need, (source?.free ?? 0) - n.loose);
      if (loose)
        routes.push({
          carton: "",
          skuId,
          units: loose,
          bin: b.id,
          label: b.label,
          school: b.school,
          variant: b.variant,
          edition: part.edition,
          due: b.due,
          title: part.title,
        });
      n.loose += loose;
      need -= loose;
      const lots = arrivals.get(skuId)!;
      let lotIndex = nextLot.get(skuId) ?? 0;
      while (need && lotIndex < lots.length) {
        const lot = lots[lotIndex];
        if (lot.eta < today) {
          lotIndex++;
          continue;
        }
        // Bins and arrivals are ordered by date. Leave a later lot intact
        // for a school whose deadline can accommodate it.
        if (lot.eta > b.due) break;
        const used = Math.min(need, lot.quantity);
        if (used === lot.quantity) lotIndex++;
        lot.quantity -= used;
        need -= used;
        n.timely += used;
      }
      nextLot.set(skuId, lotIndex);
      n.gap += need;
      const dock = n.dock - dockBefore,
        timely = n.timely - timelyBefore;
      const { title, edition, quantity } = part;
      run.lines.push({
        skuId,
        title,
        edition,
        quantity,
        assigned,
        dock,
        loose,
        timely,
        gap: need,
      });
      // A set lacking several titles is counted once, using the scarcest component.
      run.assigned = Math.min(run.assigned, Math.floor(assigned / quantity));
      run.available = Math.min(
        run.available,
        Math.floor((assigned + dock + loose) / quantity),
      );
      run.forecast = Math.min(
        run.forecast,
        Math.floor((assigned + dock + loose + timely) / quantity),
      );
    }
  }
  for (const [skuId, x] of requirements)
    x.review = arrivals.get(skuId)!.reduce((n, r) => n + r.quantity, 0);
  return {
    routes,
    coverage,
    needs: [...requirements.values()],
    surplus: [...balance.values()].flat().filter((s) => s.units > 0),
  };
}

// An unapproved request or an unallocated inbound copy cannot make a set ready.
// It still warrants a follow-up before making another purchase commitment.
export function draftLimit(need: {
  gap: number;
  review: number;
  pending: number;
}) {
  return Math.max(0, need.gap - need.review - need.pending);
}

export function eligibleCopies(
  coverage: Coverage[],
  skuId: string,
  arrival: string,
) {
  return coverage.reduce(
    (sum, bin) =>
      sum +
      (bin.due >= arrival
        ? (bin.lines.find((line) => line.skuId === skuId)?.gap ?? 0)
        : 0),
    0,
  );
}
