import type Excel from "exceljs";
export function addCostSheets(
  tab: (name: string, cols: string[]) => Excel.Worksheet,
  d: any,
  results: any[],
) {
  const orders = new Map(d.purchases.map((p: any) => [p.id, p.reference]));
  const goods = tab("Landed goods", [
    "PO",
    "SKU",
    "Publisher",
    "Destination",
    "Matched",
    "Received",
    "Rate paise",
    "Gross paise",
    "Credit paise",
    "Retained",
    "Net goods paise",
    "Charges paise",
    "Landed paise",
    "Unit floor paise",
    "Residual paise",
    "Line ID",
  ]);
  for (const p of d.purchases) {
    const floor = p.units > 0 ? Math.floor(p.landedPaise / p.units) : null;
    goods.addRow([
      p.reference,
      p.sku,
      p.publisher,
      p.destination,
      p.matched,
      p.received,
      p.ratePaise,
      p.received * p.ratePaise,
      p.creditsPaise,
      p.units,
      p.goodsPaise,
      p.chargesPaise,
      p.landedPaise,
      floor,
      p.landedPaise - (floor ?? 0) * p.units,
      p.id,
    ]);
  }
  const credits = tab("Credit attribution", [
    "Credit",
    "PO",
    "Publisher",
    "SKU",
    "Units",
    "Verified UTC",
    "Credit paise",
    "Inventory paise",
    "Difference paise",
    "Journal source",
    "Line ID",
  ]);
  for (const c of d.credits)
    credits.addRow([
      c.reference,
      orders.get(c.purchase),
      c.publisher,
      c.sku,
      c.units,
      c.verified,
      c.amountPaise,
      c.inventoryPaise,
      c.amountPaise - c.inventoryPaise,
      c.source,
      c.purchase,
    ]);
  const bills = tab("Expense bills", [
    "Reference",
    "Payee",
    "Proof",
    "Paise",
    "State",
    "Maker",
    "Reason",
    "Reviewer",
    "Decision",
    "Journal",
  ]);
  for (const b of d.bills)
    bills.addRow([
      b.reference,
      b.payee,
      b.proof,
      b.amountPaise,
      b.state,
      b.maker,
      b.reason,
      b.reviewer,
      b.decision,
      b.journalId,
    ]);
  const pool = tab("Actual expenses", [
    "Journal",
    "Source",
    "Date UTC",
    "Location",
    "Reference",
    "Payee",
    "Proof",
    "Adjusted paise",
    "Assigned paise",
    "Remaining paise",
    "Active plan",
  ]);
  for (const e of d.sources)
    pool.addRow([
      e.id,
      e.source,
      e.at,
      e.loc,
      e.reference,
      e.payee,
      e.proof,
      e.amountPaise,
      e.assignedPaise,
      e.remainingPaise,
      e.plan,
    ]);
  const plans = tab("Cost assignments", [
    "Reference",
    "Journal",
    "Revision",
    "State",
    "Category",
    "Basis",
    "Kind",
    "School or line",
    "Paise",
    "Units snapshot",
    "Goods snapshot paise",
    "Basis changed",
    "Estimate journal",
    "Maker",
    "Reason",
    "Created UTC",
    "Reviewer",
    "Decision",
    "Reviewed UTC",
    "Plan ID",
  ]);
  for (const p of d.plans)
    for (const l of p.lines.length ? p.lines : [{ kind: "RELEASE" }])
      plans.addRow([
        p.reference,
        p.journalId,
        p.revision,
        p.state,
        p.category,
        p.basis,
        l.kind,
        l.target,
        l.amountPaise,
        l.units,
        l.goodsPaise,
        l.changed,
        l.estimate,
        p.maker,
        p.reason,
        p.created,
        p.reviewer,
        p.decision,
        p.reviewed,
        p.id,
      ]);
  const estimates = tab("School estimates", [
    "Journal",
    "Source",
    "School",
    "Paise",
    "Replaced",
  ]);
  for (const x of d.estimates)
    estimates.addRow([x.id, x.source, x.loc, x.amountPaise, !!x.assigned]);
  const margins = tab("School margins", [
    "School",
    "Sales paise",
    "COGS paise",
    "Gross paise",
    "Commission paise",
    "Fees paise",
    "Estimates paise",
    "Actual direct paise",
    "Contribution paise",
    "Margin %",
    "Shared paise",
    "After shared paise",
    "After shared %",
    "Watermark",
  ]);
  for (const r of results)
    margins.addRow([
      r.loc,
      r.sales,
      r.cost,
      r.grossPaise,
      r.commission,
      r.feesPaise,
      r.estimatedPaise,
      r.actualPaise,
      r.contribution,
      r.margin,
      r.overheadPaise,
      r.afterOverheadPaise,
      r.afterOverheadMargin,
      d.watermark,
    ]);
  for (const s of [goods, credits, bills, pool, plans, estimates, margins]) {
    s.views = [{ state: "frozen", ySplit: 1, xSplit: 1 }];
    s.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: s.rowCount, column: s.columnCount },
    };
  }
}
