import { validYear } from "./calendar.ts";
import { z } from "zod";
const code = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/),
  text = z.string().trim().min(3).max(250);
const amount = z.int().min(1).max(1e12),
  revision = z.int().nonnegative();
const party = {
  code,
  label: text,
  contact: z.string().trim().max(180),
  revision,
};
const opening = { code, location: code, reference: code, amountPaise: amount };
export const controlRow = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("CUSTOMER"),
    ...party,
    segment: z.enum(["WHOLESALE", "SCHOOL"]),
    limitPaise: z.int().min(0).max(1e12),
  }),
  z.strictObject({ kind: z.literal("SUPPLIER"), ...party }),
  z.strictObject({
    kind: z.enum(["PLAN", "CATEGORY"]),
    location: code,
    code,
    reference: code,
    starts: z.iso.date(),
    ends: z.iso.date(),
    neededBy: z.iso.date(),
    threshold: revision.max(100000),
    target: revision.max(100000),
    pack: z.int().min(1).max(100000),
    minimum: revision.max(100000),
    protected: revision.max(100000),
    source: z.enum(["WAREHOUSE", "PURCHASE"]),
    leadDays: revision.max(365),
    ceilingPaise: amount,
    preferred: z.union([code, z.literal("")]),
  }),
  z.strictObject({
    kind: z.literal("WINDOW"),
    reference: code,
    location: code,
    starts: z.iso.date(),
    days: z.int().min(0).max(3650),
    late: z.enum(["BLOCK", "REVIEW"]),
  }),
  z.strictObject({ kind: z.literal("END_PLAN"), reference: code, item: code }),
  z.strictObject({
    kind: z.literal("STOCK"),
    ...opening,
    quantity: z.int().min(1).max(1000000),
  }),
  z.strictObject({
    kind: z.enum(["CUSTOMER_ADVANCE", "SUPPLIER_ADVANCE"]),
    ...opening,
  }),
  z.strictObject({
    kind: z.literal("APPLY_INVOICE"),
    reference: code,
    advance: code,
    item: z.string().trim().min(1).max(100),
    amountPaise: amount,
  }),
  z.strictObject({
    kind: z.literal("APPLY_ADVANCE"),
    reference: code,
    advance: code,
    item: code,
    amountPaise: amount,
  }),
  z.strictObject({
    kind: z.literal("VOID_ADVANCE"),
    reference: code,
    item: code,
    amountPaise: amount,
  }),
  z.strictObject({ kind: z.literal("AR"), ...opening }),
  z.strictObject({ kind: z.literal("AP"), ...opening }),
  z.strictObject({
    kind: z.enum(["CASH", "BANK"]),
    ...opening,
    code: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{1,31}$/),
    amountPaise: z.int().min(0).max(1e12),
    revision,
  }),
  z.strictObject({
    kind: z.literal("REVISE_DUE"),
    reference: code,
    item: code,
    revision,
    amountPaise: z.int().nonnegative().max(1e12),
  }),
  z.strictObject({
    kind: z.literal("VOID_PAYMENT"),
    reference: code,
    item: code,
    amountPaise: amount,
  }),
  z.strictObject({
    kind: z.literal("PAYMENT"),
    reference: code,
    item: code,
    amountPaise: amount,
  }),
]);
export type ControlRow = z.infer<typeof controlRow>;

