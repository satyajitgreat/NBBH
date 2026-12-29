export const queues = [
  "All",
  "Needs investigation",
  "Awaiting provider",
  "Awaiting review",
  "Escalated",
  "Declined",
  "Verified",
] as const;
export function bucket(x: any) {
  if (x.id && x.approved === null) return "Awaiting review";
  if (x.approved) return x.action === "ESCALATE" ? "Escalated" : "Verified";
  if (x.approved === false) return "Declined";
  if (x.status === "PENDING" || x.status === "AWAITING_SETTLEMENT")
    return "Awaiting provider";
  return "Needs investigation";
}
export function lastEvidence(x: any) {
  return new Date(
    x.timeline.reduce((latest: number, t: any) => Math.max(latest, t.received), x.latestConflict ?? -Infinity) * 1000 + 19800000,
  )
    .toISOString()
    .slice(0, 10);
}
export function inRange(x: any, start?: string, end?: string) {
  const day = lastEvidence(x);
  return (!start || day >= start) && (!end || day <= end);
}
