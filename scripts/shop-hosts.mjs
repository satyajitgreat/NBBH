// The public catalogue and the authenticated staff application use distinct hosts.
const targets = {
  staging: { guestHost: "staging.nbbh.shop", staffHost: "staff.staging.nbbh.shop" },
  production: { guestHost: "nbbh.shop", staffHost: "staff.nbbh.shop" },
};
export function shopHosts(environment) {
  if (!Object.hasOwn(targets, environment)) throw Error("Unknown web environment");
  return { ...targets[environment] };
}
export function checkShopHosts(environment, target) {
  const expected = shopHosts(environment);
  for (const key of ["guestHost", "staffHost"]) {
    if (target[key] !== expected[key]) {
      throw Error("Expected " + expected[key] + " for " + environment + " " + key);
    }
  }
}
