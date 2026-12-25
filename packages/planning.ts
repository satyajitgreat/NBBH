export function plan(
  previous: number,
  retentionBps: number,
  newPupils: number,
  mixBps: number[],
) {
  if (
    ![previous, retentionBps, newPupils, ...mixBps].every(
      (v) => Number.isSafeInteger(v) && v >= 0 && v <= 1000000,
    ) ||
    retentionBps > 10000 ||
    mixBps.reduce((a, b) => a + b, 0) !== 10000
  )
    throw Error("Check assumptions");
  const pupils = Math.round((previous * retentionBps) / 10000) + newPupils;
  const shares = mixBps.map((v) => pupils * v);
  const units = shares.map((x) => Math.floor(x / 10000));
  const left = pupils - units.reduce((a, b) => a + b, 0);
  const remainder = shares
    .map((x, i) => ({ i, r: x % 10000 }))
    .sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of remainder.slice(0, left)) units[i]++;
  return { pupils, units };
}
export function reorder(
  usable: number,
  committed: number,
  target: number,
  inbound: number,
  spare: number,
  pack: number,
  min = 0,
) {
  if (
    ![usable, committed, target, inbound, spare, pack, min].every(
      (x) => Number.isSafeInteger(x) && x >= 0,
    ) ||
    !pack
  )
    throw Error("Check policy");
  const need = Math.max(0, target + committed - usable - inbound);
  const transfer = Math.min(need, spare);
  const residual = need - transfer;
  const purchase = residual
    ? Math.ceil(Math.max(residual, min) / pack) * pack
    : 0;
  return { need, transfer, purchase, excess: purchase - residual };
}
