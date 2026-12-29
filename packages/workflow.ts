import type {
  Workflow,
  WorkflowEvent as Event,
  WorkflowPlan,
} from "./contracts/workflow.ts";

export const stages = [
  "Arrival",
  "Sorting",
  "Packing",
  "Dispatch",
  "Receipt",
] as const;
const stageByKind: Record<Event["kind"], number> = {
  LOAD: 0,
  ETA: 0,
  CARTON: 0,
  DOCK_CHECK: 0,
  DOCK_REVIEW: 0,
  PLACE: 1,
  PICK: 1,
  SHELF: 1,
  RELEASE: 1,
  SEND: 1,
  ACK: 1,
  PACK: 2,
  BATCH: 2,
  UNPACK: 2,
  REPACK: 2,
  INSPECT: 3,
  DISPATCH: 3,
  REJECT: 4,
  RETURN: 4,
  DENIED: 4,
  RECEIVE: 4,
};
export const stageOf = (e: Event) => stageByKind[e.kind];
const order = Object.keys(stageByKind);
// A repeated scan is possible only after receipt, even when both share a millisecond.
const rank = (e: Event) =>
  e.kind === "DENIED" && e.cause === "DUPLICATE" ? order.length : order.indexOf(e.kind);
export const recipeOf = (e: Event) => ("recipeId" in e ? e.recipeId : null);
export function timeline(data: Workflow) {
  // Millisecond timestamps can coincide. Keep dependencies in order and use
  // immutable keys to keep the same order on subsequent reads.
  return [...data.events].sort(
    (a, b) =>
      Date.parse(a.at) - Date.parse(b.at) ||
      rank(a) - rank(b) ||
      a.id.localeCompare(b.id),
  );
}
type Counts = {
  packed: number;
  retired: number;
  sent: number;
  received: number;
  matched: number;
  school: ReturnType<typeof schoolCounts>;
};
const schoolCounts = () => ({
  attempts: 0,
  originals: 0,
  rejections: 0,
  returns: 0,
  received: 0,
  matched: 0,
  replacementsReceived: 0,
  inTransit: 0,
});
export type Lane = {
  plan: WorkflowPlan;
  bins: (Workflow["bins"][number] & {
    parts: Map<string, number>;
    sorted: number;
  })[];
  sorted: number;
  target: number;
} & Counts;
const counts = (): Counts => ({
  packed: 0,
  retired: 0,
  sent: 0,
  received: 0,
  matched: 0,
  school: schoolCounts(),
});
export function project(
  plans: WorkflowPlan[],
  bins: Workflow["bins"],
  events: Event[],
) {
  const lanes = new Map<string, Lane>();
  const byBin = new Map<string, Lane["bins"][number]>();
  const total = {
    ...counts(),
    cartons: 0,
    booked: 0,
    books: 0,
    review: 0,
    recounted: 0,
    handedBack: 0,
    sorted: 0,
    target: 0,
    denied: 0,
    atDock: 0,
    assigned: 0,
  };
  const open = new Map<string, Extract<Event, { kind: "DISPATCH" }>>();
  for (const plan of plans)
    lanes.set(plan.id, { plan, bins: [], sorted: 0, target: 0, ...counts() });
  for (const b of bins) {
    const lane = lanes.get(b.recipeId);
    if (!lane) continue;
    const bin = { ...b, parts: new Map<string, number>(), sorted: 0 };
    lane.bins.push(bin);
    byBin.set(b.id, bin);
    lane.target += bin.target;
  }
  for (const e of events) {
    const lane = lanes.get(recipeOf(e) ?? "");
    // Mirror physical_control for the visible prefix of the replay.
    // A campus forwarding a bag is custody history, not a second delivery.
    if (lane && e.site === lane.plan.schoolId) {
      for (const school of [lane.school, total.school]) {
        switch (e.kind) {
          case "DISPATCH":
            school.attempts++;
            if (!e.replacement) school.originals++;
            school.inTransit++;
            break;
          case "REJECT":
            school.rejections++;
            school.inTransit--;
            break;
          case "RETURN":
            school.returns++;
            break;
          case "RECEIVE":
            school.received++;
            if (e.replacement) school.replacementsReceived++;
            if (e.seal) school.matched++;
            school.inTransit--;
            break;
        }
      }
    }
    switch (e.kind) {
      case "LOAD":
        total.booked += e.cartons;
        break;
      case "CARTON":
        total.cartons++;
        total.books += e.lines.reduce((n, l) => n + l.quantity, 0);
        total.atDock += e.lines.reduce((n, l) => n + l.staged, 0);
        total.review += e.exceptions.reduce((n, x) => n + x.quantity, 0);
        break;
      case "DOCK_REVIEW":
        if (e.approved) {
          total.review -= e.quantity;
          if (e.action === "RECOUNT") {
            total.books += e.quantity;
            total.recounted += e.quantity;
          } else {
            total.handedBack += e.quantity;
          }
        }
        break;
      case "SHELF":
        total.atDock -= e.quantity;
        break;
      case "PLACE":
      case "PICK":
      case "RELEASE": {
        const bin = byBin.get(e.binId ?? "");
        if (!bin) break;
        const n = e.kind === "RELEASE" ? -e.quantity : e.quantity;
        bin.parts.set(e.skuId, (bin.parts.get(e.skuId) ?? 0) + n);
        total.assigned += n;
        if (e.kind === "PLACE") total.atDock -= n;
        break;
      }
      // Routing progress includes books sent to the packing station. A SEND
      // or a partial ACK is not a new placement. Packs are gross pack actions.
      case "PACK":
        if (lane) {
          lane.packed++;
          total.packed++;
        }
        break;
      case "UNPACK":
      case "REPACK":
        if (lane) {
          lane.retired++;
          total.retired++;
        }
        break;
      case "DISPATCH":
        if (lane) {
          lane.sent++;
          total.sent++;
          open.set(e.transfer, e);
        }
        break;
      case "REJECT":
        if (lane && open.delete(e.transfer)) {
          lane.sent--;
          total.sent--;
        }
        break;
      case "DENIED":
        total.denied++;
        break;
      case "RECEIVE":
        if (lane) {
          open.delete(e.transfer);
          lane.received++;
          total.received++;
          if (e.seal) {
            lane.matched++;
            total.matched++;
          }
        }
        break;
    }
  }
  for (const lane of lanes.values()) {
    for (const bin of lane.bins) {
      // Each bin must independently cover all required quantities. Two
      // incomplete bins at different sites cannot make a complete set.
      bin.sorted = Math.min(
        lane.plan.items.length ? bin.target : 0,
        ...lane.plan.items.map((i) =>
          Math.floor((bin.parts.get(i.skuId) ?? 0) / i.quantity),
        ),
      );
      lane.sorted += bin.sorted;
    }
    total.sorted += lane.sorted;
    total.target += lane.target;
  }
  return { total, lanes: [...lanes.values()], open };
}
