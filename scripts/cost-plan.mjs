// Offline price scenario only. No credentials, network calls or provider changes.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { z } from "zod";

const usd = z.number().nonnegative().max(1e6);
const inputs = z.strictObject({
  inrPerUsd: z.number().min(1).max(1000).default(90),
  snapshotGB: z.number().nonnegative().max(1e6).optional(),
  documentsUSD: usd.optional(),
  monitoringUSD: usd.optional(),
  additionalServicesUSD: usd.default(0),
  transferOverageUSD: usd.default(0),
  stagingUSD: usd.default(0),
  separateWorker: z.boolean().default(false),
  month: z
    .strictObject({
      actualUSD: usd,
      elapsedDays: z.int().min(1).max(31),
      days: z.int().min(28).max(31),
    })
    .refine((x) => x.elapsedDays <= x.days, "Elapsed days exceed month length")
    .optional(),
});
const read = (name) =>
  JSON.parse(
    readFileSync(
      new URL("../infra/lightsail/" + name + ".json", import.meta.url),
      "utf8",
    ),
  );
const prices = [
  ["economy", 24, 30, 0, 1, false],
  ["standard", 24, 60, 0, 1, true],
  ["peak", 88, 120, 18, 2, true],
];
const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export function costPlan(input = {}) {
  const x = inputs.parse(input),
    fx = x.inrPerUsd;
  const limit = Number(read("budget").BudgetLimit.Amount);
  const alerts = read("notifications").map(
    ({ Notification: n, Subscribers: s }) => ({
      percent: n.Threshold,
      usd: round((limit * n.Threshold) / 100),
      inr: round((limit * fx * n.Threshold) / 100),
      placeholder: s.some((r) => r.Address.endsWith(".invalid")),
    }),
  );
  const month = x.month;
  const forecast = month && (month.actualUSD * month.days) / month.elapsedDays;
  return {
    currency: "USD",
    inrPerUsd: fx,
    ceilingINR: 8000,
    configuredLimitUSD: limit,
    configuredLimitINR: round(limit * fx),
    suggestedWholeDollarAlert: Math.floor(8000 / fx),
    alerts,
    profiles: prices.map(([name, hosts, database, balancer, scale, ha]) => {
      const costs = {
        hosts,
        database,
        balancer,
        worker: x.separateWorker ? 24 : 0,
        snapshots: (x.snapshotGB ?? 60 * scale) * 0.05,
        documents: x.documentsUSD ?? scale,
        monitoring: x.monitoringUSD ?? 2 * scale,
        transfer: x.transferOverageUSD,
        staging: x.stagingUSD,
        additional: x.additionalServicesUSD,
      };
      const total = Object.values(costs).reduce((sum, n) => sum + n, 0);
      return {
        name,
        databaseHA: ha,
        costs,
        totalUSD: round(total),
        totalINR: round(total * fx),
        headroomINR: round(8000 - total * fx),
        withinCeiling: total * fx <= 8000,
      };
    }),
    ...(month
      ? {
          tracking: {
            ...month,
            actualINR: round(month.actualUSD * fx),
            straightLineUSD: round(forecast),
            straightLineINR: round(forecast * fx),
            projectedOverCeiling: forecast * fx > 8000,
            actualAlerts: alerts
              .filter((a) => month.actualUSD * 100 > limit * a.percent)
              .map((a) => a.percent),
          },
        }
      : {}),
    release: "HOLD",
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    if (process.argv.length > 3) throw Error("Only one scenario is supported");
    const scenario = process.argv[2]
      ? JSON.parse(readFileSync(process.argv[2], "utf8"))
      : {};
    console.log(JSON.stringify(costPlan(scenario), null, 2));
  } catch {
    console.error(
      "Invalid cost scenario. Use a single local JSON file as described in docs/V9_COST_ESTIMATE.md.",
    );
    process.exitCode = 2;
  }
}