// One validator per proposed batch, in CSV order. Stock identities are
// case-sensitive, while cash and bank aliases follow the treasury rule.
export function batchValidator() {
  const references = new Set<string>();
  const accounts = new Set<string>();
  const stocks = new Set<string>();
  return (row: ControlRow) => {
    if ("starts" in row && (!validYear(row.starts) ||
        ("ends" in row && (!validYear(row.ends) || !validYear(row.neededBy)))))
      return "INVALID_DATE";
    const reference = "reference" in row ? row.reference.toUpperCase() : row.kind + ":" + row.code;
    if (references.has(reference)) return "DUPLICATE_ROWS";
    references.add(reference);
    if (row.kind === "CASH" || row.kind === "BANK") {
      const account = row.kind + ":" + row.code.toUpperCase();
      if (accounts.has(account)) return "DUPLICATE_ACCOUNT";
      accounts.add(account);
    }
    if (row.kind === "STOCK") {
      const stock = JSON.stringify([row.location, row.code]);
      if (stocks.has(stock)) return "DUPLICATE_STOCK";
      stocks.add(stock);
      if (row.amountPaise % row.quantity !== 0) return "OPENING_COST_MISMATCH";
    }
    return undefined;
  };
}
export const proposeBatch = z.strictObject({
  reference: code,
  reason: text,
  rows: z.array(controlRow).min(1).max(500),
});
const id = z.string(),
  date = z.iso.datetime({ offset: true });
export const controlResult = z.object({
  guide: z.object({
    state: id,
    transport: id,
    attempts: revision,
    accepted: revision,
    failures: revision,
    attempted: date.nullable(),
    success: date.nullable(),
    retry: date.nullable(),
  }),
  advances: z.array(
    z.object({
      reference: id,
      loc: id,
      code: id,
      kind: id,
      amount: id,
      balance: id.nullable(),
      cancellation: id.nullable(),
      advance: id.nullable(),
      item: id.nullable(),
      recorded: date,
      debit: id,
      credit: id,
    }),
  ),
  parties: z.array(
    z.object({
      kind: id,
      code: id,
      revision,
      segment: id.nullable(),
      credit_limit: id.nullable(),
      label: id,
      contact: id,
    }),
  ),
  batches: z.array(
    z.object({
      id,
      reference: id,
      maker: id,
      reason: id,
      created: date,
      fingerprint: id,
      payload: z.array(controlRow),
      reviewer: id.nullable(),
      approved: z.boolean().nullable(),
      decision: id.nullable(),
    }),
  ),
  windows: z.array(
    z.object({
      reference: id,
      loc: id,
      starts: z.iso.date(),
      days: z.int(),
      late: id,
      recorded: date,
    }),
  ),
  rules: z.array(
    z.object({
      reference: id,
      kind: id,
      loc: id,
      code: id,
      starts: id,
      ends: id,
      needed_by: date,
      threshold: revision,
      target: revision,
      pack: revision,
      minimum_order: revision,
      protected: revision,
      source: id,
      lead_days: revision,
      ceiling: id,
      preferred: id.nullable(),
      state: id,
      retirement: id.nullable(),
    }),
  ),
  worker: z.object({
    heartbeat: date.nullable(),
    completed: date.nullable(),
    interval_seconds: revision.nullable(),
    processed: revision.nullable(),
    proposals: revision.nullable(),
    stale: z.boolean(),
    failures: revision,
    pending: revision,
    lag: revision,
    history: z.array(
      z.object({
        failed: date,
        code: id,
        oldest: id.nullable(),
        backlog: revision,
      }),
    ),
  }),
  funds: z.array(
    z.object({
      reference: id,
      kind: id,
      code: id,
      loc: id,
      revision,
      amount: id,
      delta: id,
    }),
  ),
  settlements: z.array(
    z.object({
      reference: id,
      item: id,
      amount: id,
      cancellation: id.nullable(),
      matched: z.boolean(),
    }),
  ),
  corrections: z.array(
    z.object({
      reference: id,
      item: id,
      amount: id,
      revision,
      delta: id,
      recorded: date,
    }),
  ),
  balances: z.array(
    z.object({
      reference: id,
      kind: id,
      code: id,
      loc: id,
      amount: id,
      balance: id,
      revision,
      initial: id,
    }),
  ),
  alerts: z.array(
    z.object({
      id,
      actor: id.nullable(),
      op: id,
      at: date,
      attempts: z.int(),
      priority: id,
    }),
  ),
  forecast: z.array(
    z.object({
      loc: id,
      sku: id,
      recent: z.int(),
      prior: z.int(),
      earlier: z.int(),
      forecast: z.int(),
      free: z.int(),
      weeks: z.array(z.int().nonnegative()).length(24),
    }),
  ),
});
