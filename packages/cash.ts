export const denominations = [
  50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50,
];
export type Piece = { valuePaise: number; quantity: number };
export const countTotal = (pieces: Piece[]) =>
  pieces.reduce((sum, x) => sum + x.valuePaise * x.quantity, 0);
