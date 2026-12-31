export const denominations = [
  50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50,
];
export type Piece = { valuePaise: number; quantity: number };
export const countTotal = (pieces: Piece[]) =>
  pieces.reduce((sum, x) => sum + x.valuePaise * x.quantity, 0);

// Every supported piece is a multiple of the smallest piece. Check both
// sides of a handover, even when an invalid tender would give exact change.
const cashStep = Math.min(...denominations);
export const countableCash = (paise: number) =>
  Number.isSafeInteger(paise) && paise >= 0 && paise % cashStep === 0;

export function canSettleCash(due: number, received: number) {
  return countableCash(received) && countableCash(due) && received >= due;
}

export const cashReview =
  "This amount cannot be paid in cash in 50-paise steps. Ask a manager to review the exact amount before handover. Do not round it.";

export const cashGuidance =
  "Cash and change must be in 50-paise steps. Use card or split payment at the web counter for the exact balance.";
