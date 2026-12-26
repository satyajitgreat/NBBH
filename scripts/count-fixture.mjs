// Simulated physical test cash. Production counts must be entered by hand.
export function countedDrawer(countPaise) {
  return {
    countPaise,
    pieces: countPaise ? [{ valuePaise: 50, quantity: countPaise / 50 }] : [],
  };
}
