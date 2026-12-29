// Rolling one-week comparisons. Model selection never sees the final 13 weeks.
export function seasonal(units: number[]) {
  if (
    !Array.isArray(units) ||
    units.length !== 104 ||
    Array.from(units).some((n) => !Number.isSafeInteger(n) || n < 0 || n > 99999999)
  )
    throw Error("Expected 104 complete weekly issue totals");
  const absolute = (from: number, to: number, lag: number) =>
    units
      .slice(from, to)
      .reduce((sum, y, i) => sum + Math.abs(y - units[from + i - lag]), 0);
  const lagWeeks = absolute(52, 91, 52) < absolute(52, 91, 1) ? 52 : 1;
  const validationMAE = absolute(91, 104, lagWeeks) / 13,
    baselineMAE = absolute(91, 104, 1) / 13;
  const active = (year: number[]) => year.filter((n) => n > 0).length;
  const reason =
    Math.min(active(units.slice(0, 52)), active(units.slice(52))) < 8
      ? "SPARSE"
      : validationMAE > baselineMAE
        ? "WORSE_THAN_BASELINE"
        : null;
  return {
    lagWeeks,
    validationMAE,
    baselineMAE,
    reason,
    nextWeek: reason ? null : units[104 - lagWeeks],
  };
}
